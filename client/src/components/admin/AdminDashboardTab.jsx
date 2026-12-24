import React from 'react';
import { formatVND } from '../../services/api';
import {
  DollarSign,
  FileText,
  Users,
  AlertTriangle,
  Layers,
  RotateCcw
} from 'lucide-react';

export default function AdminDashboardTab({
  todayRevenue,
  orders,
  activeShopperCount,
  lowStockShelves,
  shelves,
  handleRestockShelf
}) {
  return (
    <div className="space-y-5">
      {/* 4 Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="apple-card p-5 rounded-2xl flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center shrink-0">
            <DollarSign className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs text-[#6E6E73] font-medium">Doanh thu hôm nay</p>
            <p className="text-xl font-bold text-[#1D1D1F] tabular-nums">{formatVND(todayRevenue)}</p>
          </div>
        </div>

        <div className="apple-card p-5 rounded-2xl flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-[#0071E3]/10 text-[#0071E3] flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs text-[#6E6E73] font-medium">Hóa đơn</p>
            <p className="text-xl font-bold text-[#1D1D1F] tabular-nums">{orders.length} đơn</p>
          </div>
        </div>

        <div className="apple-card p-5 rounded-2xl flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-slate-900/[0.06] text-[#1D1D1F] flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs text-[#6E6E73] font-medium">Đang mua sắm</p>
            <p className="text-xl font-bold text-[#1D1D1F] tabular-nums">{activeShopperCount} khách</p>
          </div>
        </div>

        <div className="apple-card p-5 rounded-2xl flex items-center gap-3.5">
          <div
            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
              lowStockShelves.length > 0 ? 'bg-rose-500/10 text-rose-600' : 'bg-[#EFEFF4] text-[#6E6E73]'
            }`}
          >
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs text-[#6E6E73] font-medium">Kệ cần bổ sung</p>
            <p
              className={`text-xl font-bold tabular-nums ${
                lowStockShelves.length > 0 ? 'text-rose-600' : 'text-[#1D1D1F]'
              }`}
            >
              {lowStockShelves.length} kệ
            </p>
          </div>
        </div>
      </div>

      {/* Shelf Realtime Health Matrix */}
      <div className="apple-card p-5 sm:p-6 rounded-2xl">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-bold text-[#1D1D1F] text-sm flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#0071E3]" />
            Trạng thái kệ hàng
          </h2>
          <span className="text-[11px] text-[#6E6E73] font-mono">HX711</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {shelves.map((slot) => {
            const isLow = slot.status === 'Needs Restock';
            return (
              <div
                key={slot._id}
                className={`p-4 rounded-2xl border transition-all ${
                  isLow ? 'bg-rose-50/70 border-rose-200' : 'bg-[#F5F5F7] border-black/[0.06]'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="font-mono font-semibold text-xs bg-[#1D1D1F] text-white px-2.5 py-0.5 rounded-md">
                    {slot.slot_id}
                  </span>
                  <span
                    className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                      isLow ? 'bg-rose-100 text-rose-700' : 'bg-emerald-500/10 text-emerald-700'
                    }`}
                  >
                    {isLow ? 'Sắp Hết' : 'Bình Thường'}
                  </span>
                </div>

                <h4 className="font-semibold text-[#1D1D1F] text-sm truncate">{slot.product?.name || 'Chưa gán SP'}</h4>
                <p className="text-xs text-[#6E6E73] mb-3">
                  Ước tính còn: <strong className="text-[#1D1D1F] font-semibold">{slot.estimated_quantity} món</strong>
                </p>

                <div className="flex justify-between items-center text-xs font-mono text-[#6E6E73] bg-white p-2.5 rounded-xl border border-black/[0.06] mb-3">
                  <span>Cân nặng</span>
                  <strong className="text-[#0071E3] font-semibold">{slot.current_total_weight}g</strong>
                </div>

                {isLow && (
                  <button
                    onClick={() => handleRestockShelf(slot.slot_id, 10)}
                    className="w-full py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Nạp Đầy Kệ (10 Món)
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
