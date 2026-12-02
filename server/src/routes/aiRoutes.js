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
let customerLabels = {};
let aiConfig = {
  port: 5001,
  source: 1, // Shelf / Product camera (Camo)
  dual_cam: false,
  person_source: 0, // Dedicated Customer Re-ID camera (Laptop / Overview)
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
    personStreamUrl: '/api/ai/video_feed_person',
    snapshotUrl: '/api/ai/snapshot',
    personSnapshotUrl: '/api/ai/snapshot_person',
    config: aiConfig,
    stats: liveStats || {
      fps: 0,
      person_fps: 0,
      dual_cam: aiConfig.dual_cam,
      person_source: aiConfig.person_source,
      customer_detected: false,
      customer_count: 0,
      customers_present: [],
      customer_labels: customerLabels,
      recent_interactions: [],
      detections_count: 0,
      product_counts: {},
      detections: []
    }
  });
});

// 2. START CAMERA AI
router.post('/start', async (req, res) => {
  const { source, mode, conf, dual_cam, person_source } = req.body || {};
  if (source !== undefined) aiConfig.source = source;
  if (mode !== undefined) aiConfig.mode = mode;
  if (conf !== undefined) aiConfig.conf = conf;
  if (dual_cam !== undefined) aiConfig.dual_cam = Boolean(dual_cam);
  if (person_source !== undefined) aiConfig.person_source = person_source;

  // Check if already responding
  const existingStats = await fetchPythonStatus(aiConfig.port);
  if (existingStats) {
    return res.json({
      success: true,
      message: 'Camera AI đã đang hoạt động',
      streamUrl: '/api/ai/video_feed',
      personStreamUrl: '/api/ai/video_feed_person',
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
      '--product-imgsz', String(aiConfig.product_imgsz || 640),
      '--person-source', String(aiConfig.person_source ?? 0)
    ];
    if (aiConfig.dual_cam) {
      args.push('--dual-cam');
    }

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

    if (ready && Object.keys(customerLabels).length > 0) {
      forwardControl({ customer_labels: customerLabels }).catch(() => {});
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

function forwardControl(payloadObj) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(payloadObj);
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
            resolve(JSON.parse(data));
          } catch {
            resolve({ success: true, message: 'Đã cập nhật cài đặt' });
          }
        });
      }
    );
    forwardReq.on('error', (err) => reject(err));
    forwardReq.write(payload);
    forwardReq.end();
  });
}

// 4. CONTROL SETTINGS DYNAMICALLY
router.post('/control', async (req, res) => {
  const { source, mode, conf, mirror, dual_cam, person_source } = req.body || {};
  if (source !== undefined) aiConfig.source = source;
  if (mode !== undefined) aiConfig.mode = mode;
  if (conf !== undefined) aiConfig.conf = conf;
  if (dual_cam !== undefined) aiConfig.dual_cam = Boolean(dual_cam);
  if (person_source !== undefined) aiConfig.person_source = person_source;

  const controlBody = {
    source: aiConfig.source,
    model_mode: aiConfig.mode,
    conf: aiConfig.conf,
    dual_cam: aiConfig.dual_cam,
    person_source: aiConfig.person_source
  };
  if (mirror !== undefined) controlBody.mirror = Boolean(mirror);

  try {
    const data = await forwardControl(controlBody);
    res.json(data);
  } catch (err) {
    res.json({ success: false, error: 'Không thể kết nối dịch vụ camera: ' + err.message });
  }
});

// 4b. LABEL DETECTED CUSTOMER (e.g. assign C001 -> "Thắng")
router.post('/label-customer', async (req, res) => {
  const { customer_id, customer_name } = req.body || {};
  const cid = String(customer_id || '').trim();
  const cname = String(customer_name || '').trim();
  if (!cid) {
    return res.status(400).json({ success: false, error: 'Thiếu mã khách hàng (customer_id)' });
  }
  if (cname) {
    customerLabels[cid] = cname;
  } else {
    delete customerLabels[cid];
  }

  try {
    await forwardControl({ customer_id: cid, customer_name: cname });
  } catch {
    // AI process may not be running yet; label is cached and re-applied on start
  }

  res.json({ success: true, customer_labels: customerLabels });
});

// 4c. RESET CUSTOMER IDS & INTERACTION HISTORY (clears stale IDs like C002/C003)
router.post('/reset-customers', async (req, res) => {
  Object.keys(customerLabels).forEach((k) => delete customerLabels[k]);
  try {
    await forwardControl({ reset_customers: true });
    res.json({ success: true, customer_labels: {}, message: 'Đã làm mới toàn bộ ID khách hàng và lịch sử chạm món.' });
  } catch (err) {
    res.json({ success: true, customer_labels: {}, message: 'Đã xóa nhãn tạm (Camera AI chưa chạy).' });
  }
});

function proxyAiGet(req, res, targetPath, errLabel) {
  const proxyReq = http.request(
    {
      hostname: '127.0.0.1',
      port: aiConfig.port,
      path: targetPath,
      method: 'GET'
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode, proxyRes.headers);
      proxyRes.pipe(res);
    }
  );

  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      res.status(502).json({ error: `${errLabel}: ` + err.message });
    }
  });

  req.on('close', () => {
    proxyReq.destroy();
  });

  proxyReq.end();
}

// 5. PROXY VIDEO FEED (Shelf / Primary)
router.get('/video_feed', (req, res) => {
  proxyAiGet(req, res, '/video_feed', 'Camera stream unavailable');
});

// 5b. PROXY PERSON VIDEO FEED (Dual-Cam Person Re-ID)
router.get('/video_feed_person', (req, res) => {
  proxyAiGet(req, res, '/video_feed_person', 'Person camera stream unavailable');
});

// 6. PROXY SNAPSHOT (Shelf / Primary)
router.get('/snapshot', (req, res) => {
  proxyAiGet(req, res, '/snapshot', 'Camera snapshot unavailable');
});

// 6b. PROXY PERSON SNAPSHOT
router.get('/snapshot_person', (req, res) => {
  proxyAiGet(req, res, '/snapshot_person', 'Person camera snapshot unavailable');
});

export default router;
