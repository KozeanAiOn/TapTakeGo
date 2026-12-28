import React from 'react';
import { formatVND } from '../../services/api';
import {
  Users,
  UserPlus,
  RefreshCw,
  DoorOpen,
  Package,
  FileText,
  Key,
  Shield,
  ShieldCheck,
  Trash2,
  ScanFace,
  CheckCircle2,
  X
} from 'lucide-react';

export default function AdminCustomersTab({
  customers,
  allAccounts,
  aiState,
  enrollingFaceUserId,
  setShowAddAccountModal,
  fetchCustomers,
  openCustomerDetail,
  handleResetUserPassword,
  handleDeleteUser,
  handleEnrollCustomerFace,
  handleDeleteCustomerFace,
  handleDeleteActiveBill,
  handleRemoveBillItem,
  handleConfirmActiveBillPaid
}) {
  const inStoreCustomers = customers.filter((c) => c.is_in_store);

  return (
    <div className="space-y-6">
      {/* Top Header Card */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <Users className="w-5 h-5 text-blue-600" />
          Khách hàng &amp; Tài khoản
        </h3>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowAddAccountModal(true)}
            className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold transition flex items-center gap-1.5 shadow-sm active:scale-[0.99]"
          >
            <UserPlus className="w-4 h-4" /> Tạo tài khoản
          </button>

          <span className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1.5 tabular-nums">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            {inStoreCustomers.length} trong cửa hàng
          </span>

          <button
            onClick={fetchCustomers}
            className="p-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-slate-700 transition"
            title="Làm mới"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 1. IN-STORE CUSTOMERS TILES */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="font-bold text-slate-900 text-base flex items-center gap-2">
            <DoorOpen className="w-5 h-5 text-emerald-600" />
            Khách Đang Trong Cửa Hàng ({inStoreCustomers.length})
          </h4>
          <span className="text-xs text-slate-500">
            Bấm vào tên khách hàng để xem chi tiết giỏ hàng, lịch sử ra vào, thanh toán &amp; khiếu nại
          </span>
        </div>

        {inStoreCustomers.length === 0 ? (
          <div className="bg-white rounded-3xl p-8 border border-dashed border-slate-300 text-center text-sm text-slate-500">
            Hiện tại chưa có khách hàng nào đang ở trong cửa hàng.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {inStoreCustomers.map((c) => {
              const cart = c.current_cart;
              const aiHeldItems = (aiState.recent_interactions || []).filter(
                (ev) =>
                  ev.display_name &&
                  c.name &&
                  ev.display_name.toLowerCase().trim() === c.name.toLowerCase().trim()
              );

              return (
                <div
                  key={c._id}
                  className="bg-white rounded-3xl p-5 border-2 border-emerald-400/80 ring-2 ring-emerald-400/15 shadow-sm hover:shadow-md transition-all flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-black text-base shrink-0">
                          {c.name.charAt(0)}
                        </div>
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => openCustomerDetail(c)}
                            className="font-black text-slate-900 hover:text-blue-600 text-base text-left truncate block max-w-full underline-offset-2 hover:underline"
                            title="Bấm để xem chi tiết khách hàng"
                          >
                            {c.name}
                          </button>
                          <p className="text-[11px] text-slate-500 font-mono truncate">
                            SĐT: {c.phone_number} • {c.rfid_card_id}
                          </p>
                        </div>
                      </div>

                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 shrink-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                        Trong Shop
                      </span>
                    </div>

                    {/* Items picked up */}
                    <div className="my-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-700 flex items-center gap-1.5">
                          <Package className="w-3.5 h-3.5 text-blue-600" /> Món Đã Lấy
                        </span>
                        {cart?.items?.length > 0 && (
                          <span className="text-[11px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
                            {cart.items.reduce((s, i) => s + i.quantity, 0)} món
                          </span>
                        )}
                      </div>

                      {cart && cart.items && cart.items.length > 0 ? (
                        <div className="space-y-1.5">
                          <div className="divide-y divide-slate-200/60 max-h-32 overflow-y-auto pr-1">
                            {cart.items.map((item, idx) => (
                              <div key={idx} className="py-1.5 flex items-center justify-between text-xs gap-1.5">
                                <span className="font-semibold text-slate-800 truncate pr-1">
                                  • {item.name}{' '}
                                  <span className="text-slate-500 font-mono">(x{item.quantity})</span>
                                </span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <span className="font-bold text-blue-600 font-mono">
                                    {formatVND(item.subtotal)}
                                  </span>
                                  {cart._id && handleRemoveBillItem && (
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveBillItem(cart._id, item.product_id || item.name, item.name)}
                                      className="p-0.5 text-rose-500 hover:bg-rose-100 rounded"
                                      title={`Bỏ "${item.name}" khỏi bill`}
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                          <div className="pt-1.5 border-t border-slate-200 flex justify-between items-center text-xs font-bold">
                            <span className="text-slate-600">Tạm tính:</span>
                            <span className="text-sm text-blue-700 font-black font-mono">
                              {formatVND(cart.total_amount)}
                            </span>
                          </div>
                          {cart._id && (
                            <div className="pt-2 flex flex-wrap items-center gap-1.5">
                              {handleDeleteActiveBill && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteActiveBill({ ...cart, customer_name: c.name }, false)}
                                  className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold inline-flex items-center gap-1 transition"
                                  title="Xóa bill lỗi (không ép thanh toán)"
                                >
                                  <Trash2 className="w-3 h-3" /> Xóa Bill lỗi
                                </button>
                              )}
                              {handleConfirmActiveBillPaid && (
                                <button
                                  type="button"
                                  onClick={() => handleConfirmActiveBillPaid({ ...cart, customer_name: c.name, user_id: c._id })}
                                  className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 transition"
                                  title="Xác nhận khách đã chuyển khoản và mở cổng ra"
                                >
                                  <CheckCircle2 className="w-3 h-3" /> Đã TT &amp; Mở cổng
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      ) : aiHeldItems.length > 0 ? (
                        <div className="space-y-1">
                          <p className="text-[11px] font-semibold text-amber-700">
                            Camera AI đang nhận diện cầm:
                          </p>
                          {aiHeldItems.map((ev, idx) => (
                            <div
                              key={idx}
                              className="text-xs font-bold text-slate-800 bg-amber-50 px-2 py-1 rounded-lg border border-amber-200"
                            >
                              • {ev.product} ({ev.action || 'Có cầm'})
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-slate-400 italic">Khách chưa lấy món nào.</p>
                      )}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                    <span className="text-slate-500">
                      {(c.complaints || []).filter((cm) => cm.status !== 'Resolved').length > 0 ? (
                        <span className="text-rose-600 font-bold">
                          {(c.complaints || []).filter((cm) => cm.status !== 'Resolved').length} khiếu nại mới
                        </span>
                      ) : (
                        <span>
                          {c.total_orders_count} đơn • {(c.gate_visits || []).length} lượt ra/vào
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => openCustomerDetail(c)}
                      className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold rounded-xl transition flex items-center gap-1"
                    >
                      <FileText className="w-3.5 h-3.5" /> Chi tiết
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 2. MASTER ACCOUNT DIRECTORY TABLE */}
      <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="flex items-center justify-between mb-4">
          <h4 className="font-bold text-slate-900 text-base flex items-center gap-2">
            <Key className="w-5 h-5 text-indigo-600" />
            Tất Cả Khách Hàng &amp; Tài Khoản Hệ Thống ({allAccounts.length || customers.length + 1} tài khoản)
          </h4>
          <span className="text-xs text-slate-500">
            Bấm vào tên khách hàng để xem chi tiết • Quản lý <code>quanly1</code> có quyền tra cứu &amp; đổi mật khẩu
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700">
            <thead className="bg-slate-100 text-slate-800 uppercase font-bold text-[11px]">
              <tr>
                <th className="p-3 rounded-l-xl">Họ Và Tên</th>
                <th className="p-3">Tên Đăng Nhập / SĐT</th>
                <th className="p-3">Mật Khẩu</th>
                <th className="p-3">Mã Thẻ RFID</th>
                <th className="p-3">Face ID (Khuôn Mặt)</th>
                <th className="p-3">Vai Trò</th>
                <th className="p-3">Tình Trạng</th>
                <th className="p-3 rounded-r-xl text-right">Thao Tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {allAccounts.map((acc) => {
                const isAdmin = acc.role === 'admin';
                const matchedCustomer = !isAdmin ? customers.find((c) => c._id === acc._id) : null;
                return (
                  <tr key={acc._id} className="hover:bg-slate-50/80 transition">
                    <td className="p-3">
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs ${
                            isAdmin ? 'bg-indigo-100 text-indigo-700' : 'bg-blue-100 text-blue-700'
                          }`}
                        >
                          {acc.name ? acc.name.charAt(0) : 'U'}
                        </div>
                        {matchedCustomer ? (
                          <button
                            type="button"
                            onClick={() => openCustomerDetail(matchedCustomer)}
                            className="font-bold text-slate-900 hover:text-blue-600 hover:underline text-left"
                            title="Xem chi tiết khách hàng"
                          >
                            {acc.name}
                          </button>
                        ) : (
                          <span className="font-bold text-slate-900">{acc.name}</span>
                        )}
                      </div>
                    </td>

                    <td className="p-3 font-mono font-bold text-blue-600 text-xs">
                      {acc.username || acc.phone_number}
                    </td>

                    <td className="p-3">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${
                          acc.has_password === false
                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        {acc.has_password === false ? 'Chưa đặt' : 'Đã mã hóa (scrypt)'}
                      </span>
                    </td>

                    <td className="p-3 font-mono font-bold text-slate-700 text-xs">{acc.rfid_card_id}</td>

                    <td className="p-3">
                      {isAdmin ? (
                        <span className="text-[11px] text-slate-400">—</span>
                      ) : (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {acc.has_face_id ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                              <ScanFace className="w-3 h-3" /> Đã lưu ({acc.face_sample_count || 1})
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-500">
                              Chưa đăng ký
                            </span>
                          )}
                          {handleEnrollCustomerFace && (
                            <button
                              type="button"
                              disabled={enrollingFaceUserId === acc._id}
                              onClick={() => handleEnrollCustomerFace(acc)}
                              className="px-2 py-0.5 rounded-lg bg-blue-50 hover:bg-blue-600 text-blue-700 hover:text-white border border-blue-200 text-[10px] font-bold transition disabled:opacity-50"
                              title="Cho khách nhìn vào Camera Khách Hàng rồi bấm nút này để lưu Face ID (tự nhận tên khi vào shop)"
                            >
                              {enrollingFaceUserId === acc._id
                                ? 'Đang chụp...'
                                : acc.has_face_id
                                  ? '+ Thêm góc mặt'
                                  : 'Đăng ký Face ID'}
                            </button>
                          )}
                          {acc.has_face_id && handleDeleteCustomerFace && (
                            <button
                              type="button"
                              onClick={() => handleDeleteCustomerFace(acc)}
                              className="p-0.5 text-rose-500 hover:bg-rose-50 rounded"
                              title="Xóa dữ liệu khuôn mặt Face ID"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="p-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                          isAdmin
                            ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {isAdmin ? <Shield className="w-3 h-3 text-indigo-600" /> : <Users className="w-3 h-3" />}
                        {isAdmin ? 'Quản Lý' : 'Khách Hàng'}
                      </span>
                    </td>

                    <td className="p-3">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                          acc.is_in_store
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300 animate-pulse'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            acc.is_in_store ? 'bg-emerald-500' : 'bg-slate-400'
                          }`}
                        />
                        {acc.is_in_store ? 'Trong shop' : 'Ngoài shop'}
                      </span>
                    </td>

                    <td className="p-3 text-right space-x-1.5">
                      <button
                        onClick={() => handleResetUserPassword(acc._id, acc.name)}
                        className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-lg text-xs font-bold transition inline-flex items-center gap-1"
                        title="Đổi mật khẩu tài khoản này"
                      >
                        <Key className="w-3 h-3" /> Đổi MK
                      </button>

                      {!isAdmin && (
                        <button
                          onClick={() => handleDeleteUser(acc._id, acc.name)}
                          className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition inline-flex items-center"
                          title="Xóa tài khoản"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
