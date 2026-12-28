import aedes from 'aedes';
import net from 'net';
import mqtt from 'mqtt';
import {
  handleWeightChange,
  handleAbsoluteWeightReading,
  handleCustomerEntry,
  registerMQTTPublisher,
  emitRealtime
} from './cartService.js';
import { processScan, updateRfidMqttStatus } from './gateService.js';

let aedesInstance = null;
let brokerServer = null;
let clientInstance = null;
const lastScaleAcks = new Map();
const pendingAckWaiters = new Map();

function resolveAckWaiters(slotId, ackPayload) {
  const waiters = pendingAckWaiters.get(slotId);
  if (!waiters || waiters.length === 0) return;
  pendingAckWaiters.delete(slotId);
  for (const w of waiters) {
    clearTimeout(w.timer);
    w.resolve(ackPayload);
  }
}

export async function initMQTT(brokerUrl = 'mqtt://127.0.0.1:1883', port = 1883) {
  // Step 1: Attempt to start embedded Aedes broker if port 1883 is free
  try {
    aedesInstance = aedes();
    brokerServer = net.createServer(aedesInstance.handle);

    await new Promise((resolve) => {
      brokerServer.listen(port, '0.0.0.0', () => {
        console.log(`📡 [MQTT Broker] Embedded Aedes broker running on port ${port}`);
        resolve();
      });

      brokerServer.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
          console.log(`ℹ️ [MQTT Broker] Port ${port} is already in use (e.g. Mosquitto active). Using existing broker.`);
        } else {
          console.warn(`⚠️ [MQTT Broker] Server notice: ${err.message}`);
        }
        resolve();
      });
    });
  } catch (err) {
    console.warn(`[MQTT] Broker start notice:`, err.message);
  }

  // Small delay to ensure port socket is accepting connections
  await new Promise((r) => setTimeout(r, 200));

  // Step 2: Connect MQTT Client to broker
  try {
    clientInstance = mqtt.connect(brokerUrl, {
      reconnectPeriod: 3000,
      connectTimeout: 5000
    });

    clientInstance.on('connect', () => {
      console.log(`🔌 [MQTT Client] Connected to MQTT broker at ${brokerUrl}`);
      // Subscriptions
      clientInstance.subscribe('store/sensor/weight', (err) => {
        if (!err) console.log(' Subscribed to topic: store/sensor/weight');
      });
      clientInstance.subscribe('store/sensor/ack', (err) => {
        if (!err) console.log(' Subscribed to topic: store/sensor/ack');
      });
      clientInstance.subscribe('store/gate/entry', (err) => {
        if (!err) console.log(' Subscribed to topic: store/gate/entry');
      });
      clientInstance.subscribe('store/gate/exit', (err) => {
        if (!err) console.log(' Subscribed to topic: store/gate/exit');
      });
      clientInstance.subscribe('store/gate/rfid', (err) => {
        if (!err) console.log(' Subscribed to topic: store/gate/rfid');
      });
      clientInstance.subscribe('store/gate/status', (err) => {
        if (!err) console.log(' Subscribed to topic: store/gate/status');
      });
    });

    clientInstance.on('message', async (topic, message) => {
      try {
        const payloadStr = message.toString();
        let payload = {};
        try {
          payload = JSON.parse(payloadStr);
        } catch {
          payload = { raw: payloadStr };
        }

        console.log(`📥 [MQTT Message] Topic [${topic}]:`, payload);

        if (topic === 'store/sensor/weight') {
          // Support both absolute live weight { slot_id, weight, pcs, factor, unit_weight, stable, event_id, offline, resync }
          // and delta variation { slot_id, weight_change, event_id }
          const {
            slot_id,
            weight,
            grams,
            pcs,
            factor,
            unit_weight,
            error: sensorError,
            diff_pct,
            stable,
            weight_change,
            user_id,
            card_id,
            auto_cart,
            event_id,
            eventId,
            offline,
            resync,
            reason
          } = payload;
          const liveWeight = weight !== undefined ? weight : grams;
          if (slot_id !== undefined && (offline === true || liveWeight !== undefined)) {
            await handleAbsoluteWeightReading({
              slotId: slot_id,
              weight: liveWeight,
              pcs,
              factor,
              unitWeight: unit_weight,
              sensorError: sensorError || null,
              diffPct: diff_pct ?? null,
              stable,
              userId: user_id || card_id || null,
              autoCart: auto_cart !== false,
              eventId: eventId ?? event_id ?? null,
              offline: Boolean(offline),
              resync: Boolean(resync),
              reason: reason || ''
            });
          } else if (slot_id !== undefined && weight_change !== undefined) {
            await handleWeightChange(slot_id, Number(weight_change), user_id || card_id || null, {
              eventId: eventId ?? event_id ?? null
            });
          }
        } else if (topic === 'store/sensor/ack') {
          const cleanSlotId = String(payload.slot_id || '').trim().toUpperCase();
          if (cleanSlotId) {
            const ackRecord = {
              ...payload,
              slot_id: cleanSlotId,
              received_at: new Date().toISOString()
            };
            lastScaleAcks.set(cleanSlotId, ackRecord);
            resolveAckWaiters(cleanSlotId, ackRecord);
            emitRealtime('scale_command_ack', ackRecord);
          }
        } else if (topic === 'store/gate/status') {
          updateRfidMqttStatus(payload);
        } else if (topic === 'store/gate/entry' || topic === 'store/gate/exit' || topic === 'store/gate/rfid') {
          // Ignore server-originated gate unlock commands ({ command: 'OPEN', ... }) to avoid self-echo loop
          if (payload.command) return;
          // Hardware RFID scanner sends: { "uid": "4F BC 4B 41", "device_id": "RFID_GATE_01" }
          const cardUid = payload.uid || payload.rfid_card_id || payload.card_id;
          if (cardUid) {
            updateRfidMqttStatus({
              device_id: payload.device_id || payload.reader_id || 'RFID_GATE_01',
              online: true,
              rfid_ready: true
            });
            const scanResult = await processScan({ uid: String(cardUid), source: 'MQTT' });
            if (scanResult && !scanResult.ignored) {
              const fbType = scanResult.unregistered
                ? 'UNREGISTERED'
                : (scanResult.mode || (scanResult.ok ? 'ENTRY' : 'ERROR'));
              publishMQTT('store/gate/feedback', {
                ok: Boolean(scanResult.ok),
                type: fbType,
                uid: scanResult.uid || scanResult.event?.uid || String(cardUid)
              });
            }
          }
        }
      } catch (err) {
        console.error('Error handling MQTT message:', err);
      }
    });

    clientInstance.on('error', (err) => {
      console.warn('⚠️ [MQTT Client] Notice:', err.message);
    });

    // Register publisher
    registerMQTTPublisher((topic, payload) => {
      if (clientInstance && clientInstance.connected) {
        clientInstance.publish(topic, JSON.stringify(payload));
      }
    });
  } catch (err) {
    console.error('Failed to setup MQTT client:', err);
  }
}

export function publishMQTT(topic, payload) {
  const message = typeof payload === 'string' ? payload : JSON.stringify(payload);
  if (clientInstance && clientInstance.connected) {
    clientInstance.publish(topic, message);
    return true;
  }
  if (aedesInstance) {
    try {
      aedesInstance.publish({
        cmd: 'publish',
        qos: 0,
        dup: false,
        retain: false,
        topic,
        payload: Buffer.from(message, 'utf8')
      });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function getLastScaleAck(slotId) {
  const clean = String(slotId || '').trim().toUpperCase();
  return clean ? (lastScaleAcks.get(clean) || null) : null;
}

export function sendScaleCommandViaMQTT(slotId, commandStr, { timeoutMs = 2000 } = {}) {
  const cleanSlotId = String(slotId || '').trim().toUpperCase();
  const cleanCmd = String(commandStr || '').trim();
  const topic = `store/sensor/cmd/${cleanSlotId}`;

  if (!cleanSlotId || !cleanCmd) {
    return Promise.resolve({ sent: false, acked: false, ack: null, topic, error: 'Thiếu slot_id hoặc lệnh điều khiển' });
  }

  const sent = publishMQTT(topic, { cmd: cleanCmd });
  if (!sent) {
    return Promise.resolve({
      sent: false,
      acked: false,
      ack: null,
      topic,
      error: 'MQTT Broker chưa sẵn sàng trên máy chủ'
    });
  }

  // Broadcast to ALL doesn't await a single slot ACK
  if (cleanSlotId === 'ALL' || timeoutMs <= 0) {
    return Promise.resolve({ sent: true, acked: false, ack: null, topic });
  }

  return new Promise((resolve) => {
    const entry = {
      resolve: (ack) => resolve({ sent: true, acked: true, ack, topic }),
      timer: null
    };
    entry.timer = setTimeout(() => {
      const list = pendingAckWaiters.get(cleanSlotId);
      if (list) {
        const idx = list.indexOf(entry);
        if (idx !== -1) list.splice(idx, 1);
        if (list.length === 0) pendingAckWaiters.delete(cleanSlotId);
      }
      resolve({ sent: true, acked: false, ack: null, topic });
    }, timeoutMs);

    if (!pendingAckWaiters.has(cleanSlotId)) {
      pendingAckWaiters.set(cleanSlotId, []);
    }
    pendingAckWaiters.get(cleanSlotId).push(entry);
  });
}
