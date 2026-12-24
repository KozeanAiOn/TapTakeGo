import React, { useEffect, useId, useRef, useState } from 'react';
import { apiFetch, socket } from '../services/api';
import {
  CheckCircle2,
  CreditCard,
  Eye,
  EyeOff,
  Lock,
  Phone,
  Radio,
  RotateCcw,
  User,
  Usb,
  X
} from 'lucide-react';

/**
 * Two-step account registration modal:
 *   Step 1 ('scan'): Wait for an unregistered RFID card tap (Web Serial or Socket.IO).
 *   Step 2 ('form'): Fill customer credentials and link the scanned RFID card on submit.
 */
export default function RfidRegisterModal({
  isOpen,
  onClose,
  onCreated,
  endpoint = '/auth/register',
  title = 'Tạo tài khoản mới',
  subtitle = 'Bước 1/2: Quét thẻ RFID để gắn vào tài khoản',
  externalRfidConnected,
  onConnectExternalRfid,
  incomingScan
}) {
  const headingId = useId();
  const dialogRef = useRef(null);
  const localPortRef = useRef(null);
  const localReaderRef = useRef(null);
  const localKeepReadingRef = useRef(false);
  const lastSeqRef = useRef(0);

  const [step, setStep] = useState('scan'); // 'scan' | 'form'
  const [scannedUid, setScannedUid] = useState('');
  const [checkingUid, setCheckingUid] = useState(false);
  const [scanError, setScanError] = useState('');
  const [showManualUid, setShowManualUid] = useState(false);
  const [manualUidInput, setManualUidInput] = useState('');

  const [localSerialConnected, setLocalSerialConnected] = useState(false);
  const [localSerialConnecting, setLocalSerialConnecting] = useState(false);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const hasExternalSerial = externalRfidConnected !== undefined;
  const isSerialConnected = hasExternalSerial ? externalRfidConnected : localSerialConnected;
  const supportsWebSerial = typeof navigator !== 'undefined' && 'serial' in navigator;

  const stopLocalSerial = async () => {
    localKeepReadingRef.current = false;
    try {
      if (localReaderRef.current) {
        await localReaderRef.current.cancel();
        localReaderRef.current.releaseLock();
        localReaderRef.current = null;
      }
    } catch {}
    try {
      if (localPortRef.current) {
        await localPortRef.current.close();
        localPortRef.current = null;
      }
    } catch {}
    setLocalSerialConnected(false);
  };

  // Open / close native <dialog> via showModal()
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      setStep('scan');
      setScannedUid('');
      setScanError('');
      setShowManualUid(false);
      setManualUidInput('');
      setName('');
      setPhone('');
      setPassword('');
      setShowPass(false);
      setFormError('');
      setSuccessMsg('');
      if (!dialog.open) {
        dialog.showModal();
      }
    } else {
      stopLocalSerial();
      if (dialog.open) {
        dialog.close();
      }
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      stopLocalSerial();
    };
  }, []);

  const verifyAndAdvanceWithUid = async (rawUid) => {
    const candidate = String(rawUid || '').trim().toUpperCase();
    if (!candidate || checkingUid) return;

    setCheckingUid(true);
    setScanError('');
    try {
      const res = await apiFetch('/gate/check-uid', {
        method: 'POST',
        body: JSON.stringify({ uid: candidate })
      });
      if (!res.available) {
        setScanError(
          `Thẻ RFID ${res.uid} đã được liên kết với tài khoản "${res.assignedTo || 'khác'}". Vui lòng quẹt thẻ chưa đăng ký.`
        );
        return;
      }
      setScannedUid(res.uid);
      setFormError('');
      setStep('form');
    } catch (err) {
      setScanError(err.message || 'Không kiểm tra được mã thẻ RFID.');
    } finally {
      setCheckingUid(false);
    }
  };

  // Handle UID forwarded from AdminPortal's open Web Serial reader
  useEffect(() => {
    if (!isOpen || step !== 'scan') return;
    if (!incomingScan?.uid || incomingScan.seq === lastSeqRef.current) return;
    lastSeqRef.current = incomingScan.seq;
    verifyAndAdvanceWithUid(incomingScan.uid);
  }, [incomingScan, isOpen, step]);

  // Listen to real-time RFID scans routed through the server (Socket.IO)
  useEffect(() => {
    if (!isOpen || step !== 'scan') return;

    const onGateScan = (payload) => {
      if (!payload) return;
      if (payload.type === 'UNREGISTERED' && payload.uid) {
        verifyAndAdvanceWithUid(payload.uid);
        return;
      }
      const existingUid = payload.event?.uid || payload.uid;
      if (existingUid && payload.user?.name) {
        setScanError(
          `Thẻ RFID ${existingUid} đã thuộc tài khoản "${payload.user.name}". Vui lòng quẹt thẻ mới chưa đăng ký.`
        );
      }
    };

    socket.on('gate_scan_event', onGateScan);
    return () => {
      socket.off('gate_scan_event', onGateScan);
    };
  }, [isOpen, step]);

  const connectLocalSerial = async () => {
    if (onConnectExternalRfid) {
      await onConnectExternalRfid();
      return;
    }
    if (!supportsWebSerial) {
      setScanError('Trình duyệt này không hỗ trợ Web Serial USB. Hãy dùng Chrome/Edge trên máy tính hoặc quẹt qua cổng RFID hệ thống.');
      return;
    }

    try {
      setLocalSerialConnecting(true);
      setScanError('');
      const port = await navigator.serial.requestPort();
      await port.open({ baudRate: 115200, dataBits: 8, stopBits: 1, parity: 'none', flowControl: 'none' });
      localPortRef.current = port;
      localKeepReadingRef.current = true;
      setLocalSerialConnected(true);
      setLocalSerialConnecting(false);

      const decoder = new TextDecoder();
      let buffer = '';
      const reader = port.readable.getReader();
      localReaderRef.current = reader;

      while (localKeepReadingRef.current) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
          try {
            const parsed = JSON.parse(line);
            if (parsed.uid) {
              await verifyAndAdvanceWithUid(parsed.uid);
            }
          } catch {
            if (/^[0-9A-Fa-f\s:-]{8,24}$/.test(line)) {
              await verifyAndAdvanceWithUid(line);
            }
          }
        }
      }
    } catch (err) {
      setLocalSerialConnecting(false);
      if (err.name !== 'NotFoundError') {
        setScanError(`Không mở được cổng USB RFID: ${err.message}`);
      }
      await stopLocalSerial();
    }
  };

  const handleManualUidConfirm = (e) => {
    e.preventDefault();
    verifyAndAdvanceWithUid(manualUidInput);
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    if (!scannedUid) {
      setStep('scan');
      return;
    }

    setSubmitting(true);
    setFormError('');
    setSuccessMsg('');
    try {
      const res = await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          phone_number: phone.trim(),
          password: password.trim(),
          rfid_card_id: scannedUid,
          role: 'customer'
        })
      });
      const msg = res.message || `Đã tạo tài khoản ${name.trim()} và liên kết thẻ RFID ${scannedUid}!`;
      setSuccessMsg(msg);
      await stopLocalSerial();
      setTimeout(() => {
        onCreated?.(res.user, msg, res.token || null);
        onClose?.();
      }, 450);
    } catch (err) {
      setFormError(err.message || 'Không thể tạo tài khoản.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    stopLocalSerial();
    onClose?.();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      onCancel={(e) => {
        e.preventDefault();
        handleClose();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-[28px] border border-black/[0.08] bg-white p-0 text-[#1D1D1F] shadow-2xl open:animate-fade-in"
    >
      <div className="relative p-6">
        <button
          type="button"
          onClick={handleClose}
          aria-label="Đóng cửa sổ tạo tài khoản"
          className="absolute top-4 right-4 p-2 text-[#6E6E73] hover:text-[#1D1D1F] rounded-full hover:bg-black/[0.05] transition"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Header + Step Indicator */}
        <div className="pr-8 pb-4 border-b border-black/[0.06]">
          <div className="flex items-center gap-2 mb-2">
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                step === 'scan'
                  ? 'bg-[#0071E3] text-white'
                  : 'bg-emerald-500/10 text-emerald-700'
              }`}
            >
              1. Quét thẻ RFID
            </span>
            <span className="text-slate-300 text-xs">→</span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                step === 'form'
                  ? 'bg-[#0071E3] text-white'
                  : 'bg-[#EFEFF4] text-[#6E6E73]'
              }`}
            >
              2. Điền thông tin
            </span>
          </div>
          <h1 id={headingId} className="text-lg font-bold text-[#1D1D1F]">
            {step === 'scan' ? 'Quét thẻ RFID đăng ký' : title}
          </h1>
          <p className="text-xs text-[#6E6E73] mt-0.5">
            {step === 'scan'
              ? subtitle
              : 'Bước 2/2: Nhập thông tin để hoàn tất liên kết thẻ vào tài khoản'}
          </p>
        </div>

        {/* STEP 1: SCAN RFID CARD */}
        {step === 'scan' && (
          <div className="pt-5 space-y-4">
            <div className="rounded-2xl border border-dashed border-[#0071E3]/30 bg-[#F5F5F7] p-6 text-center">
              <div className="relative mx-auto mb-3 w-20 h-20 flex items-center justify-center">
                <span className="absolute inset-0 rounded-full bg-[#0071E3]/15 animate-ping" />
                <div className="relative w-16 h-16 rounded-2xl bg-[#0071E3] text-white flex items-center justify-center shadow-lg shadow-[#0071E3]/25">
                  <Radio className="w-8 h-8" />
                </div>
              </div>

              <p className="text-sm font-bold text-[#1D1D1F]">
                {checkingUid
                  ? 'Đang kiểm tra thẻ RFID...'
                  : 'Chạm / quẹt thẻ RFID vào đầu đọc'}
              </p>
              <p className="text-xs text-[#6E6E73] mt-1">
                Ngay khi đầu đọc nhận thẻ hợp lệ, cửa sổ điền thông tin tài khoản sẽ tự động mở ra.
              </p>

              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {isSerialConnected ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/10 text-emerald-700 text-xs font-semibold">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    Đầu đọc RFID USB đang sẵn sàng chờ thẻ
                  </span>
                ) : supportsWebSerial ? (
                  <button
                    type="button"
                    autoFocus
                    onClick={connectLocalSerial}
                    disabled={localSerialConnecting}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-[#0071E3] hover:bg-[#005BB5] text-white rounded-xl text-xs font-semibold shadow-sm transition active:scale-[0.99]"
                  >
                    <Usb className="w-4 h-4" />
                    {localSerialConnecting ? 'Đang kết nối cổng USB...' : 'Kết nối đầu đọc RFID USB'}
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 text-slate-600 text-xs font-medium">
                    Đang chờ tín hiệu quẹt thẻ từ đầu đọc hệ thống...
                  </span>
                )}
              </div>
            </div>

            {scanError && (
              <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold rounded-xl">
                {scanError}
              </div>
            )}

            {/* Optional manual fallback */}
            <div className="pt-1 border-t border-slate-100">
              {!showManualUid ? (
                <div className="flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={() => setShowManualUid(true)}
                    className="text-slate-500 hover:text-blue-600 font-medium underline underline-offset-2"
                  >
                    Nhập mã UID thủ công
                  </button>
                  <button
                    type="button"
                    onClick={handleClose}
                    className="px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold"
                  >
                    Hủy
                  </button>
                </div>
              ) : (
                <form onSubmit={handleManualUidConfirm} className="space-y-2">
                  <label htmlFor="manual-rfid-uid" className="text-xs font-semibold text-slate-700 block">
                    Mã UID thẻ RFID
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="manual-rfid-uid"
                      type="text"
                      required
                      value={manualUidInput}
                      onChange={(e) => setManualUidInput(e.target.value)}
                      placeholder="VD: 4F BC 4B 41"
                      className="flex-1 px-3 py-2 text-xs font-mono uppercase rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                    <button
                      type="submit"
                      disabled={checkingUid}
                      className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold"
                    >
                      Tiếp tục
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}

        {/* STEP 2: FILL CUSTOMER INFO & LINK RFID CARD */}
        {step === 'form' && (
          <form onSubmit={handleCreateSubmit} className="pt-4 space-y-3.5">
            {/* Scanned RFID Card Banner */}
            <div className="flex items-center justify-between gap-2 p-3 rounded-2xl bg-emerald-50 border border-emerald-200">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <CreditCard className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-emerald-700">Thẻ RFID sẽ liên kết</p>
                  <p className="font-mono text-sm font-extrabold text-emerald-950 truncate">{scannedUid}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setStep('scan');
                  setScannedUid('');
                  setScanError('');
                  setFormError('');
                }}
                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-bold transition"
              >
                <RotateCcw className="w-3 h-3" /> Quét lại
              </button>
            </div>

            {formError && (
              <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium rounded-xl">
                {formError}
              </div>
            )}
            {successMsg && (
              <div role="status" className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-medium rounded-xl flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" /> {successMsg}
              </div>
            )}

            <div>
              <label htmlFor="rfid-reg-name" className="text-xs font-semibold text-slate-700 block mb-1">
                Họ và tên *
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="rfid-reg-name"
                  type="text"
                  required
                  autoFocus
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nguyễn Văn A"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50/60 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>
            </div>

            <div>
              <label htmlFor="rfid-reg-phone" className="text-xs font-semibold text-slate-700 block mb-1">
                Số điện thoại / Tên đăng nhập *
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="rfid-reg-phone"
                  type="tel"
                  required
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0912345678"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50/60 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>
            </div>

            <div>
              <label htmlFor="rfid-reg-password" className="text-xs font-semibold text-slate-700 block mb-1">
                Mật khẩu *
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="rfid-reg-password"
                  type={showPass ? 'text' : 'password'}
                  required
                  minLength={3}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Tối thiểu 3 ký tự"
                  className="w-full pl-10 pr-10 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50/60 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  aria-label={showPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="pt-2 flex gap-2">
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 py-2.5 bg-[#0071E3] hover:bg-[#005BB5] disabled:opacity-60 text-white rounded-xl text-sm font-semibold shadow-sm transition active:scale-[0.99]"
              >
                {submitting ? 'Đang lưu & liên kết thẻ...' : 'Tạo tài khoản & Liên kết thẻ'}
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-sm font-semibold"
              >
                Hủy
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
