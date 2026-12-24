import React from 'react';
import { formatVND } from '../../services/api';
import { RefreshCw, Trash2 } from 'lucide-react';

export default function AdminOrdersTab({
  orders,
  fetchOrders,
  handleClearOrders,
  handleRefundOrder
}) {
  return (
    <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-bold text-slate-900 text-base">Đơn hàng ({orders.length})</h3>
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
                  <ul className="space-y-0.5">
                    {o.items.map((i, idx) => (
                      <li key={idx} className="text-slate-600">
                        • {i.name} x<strong>{i.quantity}</strong>
                      </li>
                    ))}
                  </ul>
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
  );
}
