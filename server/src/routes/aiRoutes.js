import express from 'express';
import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import http from 'http';
import fs from 'fs';
import store from '../db/store.js';
import { emitRealtime } from '../services/cartService.js';
import {
  requireAdmin,
  requireAdminOrQueryToken,
  requireDeviceOrAdmin,
  isPrivateOrTailscaleHost
} from '../utils/security.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();
const guardHardwareDevice = requireDeviceOrAdmin(() => store.data.settings?.device_api_key);

let aiProcess = null;
// Persist AI customer bindings in store.data.aiState so pm2 restarts preserve active tracking
if (!store.data.aiState || typeof store.data.aiState !== 'object') {
  store.data.aiState = { customerLabels: {}, customerUserMap: {}, pendingCameraEntries: [] };
}
let customerLabels = store.data.aiState.customerLabels || (store.data.aiState.customerLabels = {});
let customerUserMap = store.data.aiState.customerUserMap || (store.data.aiState.customerUserMap = {});
let pendingCameraEntries = store.data.aiState.pendingCameraEntries || (store.data.aiState.pendingCameraEntries = []);

function persistAiState() {
  store.data.aiState.customerLabels = customerLabels;
  store.data.aiState.customerUserMap = customerUserMap;
  store.data.aiState.pendingCameraEntries = pendingCameraEntries;
  store.saveDataDebounced(300);
}
let aiConfig = {
  host: process.env.AI_SERVICE_HOST || store.data.aiState.remoteHost || '127.0.0.1',
  port: Number(process.env.AI_SERVICE_PORT || store.data.aiState.remotePort) || 5001,
  source: 'iriun', // Shelf / Product camera (Cam Iriun)
  dual_cam: true,
  person_source: 'usb', // Dedicated Customer Re-ID camera (Webcam USB)
  shelf_mirror: Boolean(store.data.aiState.shelf_mirror ?? false),
  shelf_flip_v: Boolean(store.data.aiState.shelf_flip_v ?? false),
  person_mirror: Boolean(store.data.aiState.person_mirror ?? true),
  person_flip_v: Boolean(store.data.aiState.person_flip_v ?? false),
  device: '0',
  mode: 'both', // 'both', 'products', 'person'
  conf: 0.30,
  imgsz: 640,
  product_imgsz: 640
};

const localVenvPython = path.resolve(__dirname, '../../../ai/.venv/Scripts/python.exe');
const fallbackPython = 'C:\\yolo_shelf\\.venv\\Scripts\\python.exe';
const PYTHON_PATH = process.env.PYTHON_PATH || (fs.existsSync(localVenvPython) ? localVenvPython : (fs.existsSync(fallbackPython) ? fallbackPython : 'python'));
const SCRIPT_PATH = path.join(__dirname, '../../scripts/camera_ai_service.py');

// Helper to query python service via HTTP (supports both localhost and remote GPU laptop via Tailscale)
function fetchPythonStatus(port, host = aiConfig.host) {
  return new Promise((resolve) => {
    const req = http.get(`http://${host}:${port}/api/status`, { timeout: 1500 }, (res) => {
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

// Helper to normalize names (including stripping Vietnamese diacritics: "Thắng" <-> "Thang")
function normalizeViName(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[_\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normName(s) {
  return normalizeViName(s);
}

const VARIANT_QUALIFIERS = [
  { key: 'zero', re: /\b(zero|khong duong|sugar\s*free|no\s*sugar)\b/ },
  { key: 'diet', re: /\b(diet)\b/ },
  { key: 'light', re: /\b(light|lite)\b/ }
];

function matchProductRank(aiProdName, dbProdName) {
  const a = normName(aiProdName);
  const b = normName(dbProdName);
  if (!a || !b) return 0;
  if (a === b) return 2;

  // Enforce variant parity so e.g. "Monster_Zero" NEVER matches "Monster" (and "Coca_Zero" != "Coca")
  for (const q of VARIANT_QUALIFIERS) {
    if (q.re.test(a) !== q.re.test(b)) {
      return 0;
    }
  }

  const tokensA = a.split(' ').filter(Boolean);
  const tokensB = b.split(' ').filter(Boolean);
  const allAInB = tokensA.every((t) => tokensB.includes(t));
  const allBInA = tokensB.every((t) => tokensA.includes(t));
  if (allAInB || allBInA) return 1;
  return 0;
}

export function resetAiBindings() {
  Object.keys(customerLabels).forEach((k) => delete customerLabels[k]);
  Object.keys(customerUserMap).forEach((k) => delete customerUserMap[k]);
  pendingCameraEntries.length = 0;
}

/**
 * Match a camera label (e.g. "Thang", "Thắng", "Nguyen Quang Thang", or phone number)
 * to the right non-admin customer, prioritizing customers currently inside the store.
 */
function findBestUserByLabel(label, preferInStore = true) {
  const raw = String(label || '').trim();
  const lblNorm = normalizeViName(raw);
  if (!lblNorm) return null;

  const allCustomers = (store.data.users || []).filter((u) => u.role !== 'admin');
  if (allCustomers.length === 0) return null;

  const pools = preferInStore
    ? [allCustomers.filter((u) => u.is_in_store), allCustomers]
    : [allCustomers];

  const lblTokens = lblNorm.split(' ').filter(Boolean);

  for (const pool of pools) {
    if (!pool.length) continue;

    // 1. Exact accent-insensitive full name, phone, or username match
    const exact = pool.find(
      (u) =>
        normalizeViName(u.name) === lblNorm ||
        String(u.phone_number || '').trim() === raw ||
        normalizeViName(u.username) === lblNorm
    );
    if (exact) return exact;

    // 2. Exact given-name (last word) match — e.g. "Thang" -> "Nguyễn Quang Thắng"
    if (lblTokens.length === 1) {
      const lastWordMatches = pool.filter((u) => {
        const toks = normalizeViName(u.name).split(' ').filter(Boolean);
        return toks.length > 0 && toks[toks.length - 1] === lblNorm;
      });
      if (lastWordMatches.length === 1) return lastWordMatches[0];
    }

    // 3. All words in label appear as whole words in user's full name
    const wholeTokenMatches = pool.filter((u) => {
      const toks = normalizeViName(u.name).split(' ').filter(Boolean);
      return lblTokens.every((lt) => toks.includes(lt));
    });
    if (wholeTokenMatches.length === 1) return wholeTokenMatches[0];

    // 4. Unique substring match (only if >= 2 chars)
    if (lblNorm.length >= 2) {
      const subMatches = pool.filter((u) => normalizeViName(u.name).includes(lblNorm));
      if (subMatches.length === 1) return subMatches[0];
    }
  }

  return null;
}

function bindCidToUser(cid, user, customLabel = null) {
  if (!cid || !user) return;
  // Ensure one physical customer isn't bound to two different C0xx IDs simultaneously
  for (const [otherCid, otherUid] of Object.entries(customerUserMap)) {
    if (otherCid !== cid && otherUid === user._id) {
      delete customerUserMap[otherCid];
    }
  }
  customerUserMap[cid] = user._id;
  customerLabels[cid] = customLabel || user.name;
  pendingCameraEntries = pendingCameraEntries.filter((p) => p.user_id !== user._id);
}

function mapAiCidToStoreUser(cid, liveStats) {
  if (!cid) return null;
  const customers = (store.data.users || []).filter((u) => u.role !== 'admin');
  if (customers.length === 0) return null;

  // 0. Highest priority: Direct Face ID verified user_id straight from Camera AI!
  const faceVerifiedUid = liveStats?.customer_user_ids?.[cid];
  if (faceVerifiedUid) {
    const faceUser = customers.find((u) => u._id === faceVerifiedUid);
    if (faceUser) {
      if (customerUserMap[cid] !== faceUser._id) {
        bindCidToUser(cid, faceUser, faceUser.name);
        persistAiState();
      }
      return faceUser;
    }
  }

  const liveLabel = String(liveStats?.customer_labels?.[cid] || '').trim();
  const cachedLabel = String(customerLabels[cid] || '').trim();
  const effectiveLabel = liveLabel || cachedLabel;

  // 1. Always honor an explicit camera label first (accent-insensitive: "Thang" -> "Thắng")
  if (effectiveLabel) {
    const byLabel = findBestUserByLabel(effectiveLabel, true);
    if (byLabel) {
      if (customerUserMap[cid] !== byLabel._id) {
        bindCidToUser(cid, byLabel, byLabel.name);
        persistAiState();
      }
      return byLabel;
    }
    // Check if an explicit user_id mapping exists AND its name matches the label (or was explicitly bound)
    const mappedId = customerUserMap[cid];
    if (mappedId) {
      const found = customers.find((u) => u._id === mappedId);
      if (found) return found;
    }
    // Never blindly bill an unrelated in-store customer (e.g. ordered[0] = Giang) when an explicit label didn't match!
    return null;
  }

  // 2. Direct user_id mapping when no label override exists
  const mappedId = customerUserMap[cid];
  if (mappedId) {
    const found = customers.find((u) => u._id === mappedId);
    if (found) return found;
  }

  // Never fall back to charging an unassociated or track-lost person to a default in-store customer
  return null;
}

function buildStoreActiveUsersPayload() {
  const openVisits = store.data.gateVisits || [];
  return (store.data.users || [])
    .filter((u) => u.role !== 'admin' && u.is_in_store === true)
    .sort((a, b) => {
      const va = openVisits.find((v) => v.customerId === a._id && !v.exitAt)?.entryAt || a.created_at || '';
      const vb = openVisits.find((v) => v.customerId === b._id && !v.exitAt)?.entryAt || b.created_at || '';
      return new Date(va) - new Date(vb);
    })
    .map((u) => ({ user_id: u._id, name: u.name }));
}

let lastStoreUsersSyncMs = 0;
function syncStoreActiveUsersToPython(force = false) {
  const now = Date.now();
  if (!force && now - lastStoreUsersSyncMs < 3000) return;
  lastStoreUsersSyncMs = now;
  forwardControl({ sync_store_users: buildStoreActiveUsersPayload() }).catch(() => {});
}

/**
 * Resolve which in-store RFID customer is near the shelf and actually grabbed/returned the product.
 * Strictly enforces:
 *   1. RFID-to-person association (unassociated / track-lost identities never bill a default customer)
 *   2. SKU & shelf correlation (visual SKU or shelf mismatch rejects billing & alerts AdminPortal)
 *   3. Matching time window T_match (stale visual evidence outside T_match is rejected)
 */
export async function resolveShopperFromCamera(product, deltaUnits = 1, slotInfo = null) {
  const liveStats = await fetchPythonStatus(aiConfig.port);
  if (!liveStats || liveStats.running === false || liveStats.camera_active === false) {
    return { cameraOnline: false, matched: false, user: null, strictReject: false };
  }

  // Always sync RFID store users & camera labels before resolving shopper
  await autoSyncLabelsWithStats(liveStats);

  const prodName = product?.name || '';
  const slotId = typeof slotInfo === 'string'
    ? slotInfo.trim().toUpperCase()
    : (slotInfo?.slot_id ? String(slotInfo.slot_id).trim().toUpperCase() : null);
  const T_MATCH_SEC = Number(process.env.VISION_T_MATCH_SEC) || 10.0;
  const nowSec = Number(liveStats.timestamp) || Date.now() / 1000;

  const slotMatches = (ev) => {
    if (!slotId || !ev?.slot_id) return true;
    return String(ev.slot_id).trim().toUpperCase() === slotId;
  };

  const activeHolds = Array.isArray(liveStats.recent_interactions) ? liveStats.recent_interactions : [];
  const rawPickupEvents = Array.isArray(liveStats.recent_pickup_events) ? liveStats.recent_pickup_events : [];
  const pickupEvents = rawPickupEvents
    .filter((ev) => !ev.ts || nowSec - Number(ev.ts) <= T_MATCH_SEC)
    .sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));
  const stalePickupEvents = rawPickupEvents
    .filter((ev) => ev.ts && nowSec - Number(ev.ts) > T_MATCH_SEC)
    .sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));

  // Only consider customers who are actually bound to an in-store RFID shopper
  const present = (Array.isArray(liveStats.customers_present) ? liveStats.customers_present : [])
    .filter((p) =>
      p.customer_id &&
      p.associated !== false &&
      p.unassociated !== true &&
      p.track_lost !== true &&
      (p.enrolled_user_id || p.display_name || customerUserMap[p.customer_id] || customerLabels[p.customer_id])
    );
  const presentCids = new Set(present.map((p) => p.customer_id));
  const nearShelfPresent = present.filter((p) => p.near_shelf !== false);

  let aiCid = null;
  let matchReason = '';

  // 1. Live active physical holds ("Có cầm") on Shelf Camera from visible RFID shoppers
  const visibleHolds = presentCids.size > 0
    ? activeHolds.filter((h) => h.customer_id && presentCids.has(h.customer_id))
    : activeHolds;
  const holdPool = visibleHolds.length > 0 ? visibleHolds : (presentCids.size === 0 ? activeHolds : []);

  let bestHold = null;
  let bestHoldRank = 0;
  for (const h of holdPool) {
    if (!h.customer_id || !slotMatches(h)) continue;
    const rank = matchProductRank(h.product, prodName);
    if (rank > bestHoldRank) {
      bestHoldRank = rank;
      bestHold = h;
    }
  }
  if (bestHold && bestHoldRank > 0) {
    aiCid = bestHold.customer_id;
    matchReason = 'shelf_hold';
  } else if (holdPool.length > 0) {
    const allContradict = holdPool.every(
      (h) => (slotId && h.slot_id && !slotMatches(h)) || (h.product && matchProductRank(h.product, prodName) === 0)
    );
    if (allContradict) {
      const first = holdPool[0];
      const isCrossShelf = Boolean(slotId && first?.slot_id && !slotMatches(first));
      return {
        cameraOnline: true,
        matched: false,
        aiCid: first?.customer_id || null,
        user: null,
        strictReject: deltaUnits > 0,
        reason: isCrossShelf ? 'SHELF_MISMATCH' : 'SKU_MISMATCH',
        detectedProduct: first?.product || null,
        detectedSlotId: first?.slot_id || null,
        message: isCrossShelf
          ? `Từ chối tính tiền: Camera ghi nhận lấy hàng tại ô ${first.slot_id} (${first.product || prodName}) nhưng cân biến thiên ở ô ${slotId} (${prodName}).`
          : `Cảnh báo lệch sản phẩm (Camera ↔ Cân): Camera thấy "${first.product}" tại ô ${slotId || ''} (đang cấu hình "${prodName}") — đã từ chối cộng tiền.`
      };
    }
    if (holdPool.length === 1 && !holdPool[0].product && slotMatches(holdPool[0])) {
      aiCid = holdPool[0].customer_id;
      matchReason = 'shelf_hold';
    }
  }

  // 2. Recent Shelf Camera pickup / confirmed_hold / hand-reach events within T_match
  if (!aiCid && pickupEvents.length > 0) {
    const visibleEvents = presentCids.size > 0
      ? pickupEvents.filter((e) => e.customer_id && presentCids.has(e.customer_id))
      : pickupEvents;
    const eventPool = visibleEvents.length > 0
      ? visibleEvents
      : (presentCids.size === 0 ? pickupEvents : []);

    const pickups = eventPool.filter((e) => e.event_type === 'pickup' || e.event_type === 'confirmed_hold');
    const exactOrSub = pickups.find((e) => slotMatches(e) && matchProductRank(e.product, prodName) > 0);
    if (exactOrSub) {
      aiCid = exactOrSub.customer_id;
      matchReason = 'shelf_pickup_exact';
    } else if (pickups.length > 0) {
      const allContradict = pickups.every(
        (e) => (slotId && e.slot_id && !slotMatches(e)) || (e.product && matchProductRank(e.product, prodName) === 0)
      );
      if (allContradict) {
        const first = pickups[0];
        const isCrossShelf = Boolean(slotId && first?.slot_id && !slotMatches(first));
        return {
          cameraOnline: true,
          matched: false,
          aiCid: first?.customer_id || null,
          user: null,
          strictReject: deltaUnits > 0,
          reason: isCrossShelf ? 'SHELF_MISMATCH' : 'SKU_MISMATCH',
          detectedProduct: first?.product || null,
          detectedSlotId: first?.slot_id || null,
          message: isCrossShelf
            ? `Từ chối tính tiền: Camera ghi nhận lấy hàng tại ô ${first.slot_id} (${first.product || prodName}) nhưng cân biến thiên ở ô ${slotId} (${prodName}).`
            : `Cảnh báo lệch sản phẩm (Camera ↔ Cân): Camera thấy "${first.product}" tại ô ${slotId || ''} (đang cấu hình "${prodName}") — đã từ chối cộng tiền.`
        };
      }
      const unlabeledOk = pickups.find((e) => !e.product && slotMatches(e) && nowSec - Number(e.ts || 0) <= Math.min(8.0, T_MATCH_SEC));
      if (unlabeledOk) {
        aiCid = unlabeledOk.customer_id;
        matchReason = 'shelf_pickup_recent';
      }
    } else {
      const reaches = eventPool.filter((e) => e.event_type === 'reach' && nowSec - Number(e.ts || 0) <= 6.0);
      const matchingReach = reaches.find((e) => slotMatches(e));
      if (matchingReach) {
        aiCid = matchingReach.customer_id;
        matchReason = 'shelf_hand_reach';
      } else if (reaches.length > 0 && slotId) {
        const first = reaches[0];
        return {
          cameraOnline: true,
          matched: false,
          aiCid: first?.customer_id || null,
          user: null,
          strictReject: deltaUnits > 0,
          reason: 'SHELF_MISMATCH',
          detectedSlotId: first?.slot_id || null,
          message: `Từ chối tính tiền: Camera ghi nhận thao tác tại ô ${first.slot_id} nhưng cân biến thiên ở ô ${slotId}.`
        };
      }
    }
  }

  // 2.5 Reject stale visual evidence outside T_match when no fresh in-window visual action or active reaching exists
  if (!aiCid && holdPool.length === 0 && pickupEvents.length === 0 && stalePickupEvents.length > 0) {
    const hasActiveReachNow = nearShelfPresent.some(
      (p) => p.reaching === true || (p.last_reach_age_s !== undefined && Number(p.last_reach_age_s) <= 4.5)
    );
    if (!hasActiveReachNow) {
      const newestStale = stalePickupEvents[0];
      const ageSec = newestStale?.ts ? Math.round((nowSec - Number(newestStale.ts)) * 10) / 10 : T_MATCH_SEC;
      return {
        cameraOnline: true,
        matched: false,
        aiCid: newestStale?.customer_id || null,
        user: null,
        strictReject: deltaUnits > 0,
        reason: 'OUT_OF_WINDOW',
        ageSec,
        detectedProduct: newestStale?.product || null,
        detectedSlotId: newestStale?.slot_id || null,
        message: `Từ chối tính tiền: Sự kiện Camera cho "${newestStale?.product || prodName}" đã quá cửa sổ ghép nối T_match (${ageSec}s > ${T_MATCH_SEC}s).`
      };
    }
  }

  // 3. Person Camera: who is NEAR THE SHELF and actively REACHING / GRABBING (arm motion within last 4.5s)?
  if (!aiCid && nearShelfPresent.length > 0) {
    // Infer optional vertical tier hint from slotId for 2-tier vertical shelves (KH1_1 upper, KH1_2 lower)
    const slotTierHint = slotId && /_1$/.test(slotId) ? 'upper' : (slotId && /_2$/.test(slotId) ? 'lower' : null);

    const scoreReacher = (p) => {
      const age = Number(p.last_reach_age_s ?? 99);
      const rSc = Number(p.reach_score) || 0;
      const rVel = Math.min(1.0, (Number(p.reach_velocity) || 0) / 1.4);
      const tierBonus = slotTierHint && p.reach_tier === slotTierHint ? 0.12 : 0;
      const activeBonus = p.reaching ? 0.35 : 0;
      const recency = age <= 6 ? Math.exp(-age / 2.0) : 0;
      return activeBonus + 0.35 * recency + 0.22 * rVel + 0.18 * rSc + tierBonus;
    };

    const recentReachers = nearShelfPresent
      .filter((p) => p.reaching === true || (p.last_reach_age_s !== undefined && Number(p.last_reach_age_s) <= 4.5))
      .map((p) => ({ person: p, burstScore: scoreReacher(p) }))
      .sort((a, b) => b.burstScore - a.burstScore);

    if (recentReachers.length === 1) {
      aiCid = recentReachers[0].person.customer_id;
      matchReason = 'person_near_shelf_reach';
    } else if (recentReachers.length > 1) {
      const first = recentReachers[0].person;
      const second = recentReachers[1].person;
      const scoreLead = recentReachers[0].burstScore - recentReachers[1].burstScore;
      const clearLead =
        scoreLead >= 0.14 ||
        (first.reaching && !second.reaching) ||
        ((Number(second.last_reach_age_s) || 99) - (Number(first.last_reach_age_s) || 99) >= 0.8);
      if (clearLead) {
        aiCid = first.customer_id;
        matchReason = `person_primary_reacher(lead=${scoreLead.toFixed(2)})`;
      }
    }
  }

  // 4. Single bound RFID shopper standing NEAR THE SHELF alone (nobody else near the shelf)
  if (!aiCid && nearShelfPresent.length === 1) {
    aiCid = nearShelfPresent[0].customer_id;
    matchReason = 'single_near_shelf_shopper';
  }

  const user = aiCid ? mapAiCidToStoreUser(aiCid, liveStats) : null;
  if (user && user.is_in_store) {
    console.log(`[Scale+Camera] Xác định ${aiCid} -> ${user.name} (${matchReason}) cho món "${prodName}" (delta=${deltaUnits})`);
    return { cameraOnline: true, matched: true, aiCid, user, strictReject: false };
  }

  return {
    cameraOnline: true,
    matched: false,
    aiCid,
    user: null,
    strictReject: deltaUnits > 0,
    reason: aiCid ? 'UNASSOCIATED_SHOPPER' : 'CAMERA_NO_MATCH',
    message: aiCid
      ? `Từ chối tính tiền: Người lấy "${prodName}" (${aiCid}) chưa được liên kết với phiên thẻ RFID (hoặc mất dấu theo dõi) — không tính nhầm cho khách mặc định.`
      : nearShelfPresent.length >= 2
        ? `Có ${nearShelfPresent.length} khách đứng sát kệ khi nhấc "${prodName}" — chưa xác định rõ tay khách nào bốc nên tạm không tính nhầm.`
        : `Phát hiện nhấc "${prodName}" trên cân nhưng chưa thấy khách đã liên kết thẻ RFID nào đang đứng gần kệ — không tính nhầm cho khách mặc định.`
  };
}

/**
 * Sync a customer's real name & user_id to Camera AI as soon as they tap RFID to ENTER.
 */
export async function syncCustomerEntryToCamera(user) {
  if (!user || user.role === 'admin') return;
  const now = Date.now();
  pendingCameraEntries = pendingCameraEntries.filter(
    (p) => p.user_id !== user._id && now - p.ts < 180000
  );
  pendingCameraEntries.push({
    user_id: user._id,
    name: user.name,
    rfid_card_id: user.rfid_card_id,
    ts: now
  });

  // Always sync full active RFID store user list so Camera AI unlocks tracking cleanly
  const activeUsers = buildStoreActiveUsersPayload();

  // If already bound to a C0xx ID, ensure label matches current name
  for (const [cid, uid] of Object.entries(customerUserMap)) {
    if (uid === user._id) {
      customerLabels[cid] = user.name;
      persistAiState();
      forwardControl({
        sync_store_users: activeUsers,
        customer_id: cid,
        customer_name: user.name,
        user_id: user._id
      }).catch(() => {});
      return;
    }
  }

  persistAiState();
  // Push active RFID users + immediate entry binding to Python Camera AI
  forwardControl({
    sync_store_users: activeUsers,
    bind_customer_entry: { user_id: user._id, name: user.name }
  }).catch(() => {});
}

/**
 * Clear pending/active AI camera binding when a customer taps RFID to EXIT.
 */
export async function syncCustomerExitToCamera(user) {
  if (!user) return;
  pendingCameraEntries = pendingCameraEntries.filter((p) => p.user_id !== user._id);
  const removedCids = [];
  for (const [cid, uid] of Object.entries(customerUserMap)) {
    if (uid === user._id) {
      removedCids.push(cid);
      delete customerUserMap[cid];
      delete customerLabels[cid];
    }
  }
  persistAiState();
  forwardControl({
    sync_store_users: buildStoreActiveUsersPayload(),
    unbind_customer_exit: { user_id: user._id, name: user.name, customer_ids: removedCids }
  }).catch(() => {});
}

let lastFaceSyncMs = 0;

function buildEnrolledFacesPayload() {
  const out = {};
  for (const u of store.data.users || []) {
    if (u.role === 'admin') continue;
    if (Array.isArray(u.face_embeddings) && u.face_embeddings.length > 0) {
      out[u._id] = {
        user_id: u._id,
        name: u.name,
        embeddings: u.face_embeddings.slice(0, 12)
      };
    }
  }
  return out;
}

function syncEnrolledFacesToPython(force = false) {
  const now = Date.now();
  if (!force && now - lastFaceSyncMs < 8000) return;
  lastFaceSyncMs = now;
  const payload = buildEnrolledFacesPayload();
  forwardControl({ sync_enrolled_faces: payload }).catch(() => {});
}

async function autoSyncLabelsWithStats(liveStats) {
  if (!liveStats || !Array.isArray(liveStats.customers_present)) return;
  const pyLabels = liveStats.customer_labels || {};
  const pyUserIds = liveStats.customer_user_ids || {};

  // Keep Python's persistent Face ID gallery AND active RFID shopper list synced with Raspberry Pi's database
  const dbFaceCount = Object.keys(buildEnrolledFacesPayload()).length;
  if (dbFaceCount > 0 && Number(liveStats.enrolled_face_count || 0) !== dbFaceCount) {
    syncEnrolledFacesToPython(false);
  }
  const dbActiveUsers = buildStoreActiveUsersPayload();
  if (Number(liveStats.store_active_count ?? -1) !== dbActiveUsers.length) {
    syncStoreActiveUsersToPython(false);
  }

  // 1. Absorb Face ID verified user_ids & labels from Python into Node's customerUserMap
  let dirty = false;
  for (const [cid, uid] of Object.entries(pyUserIds)) {
    const matched = (store.data.users || []).find((u) => u._id === uid && u.role !== 'admin');
    if (matched && customerUserMap[cid] !== matched._id) {
      bindCidToUser(cid, matched, matched.name);
      dirty = true;
    }
  }
  for (const [cid, cname] of Object.entries(pyLabels)) {
    const cleanName = String(cname || '').trim();
    if (!cleanName) continue;
    if (!customerLabels[cid]) {
      customerLabels[cid] = cleanName;
      dirty = true;
    }
    if (!customerUserMap[cid]) {
      const matched = findBestUserByLabel(cleanName, true);
      if (matched) {
        bindCidToUser(cid, matched, customerLabels[cid] || matched.name);
        dirty = true;
      }
    }
  }
  if (dirty) {
    persistAiState();
  }

  // 2. Any AI customer_id without a name yet -> bind from unassigned in-store RFID customers
  //    ONLY auto-bind unambiguously when explicit association is not required and person is not flagged unassociated/track_lost
  if (liveStats.require_explicit_association === true) {
    return;
  }
  const assignedUserIds = new Set(Object.values(customerUserMap));
  const openVisits = store.data.gateVisits || [];
  const inStoreUsers = (store.data.users || [])
    .filter((u) => u.role !== 'admin' && u.is_in_store && !assignedUserIds.has(u._id))
    .sort((a, b) => {
      const va = openVisits.find((v) => v.customerId === a._id && !v.exitAt)?.entryAt || a.created_at || '';
      const vb = openVisits.find((v) => v.customerId === b._id && !v.exitAt)?.entryAt || b.created_at || '';
      return new Date(va) - new Date(vb);
    });

  const bindableUnnamed = liveStats.customers_present.filter(
    (p) =>
      p?.customer_id &&
      !customerLabels[p.customer_id] &&
      p.associated !== false &&
      p.unassociated !== true &&
      p.track_lost !== true
  );
  const canAutoBind =
    inStoreUsers.length > 0 &&
    (inStoreUsers.length === 1 || bindableUnnamed.length >= inStoreUsers.length);

  for (const person of liveStats.customers_present) {
    const cid = person?.customer_id;
    if (!cid) continue;
    if (person.associated === false || person.unassociated === true || person.track_lost === true) {
      continue;
    }
    if (!customerLabels[cid] && canAutoBind && inStoreUsers.length > 0) {
      const target = inStoreUsers.shift();
      bindCidToUser(cid, target, target.name);
      person.display_name = target.name;
      liveStats.customer_labels = { ...(liveStats.customer_labels || {}), [cid]: target.name };
      persistAiState();
      forwardControl({ customer_id: cid, customer_name: target.name }).catch(() => {});
    } else if (customerLabels[cid] && !person.display_name) {
      person.display_name = customerLabels[cid];
    }
  }
}

// 1. GET AI STATUS
router.get('/status', async (req, res) => {
  const isProcessActive = Boolean(aiProcess && !aiProcess.killed);
  const liveStats = await fetchPythonStatus(aiConfig.port);
  const isCameraActive = liveStats
    ? (liveStats.running !== false && liveStats.camera_active !== false)
    : isProcessActive;

  if (isCameraActive) {
    await autoSyncLabelsWithStats(liveStats);
  }
  if (liveStats) {
    if (liveStats.source !== undefined) aiConfig.source = liveStats.source;
    if (liveStats.person_source !== undefined) aiConfig.person_source = liveStats.person_source;
    if (liveStats.dual_cam !== undefined) aiConfig.dual_cam = Boolean(liveStats.dual_cam);
  }

  res.json({
    success: true,
    running: isCameraActive,
    serviceOnline: Boolean(liveStats),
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
      source_profile: aiConfig.source === 'usb' ? 'usb' : 'iriun',
      person_profile: aiConfig.person_source === 'iriun' ? 'iriun' : 'usb',
      person_source: aiConfig.person_source,
      customer_detected: false,
      customer_count: 0,
      store_active_count: buildStoreActiveUsersPayload().length,
      enrolled_face_count: Object.keys(buildEnrolledFacesPayload()).length,
      customers_present: [],
      customer_labels: customerLabels,
      recent_interactions: [],
      detections_count: 0,
      product_counts: {},
      detections: []
    }
  });
});

// 1b. CONFIGURE REMOTE CAMERA AI HOST (e.g. Raspberry Pi points to GPU Laptop over Tailscale)
router.post('/remote-host', guardHardwareDevice, async (req, res) => {
  const { host, port } = req.body || {};
  let cleanHost = String(host || '').trim();
  if (!cleanHost || cleanHost === 'auto') {
    const fwd = req.headers['x-forwarded-for'];
    cleanHost = (Array.isArray(fwd) ? fwd[0] : String(fwd || req.socket?.remoteAddress || '127.0.0.1'))
      .split(',')[0]
      .trim()
      .replace(/^::ffff:/, '');
  }
  if (cleanHost === '::1') cleanHost = '127.0.0.1';
  if (!isPrivateOrTailscaleHost(cleanHost)) {
    return res.status(400).json({
      success: false,
      message: 'Chỉ cho phép địa chỉ Camera AI thuộc mạng nội bộ (LAN / localhost / Tailscale).'
    });
  }
  aiConfig.host = cleanHost || '127.0.0.1';
  if (port !== undefined && !Number.isNaN(Number(port))) {
    const p = Number(port);
    if (p < 1024 || p > 65535) {
      return res.status(400).json({ success: false, message: 'Cổng Camera AI không hợp lệ (1024-65535).' });
    }
    aiConfig.port = p;
  }
  store.data.aiState.remoteHost = aiConfig.host;
  store.data.aiState.remotePort = aiConfig.port;
  persistAiState();
  const liveStats = await fetchPythonStatus(aiConfig.port, aiConfig.host);
  if (liveStats) {
    syncEnrolledFacesToPython(true);
    syncStoreActiveUsersToPython(true);
  }
  console.log(`[AI Vision] Configured AI service target -> http://${aiConfig.host}:${aiConfig.port} (online=${Boolean(liveStats)})`);
  res.json({
    success: true,
    host: aiConfig.host,
    port: aiConfig.port,
    running: Boolean(liveStats)
  });
});

// 2. START CAMERA AI
router.post('/start', requireAdmin, async (req, res) => {
  const { source, mode, conf, dual_cam, person_source } = req.body || {};
  if (source !== undefined) aiConfig.source = source;
  if (mode !== undefined) aiConfig.mode = mode;
  if (conf !== undefined) aiConfig.conf = conf;
  if (dual_cam !== undefined) aiConfig.dual_cam = Boolean(dual_cam);
  if (person_source !== undefined) aiConfig.person_source = person_source;

  // Check if already responding (locally or on configured remote GPU laptop — including paused/standby state!)
  const existingStats = await fetchPythonStatus(aiConfig.port, aiConfig.host);
  if (existingStats) {
    try {
      await forwardControl({
        camera_active: true,
        source: aiConfig.source,
        model_mode: aiConfig.mode,
        conf: aiConfig.conf,
        dual_cam: aiConfig.dual_cam,
        person_source: aiConfig.person_source,
        sync_store_users: buildStoreActiveUsersPayload(),
        sync_enrolled_faces: buildEnrolledFacesPayload()
      });
    } catch {}
    const wasPaused = existingStats.running === false || existingStats.camera_active === false;
    return res.json({
      success: true,
      message: wasPaused ? 'Đã bật lại Camera AI thành công!' : 'Camera AI đã đang hoạt động',
      streamUrl: '/api/ai/video_feed',
      personStreamUrl: '/api/ai/video_feed_person',
      stats: { ...existingStats, running: true, camera_active: true }
    });
  }

  // If this server is running on Linux (e.g. Raspberry Pi) without local AI venv, guide user to start AI on Laptop
  const hasLocalAi = fs.existsSync(localVenvPython) || fs.existsSync(fallbackPython) || Boolean(process.env.PYTHON_PATH);
  if (aiConfig.host !== '127.0.0.1' || !hasLocalAi) {
    const msg = `Chưa kết nối được Camera AI tại ${aiConfig.host}:${aiConfig.port}. Hãy mở CHAY_HE_THONG.bat trên máy tính (chọn mục 1) để bật Camera AI!`;
    return res.status(400).json({
      success: false,
      message: msg,
      error: msg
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

    if (ready) {
      forwardControl({
        customer_labels: customerLabels,
        sync_store_users: buildStoreActiveUsersPayload(),
        sync_enrolled_faces: buildEnrolledFacesPayload()
      }).catch(() => {});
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

// 3. STOP CAMERA AI (Releases physical cameras on BOTH remote GPU Laptop and local server!)
router.post('/stop', requireAdmin, async (req, res) => {
  let remoteStopped = false;
  try {
    await forwardControl({ camera_active: false });
    remoteStopped = true;
  } catch (err) {
    console.warn('[AI Vision] Stop forward notice:', err.message);
  }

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
    running: false,
    remoteStopped,
    message: 'Đã tắt Camera AI và nhả toàn bộ thiết bị camera!'
  });
});

function forwardPost(endpointPath, payloadObj, timeoutMs = 4500) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(payloadObj);
    const forwardReq = http.request(
      {
        hostname: aiConfig.host,
        port: aiConfig.port,
        path: endpointPath,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload)
        },
        timeout: timeoutMs
      },
      (resp) => {
        let data = '';
        resp.on('data', (c) => (data += c));
        resp.on('end', () => {
          try {
            resolve({ statusCode: resp.statusCode || 200, body: JSON.parse(data) });
          } catch {
            resolve({ statusCode: resp.statusCode || 200, body: { success: resp.statusCode < 400, message: data } });
          }
        });
      }
    );
    forwardReq.on('timeout', () => {
      forwardReq.destroy(new Error('Camera AI phản hồi quá chậm'));
    });
    forwardReq.on('error', (err) => reject(err));
    forwardReq.write(payload);
    forwardReq.end();
  });
}

function forwardControl(payloadObj) {
  return forwardPost('/api/control', payloadObj, 2500).then((r) => r.body);
}

// 4. CONTROL SETTINGS DYNAMICALLY (Admin)
router.post('/control', requireAdmin, async (req, res) => {
  const {
    source,
    mode,
    conf,
    mirror,
    shelf_mirror,
    shelf_flip_v,
    person_mirror,
    person_flip_v,
    cross_cam_invert,
    dual_cam,
    person_source
  } = req.body || {};
  if (source !== undefined) aiConfig.source = source;
  if (mode !== undefined) aiConfig.mode = mode;
  if (conf !== undefined) aiConfig.conf = conf;
  if (dual_cam !== undefined) aiConfig.dual_cam = Boolean(dual_cam);
  if (person_source !== undefined) aiConfig.person_source = person_source;
  if (shelf_mirror !== undefined) {
    aiConfig.shelf_mirror = Boolean(shelf_mirror);
    store.data.aiState.shelf_mirror = aiConfig.shelf_mirror;
  }
  if (shelf_flip_v !== undefined) {
    aiConfig.shelf_flip_v = Boolean(shelf_flip_v);
    store.data.aiState.shelf_flip_v = aiConfig.shelf_flip_v;
  }
  if (person_mirror !== undefined) {
    aiConfig.person_mirror = Boolean(person_mirror);
    store.data.aiState.person_mirror = aiConfig.person_mirror;
  }
  if (person_flip_v !== undefined) {
    aiConfig.person_flip_v = Boolean(person_flip_v);
    store.data.aiState.person_flip_v = aiConfig.person_flip_v;
  }
  if (cross_cam_invert !== undefined) {
    aiConfig.cross_cam_invert = Boolean(cross_cam_invert);
    store.data.aiState.cross_cam_invert = aiConfig.cross_cam_invert;
  }
  if (
    shelf_mirror !== undefined ||
    shelf_flip_v !== undefined ||
    person_mirror !== undefined ||
    person_flip_v !== undefined ||
    cross_cam_invert !== undefined
  ) {
    persistAiState();
  }

  const controlBody = {};
  if (source !== undefined) controlBody.source = aiConfig.source;
  if (mode !== undefined) controlBody.model_mode = aiConfig.mode;
  if (conf !== undefined) controlBody.conf = aiConfig.conf;
  if (dual_cam !== undefined) controlBody.dual_cam = aiConfig.dual_cam;
  if (person_source !== undefined) controlBody.person_source = aiConfig.person_source;
  if (shelf_mirror !== undefined) controlBody.shelf_mirror = aiConfig.shelf_mirror;
  if (shelf_flip_v !== undefined) controlBody.shelf_flip_v = aiConfig.shelf_flip_v;
  if (person_mirror !== undefined) controlBody.person_mirror = aiConfig.person_mirror;
  if (person_flip_v !== undefined) controlBody.person_flip_v = aiConfig.person_flip_v;
  if (cross_cam_invert !== undefined) controlBody.cross_cam_invert = aiConfig.cross_cam_invert;
  if (mirror !== undefined) controlBody.mirror = Boolean(mirror);

  try {
    const data = await forwardControl(controlBody);
    res.json(data);
  } catch (err) {
    res.json({ success: false, error: 'Không thể kết nối dịch vụ camera: ' + err.message });
  }
});

// 4b. LABEL DETECTED CUSTOMER (e.g. assign C001 -> "Thắng" and optional user_id)
router.post('/label-customer', requireAdmin, async (req, res) => {
  const { customer_id, customer_name, user_id } = req.body || {};
  const cid = String(customer_id || '').trim();
  const cname = String(customer_name || '').trim();
  if (!cid) {
    return res.status(400).json({ success: false, error: 'Thiếu mã khách hàng (customer_id)' });
  }
  let resolvedLabel = cname;
  if (cname) {
    const matchedUser = user_id
      ? store.data.users.find((u) => u._id === user_id && u.role !== 'admin')
      : findBestUserByLabel(cname, true);
    if (matchedUser) {
      resolvedLabel = matchedUser.name;
      bindCidToUser(cid, matchedUser, matchedUser.name);
    } else {
      customerLabels[cid] = cname;
      delete customerUserMap[cid];
    }
  } else {
    delete customerLabels[cid];
    delete customerUserMap[cid];
  }

  try {
    persistAiState();
    await forwardControl({
      customer_id: cid,
      customer_name: resolvedLabel,
      user_id: customerUserMap[cid] || ''
    });
  } catch {
    // AI process may not be running yet; label is cached and re-applied on start
  }

  res.json({ success: true, customer_labels: customerLabels, customer_user_map: customerUserMap });
});

// 4b-2. ENROLL PERSISTENT FACE ID FOR A CUSTOMER (captures live SFace embeddings before entering store!)
router.post('/enroll-face', requireAdmin, async (req, res) => {
  const { user_id, samples = 4 } = req.body || {};
  const user = store.data.users.find((u) => u._id === user_id && u.role !== 'admin');
  if (!user) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản khách hàng để đăng ký khuôn mặt.' });
  }

  try {
    const { statusCode, body } = await forwardPost(
      '/api/enroll-face',
      { user_id: user._id, name: user.name, samples: Math.max(1, Math.min(6, Number(samples) || 4)) },
      8000
    );
    if (!body?.success || !Array.isArray(body.embeddings) || body.embeddings.length === 0) {
      return res.status(statusCode >= 400 ? statusCode : 400).json({
        success: false,
        message: body?.error || body?.message || 'Không chụp được khuôn mặt từ Camera AI.'
      });
    }

    user.face_embeddings = body.embeddings.slice(0, 12);
    user.face_enrolled_at = new Date().toISOString();
    store.saveData();
    emitRealtime('users_status_updated');

    return res.json({
      success: true,
      user_id: user._id,
      name: user.name,
      face_sample_count: user.face_embeddings.length,
      message: body.message || `Đã đăng ký khuôn mặt Face ID cho ${user.name} (${user.face_embeddings.length} mẫu)!`
    });
  } catch (err) {
    return res.status(503).json({
      success: false,
      message: `Chưa kết nối được Camera AI để chụp khuôn mặt (${err.message}). Hãy đảm bảo Camera AI đang bật!`
    });
  }
});

// 4b-3. DELETE SAVED FACE ID FOR A CUSTOMER
router.delete('/enroll-face/:userId', requireAdmin, async (req, res) => {
  const user = store.data.users.find((u) => u._id === req.params.userId && u.role !== 'admin');
  if (!user) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy khách hàng' });
  }
  delete user.face_embeddings;
  delete user.face_enrolled_at;
  store.saveData();
  forwardControl({ delete_enrolled_face: user._id }).catch(() => {});
  emitRealtime('users_status_updated');
  res.json({ success: true, message: `Đã xóa dữ liệu khuôn mặt Face ID của ${user.name}.` });
});

// 4c. RESET CUSTOMER IDS & INTERACTION HISTORY (clears stale IDs like C002/C003)
router.post('/reset-customers', requireAdmin, async (req, res) => {
  Object.keys(customerLabels).forEach((k) => delete customerLabels[k]);
  Object.keys(customerUserMap).forEach((k) => delete customerUserMap[k]);
  pendingCameraEntries = [];
  persistAiState();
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
      hostname: aiConfig.host,
      port: aiConfig.port,
      path: targetPath,
      method: 'GET'
    },
    (proxyRes) => {
      const headers = {
        ...proxyRes.headers,
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'X-Accel-Buffering': 'no'
      };
      res.writeHead(proxyRes.statusCode || 200, headers);
      if (typeof res.flushHeaders === 'function') res.flushHeaders();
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

// Zero-lag MJPEG relay: keeps ONLY the newest JPEG frame and drops stale frames under Tailscale/Wi-Fi backpressure
function proxyMjpegStream(req, res, targetPath, errLabel) {
  req.socket?.setNoDelay(true);
  res.socket?.setNoDelay(true);

  const proxyReq = http.request(
    {
      hostname: aiConfig.host,
      port: aiConfig.port,
      path: targetPath,
      method: 'GET'
    },
    (proxyRes) => {
      proxyRes.socket?.setNoDelay(true);
      const statusCode = proxyRes.statusCode || 200;
      const headers = {
        ...proxyRes.headers,
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0',
        'X-Accel-Buffering': 'no'
      };
      res.writeHead(statusCode, headers);
      if (typeof res.flushHeaders === 'function') res.flushHeaders();

      if (statusCode !== 200) {
        proxyRes.pipe(res);
        return;
      }

      const HEADER_END = Buffer.from('\r\n\r\n');
      let acc = Buffer.alloc(0);
      let latestFrame = null;
      let waitingDrain = false;
      let closed = false;

      const writeFrame = (jpegBuf) => {
        if (closed || res.writableEnded) return;
        const header = Buffer.from(
          `--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${jpegBuf.length}\r\n\r\n`,
          'ascii'
        );
        const packet = Buffer.concat([header, jpegBuf, Buffer.from('\r\n')]);
        const ok = res.write(packet);
        if (!ok) {
          waitingDrain = true;
          res.once('drain', () => {
            waitingDrain = false;
            if (closed || !latestFrame) return;
            const next = latestFrame;
            latestFrame = null;
            writeFrame(next);
          });
        }
      };

      proxyRes.on('data', (chunk) => {
        if (closed) return;
        acc = acc.length === 0 ? chunk : Buffer.concat([acc, chunk]);

        // Prevent runaway buffer growth if stream framing is unexpected
        if (acc.length > 4 * 1024 * 1024) {
          acc = Buffer.alloc(0);
          return;
        }

        while (true) {
          const hdrEndIdx = acc.indexOf(HEADER_END);
          if (hdrEndIdx === -1) break;
          const hdrText = acc.subarray(0, hdrEndIdx).toString('ascii');
          const lenMatch = /Content-Length:\s*(\d+)/i.exec(hdrText);
          if (!lenMatch) {
            // Skip past malformed preamble
            acc = acc.subarray(hdrEndIdx + 4);
            continue;
          }
          const frameLen = parseInt(lenMatch[1], 10);
          const bodyStart = hdrEndIdx + 4;
          const bodyEnd = bodyStart + frameLen;
          if (acc.length < bodyEnd) break; // Wait for full JPEG frame

          const jpegBuf = Buffer.from(acc.subarray(bodyStart, bodyEnd));
          const nextOffset = acc.length >= bodyEnd + 2 && acc[bodyEnd] === 0x0d && acc[bodyEnd + 1] === 0x0a
            ? bodyEnd + 2
            : bodyEnd;
          acc = nextOffset < acc.length ? Buffer.from(acc.subarray(nextOffset)) : Buffer.alloc(0);

          if (!waitingDrain) {
            writeFrame(jpegBuf);
          } else {
            // Drop any older undelivered frame -> ALWAYS keep only the freshest live frame!
            latestFrame = jpegBuf;
          }
        }
      });

      proxyRes.on('end', () => {
        closed = true;
        if (!res.writableEnded) res.end();
      });

      proxyRes.on('error', () => {
        closed = true;
        if (!res.writableEnded) res.end();
      });

      req.on('close', () => {
        closed = true;
        latestFrame = null;
      });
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

// 5. PROXY VIDEO FEED (Shelf / Primary - Zero-Lag Latest-Frame MJPEG Relay)
router.get('/video_feed', requireAdminOrQueryToken, (req, res) => {
  proxyMjpegStream(req, res, '/video_feed', 'Camera stream unavailable');
});

// 5b. PROXY PERSON VIDEO FEED (Dual-Cam Person Re-ID - Zero-Lag Latest-Frame MJPEG Relay)
router.get('/video_feed_person', requireAdminOrQueryToken, (req, res) => {
  proxyMjpegStream(req, res, '/video_feed_person', 'Person camera stream unavailable');
});

// 6. PROXY SNAPSHOT (Shelf / Primary - Admin only)
router.get('/snapshot', requireAdminOrQueryToken, (req, res) => {
  proxyAiGet(req, res, '/snapshot', 'Camera snapshot unavailable');
});

// 6b. PROXY PERSON SNAPSHOT (Admin only)
router.get('/snapshot_person', requireAdminOrQueryToken, (req, res) => {
  proxyAiGet(req, res, '/snapshot_person', 'Person camera snapshot unavailable');
});

export default router;
