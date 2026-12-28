import React from 'react';
import { formatVND } from '../../services/api';
import { RefreshCw, Trash2, CheckCircle2, ShoppingBag, DoorOpen, X } from 'lucide-react';

export default function AdminOrdersTab({
  orders,
  activeCarts = [],
  fetchOrders,
  handleClearOrders,
  handleRefundOrder,
  handleDeleteActiveBill,
  handleRemoveBillItem,
  handleConfirmActiveBillPaid
}) {
  const openBills = (activeCarts || []).filter(
    (c) => c && Array.isArray(c.items) && c.items.length > 0 && Number(c.total_amount) > 0
  );

  return (
    <div className="space-y-6">
      {/* ACTIVE UNPAID BILLS (DELETE ERRONEOUS BILL OR CONFIRM PAID & OPEN GATE) */}
      <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-blue-600" />
            <h3 className="font-bold text-slate-900 text-base">
              Hóa đơn đang mở ({openBills.length})
            </h3>
            <span className="text-[11px] text-slate-500">
              · Xóa bill nếu tính nhầm hoặc xác nhận đã chuyển khoản để mở cổng ra
            </span>
          </div>
          <button
            onClick={fetchOrders}
            className="text-xs text-blue-600 hover:underline flex items-center gap-1 font-bold"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Làm mới
          </button>
        </div>

        {openBills.length === 0 ? (
          <div className="p-5 rounded-2xl bg-slate-50 border border-dashed border-slate-200 text-center text-xs text-slate-500">
            Hiện không có hóa đơn nào đang chờ thanh toán.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {openBills.map((cart) => (
              <div
                key={cart._id}
                className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-200">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-black text-slate-900 text-sm">{cart.customer_name}</span>
                        <span className="font-mono text-xs font-bold text-blue-600">#{cart.order_code}</span>
                      </div>
                      <span
                        className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          cart.status === 'Checkout_Pending'
                            ? 'bg-amber-100 text-amber-800 border border-amber-200'
                            : 'bg-blue-100 text-blue-700'
                        }`}
                      >
                        {cart.status === 'Checkout_Pending' ? 'Đang chờ thanh toán tại cổng ra' : 'Đang mua sắm'}
                      </span>
                    </div>
                    <span className="text-lg font-black font-mono text-blue-700 tabular-nums">
                      {formatVND(cart.total_amount)}
                    </span>
                  </div>

                  <div className="mt-2.5 divide-y divide-slate-200/70">
                    {cart.items.map((item, idx) => (
                      <div key={idx} className="py-1.5 flex items-center justify-between text-xs gap-2">
                        <span className="text-slate-800 font-semibold truncate">
                          • {item.name} <span className="text-slate-500 font-mono">x{item.quantity}</span>
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono font-bold text-slate-700">{formatVND(item.subtotal)}</span>
                          {handleRemoveBillItem && (
                            <button
                              type="button"
                              onClick={() => handleRemoveBillItem(cart._id, item.product_id || item.name, item.name)}
                              className="p-1 rounded-lg text-rose-500 hover:bg-rose-100 transition"
                              title={`Bỏ "${item.name}" khỏi bill`}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="pt-2.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {handleDeleteActiveBill && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDeleteActiveBill(cart, false)}
                          className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold inline-flex items-center gap-1 transition"
                          title="Xóa bill lỗi này (không ép thanh toán, khách vẫn có thể mua tiếp)"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Xóa Bill lỗi
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteActiveBill(cart, true)}
                          className="px-2.5 py-1.5 rounded-xl bg-slate-200/80 hover:bg-slate-300 text-slate-700 text-xs font-bold inline-flex items-center gap-1 transition"
                          title="Xóa bill lỗi và cho khách ra khỏi cửa hàng luôn"
                        >
                          <DoorOpen className="w-3.5 h-3.5" /> Xóa &amp; Ra cổng
                        </button>
                      </>
                    )}
                  </div>

                  {handleConfirmActiveBillPaid && (
                    <button
                      type="button"
                      onClick={() => handleConfirmActiveBillPaid(cart)}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition"
                      title="Xác nhận khách đã chuyển khoản thành công và mở cổng ra ngay"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Đã TT &amp; Mở cổng
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* COMPLETED ORDERS HISTORY */}
      <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-slate-900 text-base">Lịch sử đơn hàng ({orders.length})</h3>
          <div className="flex items-center gap-3">
            <button
              onClick={fetchOrders}
              className="text-xs text-blue-600 hover:underline flex items-center gap-1 font-bold"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Làm mới
            </button>
            <button
              onClick={handleClearOrders}
              disabled={orders.length === 0}
              className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 disabled:opacity-40 text-rose-600 text-xs font-bold flex items-center gap-1 transition"
              title="Xóa toàn bộ lịch sử thanh toán"
            >
              <Trash2 className="w-3.5 h-3.5" /> Xóa
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700">
            <thead className="bg-slate-100 text-slate-800 uppercase font-bold text-[11px]">
              <tr>
                <th className="p-3 rounded-l-xl">Mã Đơn</th>
                <th className="p-3">Khách Hàng</th>
                <th className="p-3">Chi Tiết Hàng</th>
                <th className="p-3">Tổng Tiền</th>
                <th className="p-3">Trạng Thái</th>
                <th className="p-3">Thời Gian</th>
                <th className="p-3 rounded-r-xl text-right">Xử Lý Khiếu Nại</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orders.map((o) => (
                <tr key={o._id} className="hover:bg-slate-50 transition">
                  <td className="p-3 font-mono font-bold text-blue-600">#{o.order_code}</td>
                  <td className="p-3">
                    <p className="font-bold text-slate-900">{o.customer_name || 'Khách vãng lai'}</p>
                    <span className="text-[10px] text-slate-400">{o.phone_number}</span>
                  </td>
                  <td className="p-3">
                    {Array.isArray(o.items) && o.items.length > 0 ? (
                      <ul className="space-y-0.5">
                        {o.items.map((i, idx) => (
                          <li key={idx} className="text-slate-600">
                            • {i.name} x<strong>{i.quantity}</strong>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div className="space-y-0.5">
                        <span className="inline-block px-2 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-200 font-bold text-[10px]">
                          Chuyển khoản không có bill
                        </span>
                        {o.transfer_content && (
                          <p className="text-[11px] text-slate-500 max-w-[240px] truncate" title={o.transfer_content}>
                            ND: {o.transfer_content}
                          </p>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="p-3 font-extrabold text-slate-900 text-sm">{formatVND(o.total_amount)}</td>
                  <td className="p-3">
                    <span
                      className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                        o.payment_status === 'Completed'
                          ? 'bg-emerald-100 text-emerald-700'
                          : o.payment_status === 'Refunded'
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-amber-100 text-amber-700'
                      }`}
                    >
                      {o.payment_status === 'Completed'
                        ? 'Thành công'
                        : o.payment_status === 'Refunded'
                        ? 'Đã hoàn tiền'
                        : 'Chờ xử lý'}
                    </span>
                  </td>
                  <td className="p-3 text-slate-400">{new Date(o.created_at).toLocaleString('vi-VN')}</td>
                  <td className="p-3 text-right">
                    {o.payment_status === 'Completed' ? (
                      <button
                        onClick={() => handleRefundOrder(o._id)}
                        className="px-3 py-1 bg-rose-50 text-rose-600 hover:bg-rose-100 rounded-lg font-bold text-xs transition"
                      >
                        Hoàn Tiền / Hủy
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400 italic">Đã xử lý</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
