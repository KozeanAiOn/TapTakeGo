import React from 'react';
import { Settings as SettingsIcon, Save, ShieldCheck } from 'lucide-react';

export default function AdminSettingsTab({
  settingsForm,
  setSettingsForm,
  handleSaveSettings
}) {
  return (
    <div className="max-w-2xl bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
      <h3 className="font-bold text-slate-900 text-base mb-4 flex items-center gap-2">
        <SettingsIcon className="w-4 h-4 text-blue-600" />
        Ngân hàng VietQR &amp; SePay
      </h3>

      <form onSubmit={handleSaveSettings} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">
              Mã Ngân Hàng (Bank BIN/Shortcode) *
            </label>
            <select
              value={settingsForm.bank_id || 'MB'}
              onChange={(e) => setSettingsForm({ ...settingsForm, bank_id: e.target.value })}
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 font-semibold focus:outline-none"
            >
              <option value="MB">MBBank (Ngân hàng Quân Đội)</option>
              <option value="VCB">Vietcombank (Ngoại Thương)</option>
              <option value="TCB">Techcombank (Kỹ Thương)</option>
              <option value="ACB">ACB (Á Châu)</option>
              <option value="TPB">TPBank (Tiên Phong)</option>
              <option value="VPB">VPBank (Việt Nam Thịnh Vượng)</option>
              <option value="BIDV">BIDV (Đầu Tư &amp; Phát Triển)</option>
              <option value="ICB">VietinBank (Công Thương)</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">Số Tài Khoản Ngân Hàng *</label>
            <input
              type="text"
              required
              value={settingsForm.bank_account || ''}
              onChange={(e) => setSettingsForm({ ...settingsForm, bank_account: e.target.value })}
              placeholder="090123456789"
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 font-mono font-bold focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="text-xs font-bold text-slate-700 block mb-1">Tên Chủ Tài Khoản (Không dấu) *</label>
          <input
            type="text"
            required
            value={settingsForm.account_name || ''}
            onChange={(e) => setSettingsForm({ ...settingsForm, account_name: e.target.value })}
            placeholder="TAP TAKE GO STORE"
            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 font-bold uppercase focus:outline-none"
          />
        </div>

        <div className="border-t border-slate-200 pt-4">
          <label className="text-xs font-bold text-slate-700 block mb-1">
            SePay Webhook Token / API Secret
          </label>
          <input
            type="text"
            value={settingsForm.sepay_token || ''}
            onChange={(e) => setSettingsForm({ ...settingsForm, sepay_token: e.target.value })}
            placeholder="Nhập secret token từ SePay dashboard"
            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 font-mono focus:outline-none"
          />
          <p className="text-[11px] text-slate-400 mt-1">
            Địa chỉ Webhook cấu hình trên SePay:{' '}
            <code className="bg-slate-100 px-1.5 py-0.5 rounded text-blue-600 font-bold break-all">
              {(typeof window !== 'undefined' ? window.location.origin : 'https://taptakego.tail9f43b5.ts.net')}/api/webhook/payment
            </code>
          </p>
        </div>

        <div className="border-t border-slate-200 pt-4">
          <label className="text-xs font-bold text-slate-700 block mb-1">Tên Cửa Hàng &amp; Địa Chỉ</label>
          <input
            type="text"
            value={settingsForm.store_name || ''}
            onChange={(e) => setSettingsForm({ ...settingsForm, store_name: e.target.value })}
            placeholder="Tap Take Go - Cửa Hàng Số 1"
            className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 mb-2 focus:outline-none"
          />
          <input
            type="text"
            value={settingsForm.address || ''}
            onChange={(e) => setSettingsForm({ ...settingsForm, address: e.target.value })}
            placeholder="Địa chỉ..."
            className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none"
          />
        </div>

        <div className="border-t border-slate-200 pt-4">
          <label className="text-xs font-bold text-slate-700 block mb-1">
            Device API Key (Khóa phần cứng ESP32 / Bridge / Camera AI — tùy chọn)
          </label>
          <input
            type="text"
            value={settingsForm.device_api_key || ''}
            onChange={(e) => setSettingsForm({ ...settingsForm, device_api_key: e.target.value })}
            placeholder="Để trống: tự động cho phép LAN/Tailscale và chặn Internet công khai"
            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 font-mono focus:outline-none"
          />
          <p className="text-[11px] text-slate-400 mt-1">
            Khi nhập khóa này, các thiết bị bên ngoài gửi dữ liệu lên <code>/api/gate/scan</code>,{' '}
            <code>/api/shelves/sensor-reading</code> hoặc <code>/api/ai/remote-host</code> phải gửi kèm header{' '}
            <code>X-Device-Key</code>.
          </p>
        </div>

        <div className="border-t border-slate-200 pt-4">
          <label className="flex items-start gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 cursor-pointer hover:bg-slate-100/70 transition">
            <input
              type="checkbox"
              checked={Boolean(settingsForm.demo_mode_enabled)}
              onChange={(e) =>
                setSettingsForm({ ...settingsForm, demo_mode_enabled: e.target.checked })
              }
              className="mt-0.5 w-4 h-4 accent-blue-600 rounded"
            />
            <div className="text-xs">
              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
                Cho phép Chế độ Mô Phỏng thanh toán (Demo Mode)
              </div>
              <p className="text-slate-500 mt-0.5 leading-relaxed">
                Khi tắt (khuyến nghị khi vận hành thật), nút &ldquo;Mô phỏng đã thanh toán&rdquo; sẽ bị ẩn trên màn hình Khách hàng và Kiosk để tránh khách tự bấm xác nhận không cần chuyển khoản SePay.
              </p>
            </div>
          </label>
        </div>

        <button
          type="submit"
          className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-bold shadow-md transition flex items-center justify-center gap-2"
        >
          <Save className="w-4 h-4" /> Lưu Cấu Hình Ngân Hàng
        </button>
      </form>
    </div>
  );
}
