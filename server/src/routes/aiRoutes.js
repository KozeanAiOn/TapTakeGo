import express from 'express';
import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import http from 'http';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();

let aiProcess = null;
let aiConfig = {
  port: 5001,
  source: 3, // Default 3 for Camo Phone Camera
  device: '0',
  mode: 'both', // 'both', 'products', 'person'
  conf: 0.35,
  imgsz: 640,
  product_imgsz: 640
};

const localVenvPython = path.resolve(__dirname, '../../../ai/.venv/Scripts/python.exe');
const fallbackPython = 'C:\\yolo_shelf\\.venv\\Scripts\\python.exe';
const PYTHON_PATH = process.env.PYTHON_PATH || (fs.existsSync(localVenvPython) ? localVenvPython : (fs.existsSync(fallbackPython) ? fallbackPython : 'python'));
const SCRIPT_PATH = path.join(__dirname, '../../scripts/camera_ai_service.py');

// Helper to query python service via HTTP
function fetchPythonStatus(port) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}/api/status`, { timeout: 1500 }, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch {
          resolve(null);
        }
      });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => {
      req.destroy();
      resolve(null);
    });
  });
}

// 1. GET AI STATUS
router.get('/status', async (req, res) => {
  const isProcessActive = Boolean(aiProcess && !aiProcess.killed);
  const liveStats = await fetchPythonStatus(aiConfig.port);

  res.json({
    success: true,
    running: Boolean(liveStats) || isProcessActive,
    processActive: isProcessActive,
    streamUrl: '/api/ai/video_feed',
    snapshotUrl: '/api/ai/snapshot',
    config: aiConfig,
    stats: liveStats || {
      fps: 0,
      customer_detected: false,
      customer_count: 0,
      detections_count: 0,
      product_counts: {},
      detections: []
    }
  });
});

// 2. START CAMERA AI
router.post('/start', async (req, res) => {
  const { source, mode, conf } = req.body || {};
  if (source !== undefined) aiConfig.source = source;
  if (mode !== undefined) aiConfig.mode = mode;
  if (conf !== undefined) aiConfig.conf = conf;

  // Check if already responding
  const existingStats = await fetchPythonStatus(aiConfig.port);
  if (existingStats) {
    return res.json({
      success: true,
      message: 'Camera AI đã đang hoạt động',
      streamUrl: '/api/ai/video_feed',
      stats: existingStats
    });
  }

  // Kill old dead handle if any
  if (aiProcess) {
    try {
      aiProcess.kill();
    } catch {}
    aiProcess = null;
  }

  try {
    const args = [
      SCRIPT_PATH,
      '--port', String(aiConfig.port),
      '--source', String(aiConfig.source),
      '--device', String(aiConfig.device || '0'),
      '--mode', String(aiConfig.mode),
      '--imgsz', String(aiConfig.imgsz || 640),
      '--product-imgsz', String(aiConfig.product_imgsz || 640)
    ];

    console.log(`[AI Vision] Spawning: ${PYTHON_PATH} ${args.join(' ')}`);

    aiProcess = spawn(PYTHON_PATH, args, {
      cwd: path.dirname(SCRIPT_PATH),
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });

    aiProcess.stdout.on('data', (d) => {
      console.log(`[AI Python] ${d.toString().trim()}`);
    });

    aiProcess.stderr.on('data', (d) => {
      console.warn(`[AI Python stderr] ${d.toString().trim()}`);
    });

    aiProcess.on('close', (code) => {
      console.log(`[AI Python] Process exited with code ${code}`);
      aiProcess = null;
    });

    // Wait briefly for server to bind port
    let ready = false;
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 400));
      const stats = await fetchPythonStatus(aiConfig.port);
      if (stats) {
        ready = true;
        break;
      }
    }

    res.json({
      success: true,
      message: ready ? 'Khởi động Camera AI thành công!' : 'Đã gửi lệnh khởi động Camera AI, đang nạp model...',
      streamUrl: '/api/ai/video_feed',
      ready
    });
  } catch (err) {
    console.error('[AI Vision] Failed to start:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3. STOP CAMERA AI
router.post('/stop', (req, res) => {
  if (aiProcess) {
    try {
      aiProcess.kill('SIGINT');
      setTimeout(() => {
        if (aiProcess) {
          try { aiProcess.kill('SIGKILL'); } catch {}
          aiProcess = null;
        }
      }, 1000);
    } catch (err) {
      console.warn('Error killing AI process:', err.message);
    }
  }

  res.json({
    success: true,
    message: 'Đã dừng Camera AI'
  });
});

// 4. CONTROL SETTINGS DYNAMICALLY
router.post('/control', (req, res) => {
  const { source, mode, conf } = req.body || {};
  if (source !== undefined) aiConfig.source = source;
  if (mode !== undefined) aiConfig.mode = mode;
  if (conf !== undefined) aiConfig.conf = conf;

  const payload = JSON.stringify({
    source: aiConfig.source,
    model_mode: aiConfig.mode,
    conf: aiConfig.conf
  });

  const forwardReq = http.request(
    {
      hostname: '127.0.0.1',
      port: aiConfig.port,
      path: '/api/control',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      },
      timeout: 2000
    },
    (resp) => {
      let data = '';
      resp.on('data', (c) => (data += c));
      resp.on('end', () => {
        try {
          res.json(JSON.parse(data));
        } catch {
          res.json({ success: true, message: 'Đã cập nhật cài đặt' });
        }
      });
    }
  );

  forwardReq.on('error', (err) => {
    res.json({ success: false, error: 'Không thể kết nối dịch vụ camera: ' + err.message });
  });

  forwardReq.write(payload);
  forwardReq.end();
});

// 5. PROXY VIDEO FEED (Bypasses CORS, IPv6 localhost, and port blocking)
router.get('/video_feed', (req, res) => {
  const proxyReq = http.request(
    {
      hostname: '127.0.0.1',
      port: aiConfig.port,
      path: '/video_feed',
      method: 'GET'
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode, proxyRes.headers);
      proxyRes.pipe(res);
    }
  );

  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      res.status(502).json({ error: 'Camera stream unavailable: ' + err.message });
    }
  });

  req.on('close', () => {
    proxyReq.destroy();
  });

  proxyReq.end();
});

// 6. PROXY SNAPSHOT (Single JPEG image)
router.get('/snapshot', (req, res) => {
  const proxyReq = http.request(
    {
      hostname: '127.0.0.1',
      port: aiConfig.port,
      path: '/snapshot',
      method: 'GET'
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode, proxyRes.headers);
      proxyRes.pipe(res);
    }
  );

  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      res.status(502).json({ error: 'Camera snapshot unavailable: ' + err.message });
    }
  });

  proxyReq.end();
});

export default router;
