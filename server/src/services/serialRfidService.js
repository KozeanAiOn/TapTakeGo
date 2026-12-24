import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { processScan } from './gateService.js';

let pollTimer = null;
const attachedDevices = new Map();

function findLinuxSerialCandidates() {
  if (process.env.RFID_SERIAL_DEVICE) {
    return fs.existsSync(process.env.RFID_SERIAL_DEVICE) ? [process.env.RFID_SERIAL_DEVICE] : [];
  }
  try {
    return fs
      .readdirSync('/dev')
      .filter((name) => /^tty(USB|ACM)\d+$/.test(name))
      .map((name) => path.join('/dev', name));
  } catch {
    return [];
  }
}

function attachDevice(devPath) {
  if (attachedDevices.has(devPath)) return;

  execFile('stty', ['-F', devPath, '115200', 'cs8', '-cstopb', '-parenb', 'raw', '-echo'], (err) => {
    if (err || attachedDevices.has(devPath)) return;

    let stream = null;
    try {
      stream = fs.createReadStream(devPath, { encoding: 'utf8' });
    } catch {
      return;
    }

    let buffer = '';
    const cleanup = () => {
      attachedDevices.delete(devPath);
      try {
        stream.destroy();
      } catch {}
    };

    attachedDevices.set(devPath, cleanup);
    console.log(`📡 [Pi USB RFID] Listening on ${devPath} (115200 baud)`);

    stream.on('data', async (chunk) => {
      buffer += chunk;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        try {
          const parsed = JSON.parse(line);
          if (parsed && typeof parsed.uid === 'string' && parsed.uid.trim()) {
            await processScan({ uid: parsed.uid.trim(), source: 'PI_USB_RFID' });
          }
        } catch {
          // Ignore non-JSON or unrelated serial output
        }
      }
    });

    stream.on('error', cleanup);
    stream.on('close', cleanup);
  });
}

export function startPiUsbRfidWatcher() {
  if (process.platform !== 'linux') return;
  if (process.env.DISABLE_USB_RFID_WATCHER === 'true') return;

  const scanDevices = () => {
    for (const devPath of findLinuxSerialCandidates()) {
      if (!attachedDevices.has(devPath)) {
        attachDevice(devPath);
      }
    }
  };

  scanDevices();
  if (!pollTimer) {
    pollTimer = setInterval(scanDevices, 5000);
    if (typeof pollTimer.unref === 'function') pollTimer.unref();
  }
}

export function stopPiUsbRfidWatcher() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  for (const cleanup of Array.from(attachedDevices.values())) {
    cleanup();
  }
}
