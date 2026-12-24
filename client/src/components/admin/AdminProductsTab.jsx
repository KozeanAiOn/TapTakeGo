import React from 'react';
import { formatVND, resolveImageUrl, PRODUCT_PLACEHOLDER_IMAGE } from '../../services/api';
import { Edit3, Plus, Upload, RotateCcw, Trash2 } from 'lucide-react';

export default function AdminProductsTab({
  products,
  productForm,
  setProductForm,
  editingProductId,
  setEditingProductId,
  uploadingImage,
  handleUploadImageFile,
  handleSaveProduct,
  handleEditProduct,
  handleDeleteProduct,
  handleRestoreDefaultProducts
}) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Form: Add / Edit Product */}
      <div className="lg:col-span-4 bg-white p-6 rounded-3xl border border-slate-200 shadow-sm h-fit">
        <h3 className="font-bold text-slate-900 text-base mb-4 flex items-center gap-2">
          {editingProductId ? <Edit3 className="w-5 h-5 text-blue-600" /> : <Plus className="w-5 h-5 text-blue-600" />}
          {editingProductId ? 'Chỉnh Sửa Sản Phẩm' : 'Thêm Sản Phẩm Mới'}
        </h3>

        <form onSubmit={handleSaveProduct} className="space-y-3">
          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">Tên sản phẩm *</label>
            <input
              type="text"
              required
              value={productForm.name}
              onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
              placeholder="VD: Coca Cola Sleek 330ml"
              className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Mã SKU</label>
              <input
                type="text"
                value={productForm.sku}
                onChange={(e) => setProductForm({ ...productForm, sku: e.target.value })}
                placeholder="BEV-COCA-330"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Cân nặng chuẩn (g) *</label>
              <input
                type="number"
                required
                value={productForm.weight_per_unit}
                onChange={(e) => setProductForm({ ...productForm, weight_per_unit: e.target.value })}
                placeholder="390"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Đơn giá (VND) *</label>
              <input
                type="number"
                required
                value={productForm.price}
                onChange={(e) => setProductForm({ ...productForm, price: e.target.value })}
                placeholder="12000"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none font-mono"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Số lượng tồn kho</label>
              <input
                type="number"
                value={productForm.stock}
                onChange={(e) => setProductForm({ ...productForm, stock: e.target.value })}
                placeholder="20"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">
              Ảnh sản phẩm (Link URL hoặc Tải từ máy)
            </label>
            <div className="flex items-center gap-2.5">
              <img
                src={resolveImageUrl(productForm.image)}
                onError={(e) => {
                  e.currentTarget.src = PRODUCT_PLACEHOLDER_IMAGE;
                }}
                alt="Xem trước sản phẩm"
                className="w-11 h-11 object-cover rounded-xl bg-slate-100 border border-slate-200 shrink-0"
              />
              <div className="flex-1 space-y-1.5 min-w-0">
                <input
                  type="text"
                  value={productForm.image}
                  onChange={(e) => setProductForm({ ...productForm, image: e.target.value })}
                  placeholder="https://... hoặc tải ảnh từ máy"
                  className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <div className="flex items-center gap-1.5">
                  <label className="inline-flex items-center gap-1 px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-[11px] font-bold cursor-pointer transition">
                    <Upload className="w-3 h-3" />
                    {uploadingImage ? 'Đang tải...' : 'Tải ảnh từ máy'}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      disabled={uploadingImage}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          handleUploadImageFile(file, (url) =>
                            setProductForm((prev) => ({ ...prev, image: url }))
                          );
                        }
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {productForm.image && (
                    <button
                      type="button"
                      onClick={() => setProductForm({ ...productForm, image: '' })}
                      className="px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 rounded-lg transition"
                    >
                      Xóa ảnh
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="pt-2 flex gap-2">
            <button
              type="submit"
              className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-bold shadow-md transition"
            >
              {editingProductId ? 'Lưu Thay Đổi' : 'Thêm Vào Kho'}
            </button>
            {editingProductId && (
              <button
                type="button"
                onClick={() => {
                  setEditingProductId(null);
                  setProductForm({
                    name: '',
                    sku: '',
                    barcode: '',
                    price: '',
                    weight_per_unit: '',
                    stock: '',
                    image: '',
                    category: 'Nước giải khát'
                  });
                }}
                className="px-4 py-2.5 bg-slate-200 text-slate-700 rounded-xl text-sm font-semibold"
              >
                Hủy
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Right Table: Product List */}
      <div className="lg:col-span-8 bg-white p-6 rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
          <h3 className="font-bold text-slate-900 text-base">Danh Mục Sản Phẩm ({products.length})</h3>
          <button
            type="button"
            onClick={handleRestoreDefaultProducts}
            className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
            title="Khôi phục lại các sản phẩm mẫu (Coca, RedBull, Lay's, Aquafina, Vật 48g)"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Khôi Phục Sản Phẩm Mẫu
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700">
            <thead className="bg-slate-100 text-slate-800 uppercase font-bold text-[11px]">
              <tr>
                <th className="p-3 rounded-l-xl">Sản Phẩm</th>
                <th className="p-3">SKU</th>
                <th className="p-3">Cân Nặng</th>
                <th className="p-3">Giá Bán</th>
                <th className="p-3">Kho</th>
                <th className="p-3 rounded-r-xl text-right">Thao Tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {products.map((p) => (
                <tr key={p._id} className="hover:bg-slate-50 transition">
                  <td className="p-3 flex items-center gap-3">
                    <img
                      src={resolveImageUrl(p.image)}
                      onError={(e) => {
                        e.currentTarget.src = PRODUCT_PLACEHOLDER_IMAGE;
                      }}
                      alt={p.name}
                      className="w-10 h-10 object-cover rounded-lg bg-slate-100 border"
                    />
                    <div>
                      <p className="font-bold text-slate-900 text-sm">{p.name}</p>
                      <span className="text-[10px] text-slate-400">{p.category}</span>
                    </div>
                  </td>
                  <td className="p-3 font-mono">{p.sku}</td>
                  <td className="p-3 font-mono font-bold text-blue-600">{p.weight_per_unit}g</td>
                  <td className="p-3 font-bold text-slate-900">{formatVND(p.price)}</td>
                  <td className="p-3 font-mono">{p.stock}</td>
                  <td className="p-3 text-right space-x-1">
                    <button
                      onClick={() => handleEditProduct(p)}
                      className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition"
                      title="Sửa"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleDeleteProduct(p._id)}
                      className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition"
                      title="Xóa"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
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
