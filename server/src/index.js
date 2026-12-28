import express from 'express';
import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import cors from 'cors';
import dotenv from 'dotenv';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

import store from './db/store.js';
import { registerSocketIO, getActiveCart, handleAbsoluteWeightReading } from './services/cartService.js';
import { initMQTT } from './services/mqttService.js';
import { startPiUsbRfidWatcher } from './services/serialRfidService.js';
import {
  attachAuth,
  verifyAuthToken,
  getSafeSettings,
  sanitizePublicCart,
  isAllowedCorsOrigin,
  isFunnelRequest,
  isLoopbackAddress,
  safeTokenEquals
} from './utils/security.js';

import authRoutes from './routes/authRoutes.js';
import productRoutes from './routes/productRoutes.js';
import shelfRoutes from './routes/shelfRoutes.js';
import cartRoutes from './routes/cartRoutes.js';
import orderRoutes from './routes/orderRoutes.js';
import webhookRoutes from './routes/webhookRoutes.js';
import settingsRoutes from './routes/settingsRoutes.js';
import simulatorRoutes from './routes/simulatorRoutes.js';
import gateRoutes from './routes/gateRoutes.js';
import aiRoutes from './routes/aiRoutes.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);

const PORT = process.env.PORT || 5000;
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';

// Socket.io initialization with origin allowlist
const io = new SocketIOServer(server, {
  cors: {
    origin: (origin, callback) => callback(null, isAllowedCorsOrigin(origin)),
    methods: ['GET', 'POST', 'PUT', 'DELETE']
  }
});

// Register Socket.io with Cart Service
registerSocketIO(io);

// Middleware
app.use(
  cors({
    origin: (origin, callback) => callback(null, isAllowedCorsOrigin(origin))
  })
);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(attachAuth);

// Serve uploaded product images
const uploadsDir = path.join(__dirname, '../data/uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}
app.use('/api/uploads', express.static(uploadsDir));

// Request logging (redact any ?token= query param; skip noisy polling routes)
app.use((req, res, next) => {
  if (
    !req.url.startsWith('/api/cart') &&
    !req.url.startsWith('/api/auth/current') &&
    !req.url.startsWith('/api/ai/status')
  ) {
    const safeUrl = req.url.replace(/([?&]token=)[^&]+/gi, '$1***');
    console.log(`[HTTP ${req.method}] ${safeUrl}`);
  }
  next();
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/shelves', shelfRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/webhook', webhookRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/simulator', simulatorRoutes);
app.use('/api/gate', gateRoutes);
app.use('/api/ai', aiRoutes);

// Compatibility aliases for TAP GATE RFID
app.use('/api/scans', (req, res, next) => {
  req.url = '/scan' + req.url;
  gateRoutes(req, res, next);
});
app.use('/api/state', (req, res, next) => {
  req.url = '/state' + req.url;
  gateRoutes(req, res, next);
});

function getLocalLanIps() {
  const ifs = os.networkInterfaces();
  const wifiIps = [];
  const otherIps = [];
  for (const [name, list] of Object.entries(ifs || {})) {
    for (const info of list || []) {
      if (info.family !== 'IPv4' || info.internal) continue;
      const ip = String(info.address || '');
      // Skip Tailscale CGNAT (100.64.0.0/10) and link-local (169.254.x.x)
      if (!ip || ip.startsWith('100.') || ip.startsWith('169.254.')) continue;
      if (/^(wlan|wi-?fi|wl)/i.test(name)) {
        wifiIps.push(ip);
      } else {
        otherIps.push(ip);
      }
    }
  }
  return [...wifiIps, ...otherIps];
}

// Health check (also publishes Pi's active private LAN IPv4 so ESP32 scales/RFID auto-discover Pi on any 4G hotspot)
app.get('/api/health', (req, res) => {
  const lanIps = getLocalLanIps();
  res.json({
    status: 'ONLINE',
    project: 'Tap Take Go - Smart Retailing Store',
    timestamp: new Date().toISOString(),
    lan_ip: lanIps[0] || null,
    lan_ips: lanIps,
    mongoConnected: store.isMongoConnected,
    activeShopper: store.data.activeGate.activeShopperId
  });
});

// Serve frontend build if dist exists
const clientDistPath = path.join(__dirname, '../../client/dist');
app.use(express.static(clientDistPath));
app.get('*', (req, res, next) => {
  if (req.url.startsWith('/api') || req.url.startsWith('/socket.io')) {
    return next();
  }
  res.sendFile(path.join(clientDistPath, 'index.html'), (err) => {
    if (err) next();
  });
});

// Socket.io connection handling
io.on('connection', (socket) => {
  const token = socket.handshake?.auth?.token || '';
  const socketAuth = token ? verifyAuthToken(token) : null;
  const isAdminSocket = socketAuth?.role === 'admin';
  console.log(`🔌 [WebSocket] Client connected: ${socket.id}`);

  // Send initial state upon connection (never leak secrets or customer PII to unauthenticated sockets)
  const activeCart = getActiveCart();
  socket.emit('cart_updated', isAdminSocket ? activeCart : sanitizePublicCart(activeCart));
  socket.emit('store_settings', getSafeSettings(store.data.settings, isAdminSocket));
  socket.emit('gate_status', store.data.activeGate);

  // Fast WebSocket path for real-time scale telemetry (Admin or authorized LAN/device only)
  socket.on('sensor_reading', async (data, ack) => {
    try {
      const liveToken = socket.handshake?.auth?.token || data?.token || '';
      const liveAuth = liveToken ? verifyAuthToken(liveToken) : socketAuth;
      const isLiveAdmin = liveAuth?.role === 'admin';
      const configuredKey = String(process.env.DEVICE_API_KEY || store.data.settings?.device_api_key || '').trim();
      const providedKey = String(
        socket.handshake?.auth?.deviceKey ||
        socket.handshake?.headers?.['x-device-key'] ||
        data?.device_key ||
        ''
      ).trim();
      const fromFunnel = isFunnelRequest(socket.handshake?.headers || {});
      const remoteAddr = socket.handshake?.address || '';

      const authorized =
        isLiveAdmin ||
        (configuredKey
          ? (Boolean(providedKey) && safeTokenEquals(providedKey, configuredKey)) ||
            (!fromFunnel && isLoopbackAddress(remoteAddr))
          : !fromFunnel);

      if (!authorized) {
        if (typeof ack === 'function') {
          ack({ success: false, message: 'Không có quyền gửi dữ liệu cảm biến qua WebSocket.' });
        }
        return;
      }

      const {
        slot_id,
        weight,
        grams,
        weight_grams,
        pcs,
        stable,
        factor,
        unit_weight,
        error: sensorError,
        diff_pct,
        user_id,
        auto_cart,
        event_id,
        eventId,
        offline,
        resync,
        reason
      } = data || {};
      const resolvedWeight = weight !== undefined ? weight : (grams !== undefined ? grams : weight_grams);
      if (offline !== true && resolvedWeight === undefined) {
        if (typeof ack === 'function') ack({ success: false, message: 'Missing weight' });
        return;
      }
      const result = await handleAbsoluteWeightReading({
        slotId: slot_id || 'KH1_1',
        weight: resolvedWeight,
        pcs,
        stable,
        factor,
        unitWeight: unit_weight,
        sensorError: sensorError || null,
        diffPct: diff_pct ?? null,
        userId: user_id || null,
        autoCart: auto_cart !== false,
        eventId: eventId ?? event_id ?? null,
        offline: Boolean(offline),
        resync: Boolean(resync),
        reason: reason || ''
      });
      if (typeof ack === 'function') ack(result);
    } catch (err) {
      if (typeof ack === 'function') ack({ success: false, message: err.message });
    }
  });

  socket.on('disconnect', () => {
    // Client disconnected
  });
});

// Server bootstrap
async function bootstrap() {
  // 1. Try connecting to MongoDB if URI is provided
  if (process.env.MONGODB_URI) {
    await store.initMongo(process.env.MONGODB_URI);
  } else {
    console.log('ℹ️ [Database] Running with Local JSON Data Store (data/store.json).');
  }

  // 2. Initialize MQTT Broker & Client + Pi USB RFID Watcher
  const mqttBrokerUrl = process.env.MQTT_BROKER_URL || 'mqtt://127.0.0.1:1883';
  await initMQTT(mqttBrokerUrl);
  startPiUsbRfidWatcher();

  // 3. Start Express HTTP Server
  server.listen(PORT, () => {
    console.log(`
=============================================================
  TAP TAKE GO - SMART RETAILING STORE BACKEND & IOT GATEWAY
=============================================================
🚀 HTTP Server running on: http://localhost:${PORT}
🔌 WebSocket (Socket.io) ready for real-time frontend events
📡 MQTT Gateway listening for ESP32/RFID/HX711 sensors
💳 SePay Webhook Endpoint: http://localhost:${PORT}/api/webhook/payment
=============================================================
    `);
  });
}

export { app, server, io, bootstrap };

if (process.env.NO_AUTO_START !== '1') {
  bootstrap().catch((err) => {
    console.error('Fatal bootstrap error:', err);
  });
}
