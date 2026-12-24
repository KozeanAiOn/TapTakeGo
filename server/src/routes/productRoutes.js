import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import store from '../db/store.js';
import { requireAdmin } from '../utils/security.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const UPLOADS_DIR = path.join(__dirname, '../../data/uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const router = express.Router();

// Upload product image (base64 dataUrl -> saved under /api/uploads)
router.post('/upload-image', requireAdmin, (req, res) => {
  try {
    const { dataUrl } = req.body || {};
    if (!dataUrl || typeof dataUrl !== 'string') {
      return res.status(400).json({ success: false, message: 'Thiếu dữ liệu ảnh tải lên (dataUrl).' });
    }
    const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) {
      return res.status(400).json({ success: false, message: 'Định dạng ảnh không hợp lệ (hỗ trợ PNG, JPG, WEBP, GIF).' });
    }
    const rawExt = match[1].toLowerCase();
    const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
    const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
    if (buffer.length > 5 * 1024 * 1024) {
      return res.status(413).json({ success: false, message: 'Ảnh vượt quá giới hạn 5MB. Vui lòng chọn ảnh nhỏ hơn.' });
    }
    if (!fs.existsSync(UPLOADS_DIR)) {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    }
    const filename = `prod_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
    fs.writeFileSync(path.join(UPLOADS_DIR, filename), buffer);
    return res.status(201).json({
      success: true,
      url: `/api/uploads/${filename}`,
      message: 'Đã tải ảnh sản phẩm lên thành công!'
    });
  } catch (err) {
    console.error('[Product Image Upload Error]', err);
    return res.status(500).json({ success: false, message: 'Lỗi lưu ảnh sản phẩm: ' + err.message });
  }
});

// List products
router.get('/', (req, res) => {
  res.json({ success: true, data: store.data.products });
});

// Restore default sample products
router.post('/restore-defaults', requireAdmin, (req, res) => {
  const defaultProducts = [
    {
      _id: 'prod_001',
      sku: 'BEV-COCA-330',
      barcode: '8934567890123',
      name: 'Coca Cola Sleek 330ml',
      image: 'https://images.unsplash.com/photo-1622483767028-3f66f32aef97?w=400&auto=format&fit=crop&q=80',
      weight_per_unit: 390,
      price: 12000,
      stock: 24,
      category: 'Nước giải khát'
    },
    {
      _id: 'prod_002',
      sku: 'BEV-REDBULL-250',
      barcode: '8934567890124',
      name: 'Nước tăng lực Red Bull 250ml',
      image: 'https://images.unsplash.com/photo-1551024709-8f23befc6f87?w=400&auto=format&fit=crop&q=80',
      weight_per_unit: 280,
      price: 15000,
      stock: 20,
      category: 'Nước giải khát'
    },
    {
      _id: 'prod_003',
      sku: 'SNK-LAYS-060',
      barcode: '8934567890125',
      name: "Snack Khoai Tây Lay's Tảo Biển 60g",
      image: 'https://images.unsplash.com/photo-1566478989037-eec170784d0b?w=400&auto=format&fit=crop&q=80',
      weight_per_unit: 65,
      price: 16000,
      stock: 15,
      category: 'Bánh snack'
    },
    {
      _id: 'prod_004',
      sku: 'BEV-AQUA-500',
      barcode: '8934567890126',
      name: 'Nước khoáng thiên nhiên Aquafina 500ml',
      image: '/product-water.svg',
      weight_per_unit: 520,
      price: 8000,
      stock: 30,
      category: 'Nước đóng chai'
    },
    {
      _id: 'prod_005',
      sku: 'SMP-SAMPLE-048',
      barcode: '8934567890127',
      name: 'Vật Mẫu Cân 48g (Demo Loadcell)',
      image: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=400&auto=format&fit=crop&q=80',
      weight_per_unit: 48,
      price: 15000,
      stock: 10,
      category: 'Vật phẩm mẫu'
    }
  ];

  store.data.products = defaultProducts;
  store.saveData();
  res.json({ success: true, message: 'Đã khôi phục danh mục sản phẩm mẫu thành công!', data: store.data.products });
});

// Single product
router.get('/:id', (req, res) => {
  const product = store.data.products.find((p) => p._id === req.params.id);
  if (!product) return res.status(404).json({ success: false, message: 'Không tìm thấy sản phẩm' });
  res.json({ success: true, data: product });
});

// Create product
router.post('/', requireAdmin, (req, res) => {
  const { name, sku, barcode, image, weight_per_unit, price, stock, category } = req.body;
  if (!name || !price || !weight_per_unit) {
    return res.status(400).json({ success: false, message: 'Thiếu thông tin bắt buộc (Tên, Giá, Cân nặng)' });
  }

  const newProduct = {
    _id: 'prod_' + Date.now().toString(36),
    sku: sku || 'SKU-' + Date.now().toString().slice(-6),
    barcode: barcode || Math.floor(1000000000000 + Math.random() * 9000000000000).toString(),
    name,
    image: image || '/product-placeholder.svg',
    weight_per_unit: Number(weight_per_unit),
    price: Number(price),
    stock: Number(stock) || 0,
    category: category || 'Mặt hàng khác'
  };

  store.data.products.unshift(newProduct);
  store.saveData();

  res.status(201).json({ success: true, data: newProduct });
});

// Update product
router.put('/:id', requireAdmin, (req, res) => {
  const index = store.data.products.findIndex((p) => p._id === req.params.id);
  if (index === -1) return res.status(404).json({ success: false, message: 'Không tìm thấy sản phẩm' });

  const existing = store.data.products[index];
  const updated = {
    ...existing,
    ...req.body,
    weight_per_unit: req.body.weight_per_unit !== undefined ? Number(req.body.weight_per_unit) : existing.weight_per_unit,
    price: req.body.price !== undefined ? Number(req.body.price) : existing.price,
    stock: req.body.stock !== undefined ? Number(req.body.stock) : existing.stock
  };

  store.data.products[index] = updated;
  // Sync updated image/name/price to any active virtual carts containing this product
  if (Array.isArray(store.data.virtualCarts)) {
    store.data.virtualCarts.forEach((cart) => {
      if ((cart.status === 'Shopping' || cart.status === 'Checkout_Pending') && Array.isArray(cart.items)) {
        cart.items.forEach((item) => {
          if (item.product_id === updated._id) {
            item.image = updated.image;
            item.name = updated.name;
          }
        });
      }
    });
  }
  store.saveData();

  res.json({ success: true, data: updated });
});

// Delete product
router.delete('/:id', requireAdmin, (req, res) => {
  const index = store.data.products.findIndex((p) => p._id === req.params.id);
  if (index === -1) return res.status(404).json({ success: false, message: 'Không tìm thấy sản phẩm' });

  const deleted = store.data.products.splice(index, 1);
  store.saveData();

  res.json({ success: true, message: 'Đã xóa sản phẩm', data: deleted[0] });
});

export default router;
