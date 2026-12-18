import QRCode from 'qrcode';

const BANK_BIN_MAP = {
  ICB: '970415',
  VIETINBANK: '970415',
  MB: '970422',
  MBBANK: '970422',
  VCB: '970436',
  VIETCOMBANK: '970436',
  TCB: '970407',
  TECHCOMBANK: '970407',
  ACB: '970416',
  TPB: '970423',
  TPBANK: '970423',
  VPB: '970432',
  VPBANK: '970432',
  BIDV: '970418',
  AGR: '970405',
  AGRIBANK: '970405',
  STB: '970403',
  SACOMBANK: '970403',
  VIB: '970441',
  SHB: '970443',
  OCB: '970448',
  MSB: '970426',
  HDB: '970437',
  HDBANK: '970437',
  SEAB: '970440',
  SEABANK: '970440',
  LPB: '970449'
};

function tlv(id, value) {
  const str = String(value ?? '');
  return `${id}${String(str.length).padStart(2, '0')}${str}`;
}

/**
 * CRC-16/CCITT-FALSE (polynomial 0x1021, initial value 0xFFFF) per EMVCo MPM spec.
 */
export function computeCrc16Ccitt(payload) {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i += 1) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function sanitizeAsciiMemo(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^A-Za-z0-9 \-_.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 50);
}

/**
 * Builds a valid NAPAS 247 VietQR EMVCo Merchant-Presented QR payload string with CRC-16 checksum.
 */
export function buildVietQrEmvPayload({ bankId, bankAccount, amount, content }) {
  const normalizedBank = String(bankId || 'MB').trim().toUpperCase();
  const bankBin = /^\d{6}$/.test(normalizedBank)
    ? normalizedBank
    : (BANK_BIN_MAP[normalizedBank] || '970422');
  const cleanAccount = String(bankAccount || '').trim();
  const numericAmount = Math.max(0, Math.round(Number(amount) || 0));
  const cleanContent = content !== undefined && content !== null
    ? sanitizeAsciiMemo(content)
    : (numericAmount > 0 ? 'TAP TAKE GO' : '');

  const beneficiary = tlv('00', bankBin) + tlv('01', cleanAccount);
  const merchantAccountInfo =
    tlv('00', 'A000000727') +
    tlv('01', beneficiary) +
    tlv('02', 'QRIBFTTA');

  let body = '';
  body += tlv('00', '01'); // Payload Format Indicator
  body += tlv('01', numericAmount > 0 ? '12' : '11'); // 12 = Dynamic, 11 = Static
  body += tlv('38', merchantAccountInfo); // VietQR NAPAS 247
  body += tlv('53', '704'); // VND (ISO 4217)
  if (numericAmount > 0) {
    body += tlv('54', String(numericAmount));
  }
  body += tlv('58', 'VN'); // Country Code
  if (cleanContent) {
    body += tlv('62', tlv('08', cleanContent)); // Purpose of Transaction / Transfer Memo
  }
  body += '6304'; // CRC tag + length

  return body + computeCrc16Ccitt(body);
}

/**
 * Generates both:
 * - vietQrUrl: official VietQR QuickLink PNG image (https://img.vietqr.io/image/...)
 * - qrString & base64QR: genuine NAPAS 247 EMVCo CRC-16 QR code for offline fallback
 */
export async function generateVietQR({ bankId, bankAccount, accountName, amount, content }) {
  const numericAmount = Math.max(0, Math.round(Number(amount) || 0));
  const memo = content !== undefined && content !== null
    ? String(content)
    : (numericAmount > 0 ? 'TAP TAKE GO' : '');
  const sanitizedContent = encodeURIComponent(memo);
  const sanitizedAccountName = encodeURIComponent(accountName || '');

  // Official VietQR QuickLink PNG URL: pure square QR (minimal margin), bill-specific when amount > 0
  const vietQrUrl = numericAmount > 0
    ? `https://img.vietqr.io/image/${bankId}-${bankAccount}-qr_only.png?amount=${numericAmount}&addInfo=${sanitizedContent}&accountName=${sanitizedAccountName}`
    : `https://img.vietqr.io/image/${bankId}-${bankAccount}-qr_only.png?accountName=${sanitizedAccountName}`;

  // Genuine EMVCo NAPAS 247 VietQR payload string (scannable by all Vietnamese banking apps offline)
  const qrString = buildVietQrEmvPayload({
    bankId,
    bankAccount,
    amount: numericAmount,
    content: memo
  });

  let base64QR = '';
  try {
    base64QR = await QRCode.toDataURL(qrString, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 384,
      color: {
        dark: '#0f172a',
        light: '#ffffff'
      }
    });
  } catch (err) {
    console.warn('QR code generation error:', err.message);
  }

  return {
    vietQrUrl,
    qrString,
    base64QR,
    bankId,
    bankAccount,
    accountName,
    amount: numericAmount,
    content: memo
  };
}
