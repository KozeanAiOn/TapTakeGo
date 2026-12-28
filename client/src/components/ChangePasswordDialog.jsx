import React, { useEffect, useId, useRef, useState } from 'react';
import { apiFetch } from '../services/api';
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound, Lock, X } from 'lucide-react';

/**
 * Accessible native <dialog> for customer password change (shared between Desktop Web & Mobile APK App).
 * Enforces verifying current password first and rejecting a new password identical to the old password.
 */
export default function ChangePasswordDialog({
  isOpen,
  onClose,
  onSuccess,
  variant = 'modal' // 'modal' (Web desktop) | 'sheet' (Mobile app bottom sheet)
}) {
  const uid = useId();
  const headingId = `${uid}-title`;
  const currentId = `${uid}-current`;
  const newId = `${uid}-new`;
  const confirmId = `${uid}-confirm`;
  const rulesId = `${uid}-rules`;
  const currentErrId = `${uid}-current-err`;
  const newErrId = `${uid}-new-err`;
  const confirmErrId = `${uid}-confirm-err`;

  const dialogRef = useRef(null);
  const currentInputRef = useRef(null);
  const newInputRef = useRef(null);
  const confirmInputRef = useRef(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [touched, setTouched] = useState({ current: false, next: false, confirm: false });
  const [fieldErrors, setFieldErrors] = useState({ current: '', next: '', confirm: '' });
  const [serverMessage, setServerMessage] = useState(null); // { type: 'success' | 'error', text: string }
  const [submitting, setSubmitting] = useState(false);

  // Sync open/close state with native <dialog>.showModal()
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;

    if (isOpen) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowCurrent(false);
      setShowNew(false);
      setShowConfirm(false);
      setTouched({ current: false, next: false, confirm: false });
      setFieldErrors({ current: '', next: '', confirm: '' });
      setServerMessage(null);
      setSubmitting(false);
      if (!dlg.open) {
        dlg.showModal();
      }
    } else if (dlg.open) {
      dlg.close();
    }
  }, [isOpen]);

  // Native close handler + pointer-bounds fallback when <dialog closedby="any"> is unavailable
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return undefined;

    const onNativeClose = () => {
      dlg.returnValue = '';
      onClose?.();
    };
    dlg.addEventListener('close', onNativeClose);

    let cleanupFallback = null;
    if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
      const isOutside = (e) => {
        const r = dlg.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      const onDown = (e) => {
        pressedOutside = isOutside(e);
      };
      const onUp = (e) => {
        if (pressedOutside && isOutside(e)) dlg.close();
        pressedOutside = false;
      };
      dlg.addEventListener('pointerdown', onDown);
      dlg.addEventListener('pointerup', onUp);
      cleanupFallback = () => {
        dlg.removeEventListener('pointerdown', onDown);
        dlg.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dlg.removeEventListener('close', onNativeClose);
      if (cleanupFallback) cleanupFallback();
    };
  }, [onClose]);

  const computeErrors = (curVal, nextVal, confVal) => {
    const cur = curVal.trim();
    const nxt = nextVal.trim();
    const cnf = confVal.trim();
    const errs = { current: '', next: '', confirm: '' };

    if (!cur) {
      errs.current = 'Vui lòng nhập mật khẩu cũ.';
    }
    if (!nxt) {
      errs.next = 'Vui lòng nhập mật khẩu mới.';
    } else if (nxt.length < 3) {
      errs.next = 'Mật khẩu mới cần ít nhất 3 ký tự.';
    } else if (cur && nxt === cur) {
      errs.next = 'Mật khẩu mới không được trùng với mật khẩu cũ.';
    }

    if (!cnf) {
      errs.confirm = 'Vui lòng nhập lại mật khẩu mới để xác nhận.';
    } else if (nxt && cnf !== nxt) {
      errs.confirm = 'Mật khẩu nhập lại chưa khớp với mật khẩu mới.';
    }
    return errs;
  };

  const handleBlur = (field) => {
    const nextTouched = { ...touched, [field]: true };
    setTouched(nextTouched);
    const computed = computeErrors(currentPassword, newPassword, confirmPassword);
    setFieldErrors((prev) => ({
      current: nextTouched.current ? computed.current : prev.current,
      next: nextTouched.next ? computed.next : prev.next,
      confirm: nextTouched.confirm ? computed.confirm : prev.confirm
    }));
  };

  const handleChangeCurrent = (val) => {
    setCurrentPassword(val);
    setServerMessage(null);
    const computed = computeErrors(val, newPassword, confirmPassword);
    setFieldErrors((prev) => ({
      ...prev,
      current: prev.current ? computed.current : '',
      next: prev.next || touched.next ? computed.next : ''
    }));
  };

  const handleChangeNew = (val) => {
    setNewPassword(val);
    setServerMessage(null);
    const computed = computeErrors(currentPassword, val, confirmPassword);
    setFieldErrors((prev) => ({
      ...prev,
      next: prev.next ? computed.next : '',
      confirm: prev.confirm || touched.confirm ? computed.confirm : ''
    }));
  };

  const handleChangeConfirm = (val) => {
    setConfirmPassword(val);
    setServerMessage(null);
    const computed = computeErrors(currentPassword, newPassword, val);
    setFieldErrors((prev) => ({
      ...prev,
      confirm: prev.confirm ? computed.confirm : ''
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;

    const allTouched = { current: true, next: true, confirm: true };
    setTouched(allTouched);
    const computed = computeErrors(currentPassword, newPassword, confirmPassword);
    setFieldErrors(computed);
    setServerMessage(null);

    if (computed.current) {
      currentInputRef.current?.focus();
      return;
    }
    if (computed.next) {
      newInputRef.current?.focus();
      return;
    }
    if (computed.confirm) {
      confirmInputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: currentPassword.trim(),
          new_password: newPassword.trim(),
          confirm_password: confirmPassword.trim()
        })
      });

      const okMsg = res?.message || 'Đổi mật khẩu thành công!';
      setServerMessage({ type: 'success', text: okMsg });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setTouched({ current: false, next: false, confirm: false });
      setFieldErrors({ current: '', next: '', confirm: '' });
      onSuccess?.(okMsg);
      setTimeout(() => {
        dialogRef.current?.close();
      }, 900);
    } catch (err) {
      const msg = err.message || 'Không thể đổi mật khẩu. Vui lòng thử lại.';
      if (msg.toLowerCase().includes('mật khẩu cũ không chính xác')) {
        setFieldErrors((prev) => ({ ...prev, current: msg }));
        currentInputRef.current?.focus();
      } else if (msg.toLowerCase().includes('trùng')) {
        setFieldErrors((prev) => ({ ...prev, next: msg }));
        newInputRef.current?.focus();
      } else {
        setServerMessage({ type: 'error', text: msg });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const isSheet = variant === 'sheet';

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby={headingId}
      className={
        isSheet
          ? 'mobile-sheet'
          : 'w-full max-w-md rounded-3xl p-0 border border-slate-200 bg-white text-slate-900 shadow-2xl overflow-hidden m-auto'
      }
    >
      <div className={isSheet ? 'bg-white p-6 safe-bottom shadow-2xl max-h-[90dvh] overflow-y-auto' : 'p-6 max-h-[90dvh] overflow-y-auto'}>
        {isSheet && <div className="w-10 h-1 rounded-full bg-slate-300 mx-auto mb-4 sm:hidden" />}

        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-[#0071E3]/10 text-[#0071E3] flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 id={headingId} className="text-base font-extrabold text-[#1D1D1F] leading-tight">
                Đổi mật khẩu
              </h1>
              <p className="text-xs text-[#6E6E73] mt-0.5">
                Nhập mật khẩu cũ trước khi đặt mật khẩu mới
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Đóng cửa sổ đổi mật khẩu"
            className="w-10 h-10 rounded-full bg-[#F5F5F7] hover:bg-slate-200 flex items-center justify-center text-[#6E6E73] shrink-0 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form */}
        <form method="post" noValidate onSubmit={handleSubmit} className="pt-4 space-y-4">
          {/* 1. Current Password */}
          <div>
            <label htmlFor={currentId} className="block text-xs font-bold text-[#1D1D1F] mb-1.5">
              Mật khẩu cũ (hiện tại) <span aria-hidden="true" className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={currentInputRef}
                id={currentId}
                name="current_password"
                type={showCurrent ? 'text' : 'password'}
                autoComplete="current-password"
                enterKeyHint="next"
                required
                autoFocus
                value={currentPassword}
                onChange={(e) => handleChangeCurrent(e.target.value)}
                onBlur={() => handleBlur('current')}
                aria-invalid={fieldErrors.current ? 'true' : 'false'}
                aria-describedby={fieldErrors.current ? currentErrId : undefined}
                placeholder="Nhập mật khẩu hiện tại"
                className={`w-full min-h-12 pl-10 pr-12 rounded-2xl border text-base bg-[#F5F5F7] focus:bg-white focus:outline-none transition ${
                  fieldErrors.current
                    ? 'border-rose-500 bg-rose-50/40 focus:border-rose-600'
                    : 'border-slate-200 focus:border-[#0071E3]'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowCurrent((v) => !v)}
                aria-pressed={showCurrent}
                aria-label={showCurrent ? 'Ẩn mật khẩu cũ' : 'Hiện mật khẩu cũ'}
                className="w-11 h-11 absolute right-0.5 top-1/2 -translate-y-1/2 flex items-center justify-center text-slate-500 hover:text-slate-800 rounded-xl"
              >
                {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {fieldErrors.current && (
              <p id={currentErrId} className="mt-1.5 text-xs font-semibold text-rose-600 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{fieldErrors.current}</span>
              </p>
            )}
          </div>

          {/* 2. New Password */}
          <div>
            <label htmlFor={newId} className="block text-xs font-bold text-[#1D1D1F] mb-1">
              Mật khẩu mới <span aria-hidden="true" className="text-rose-500">*</span>
            </label>
            <p id={rulesId} className="text-[11px] text-[#6E6E73] mb-1.5">
              Ít nhất 3 ký tự và không được trùng với mật khẩu cũ.
            </p>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={newInputRef}
                id={newId}
                name="new_password"
                type={showNew ? 'text' : 'password'}
                autoComplete="new-password"
                enterKeyHint="next"
                required
                minLength={3}
                value={newPassword}
                onChange={(e) => handleChangeNew(e.target.value)}
                onBlur={() => handleBlur('next')}
                aria-invalid={fieldErrors.next ? 'true' : 'false'}
                aria-describedby={fieldErrors.next ? `${rulesId} ${newErrId}` : rulesId}
                placeholder="Nhập mật khẩu mới"
                className={`w-full min-h-12 pl-10 pr-12 rounded-2xl border text-base bg-[#F5F5F7] focus:bg-white focus:outline-none transition ${
                  fieldErrors.next
                    ? 'border-rose-500 bg-rose-50/40 focus:border-rose-600'
                    : 'border-slate-200 focus:border-[#0071E3]'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowNew((v) => !v)}
                aria-pressed={showNew}
                aria-label={showNew ? 'Ẩn mật khẩu mới' : 'Hiện mật khẩu mới'}
                className="w-11 h-11 absolute right-0.5 top-1/2 -translate-y-1/2 flex items-center justify-center text-slate-500 hover:text-slate-800 rounded-xl"
              >
                {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {fieldErrors.next && (
              <p id={newErrId} className="mt-1.5 text-xs font-semibold text-rose-600 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{fieldErrors.next}</span>
              </p>
            )}
          </div>

          {/* 3. Confirm New Password */}
          <div>
            <label htmlFor={confirmId} className="block text-xs font-bold text-[#1D1D1F] mb-1.5">
              Nhập lại mật khẩu mới <span aria-hidden="true" className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={confirmInputRef}
                id={confirmId}
                name="confirm_password"
                type={showConfirm ? 'text' : 'password'}
                autoComplete="new-password"
                enterKeyHint="done"
                required
                minLength={3}
                value={confirmPassword}
                onChange={(e) => handleChangeConfirm(e.target.value)}
                onBlur={() => handleBlur('confirm')}
                aria-invalid={fieldErrors.confirm ? 'true' : 'false'}
                aria-describedby={fieldErrors.confirm ? confirmErrId : undefined}
                placeholder="Nhập lại mật khẩu mới"
                className={`w-full min-h-12 pl-10 pr-12 rounded-2xl border text-base bg-[#F5F5F7] focus:bg-white focus:outline-none transition ${
                  fieldErrors.confirm
                    ? 'border-rose-500 bg-rose-50/40 focus:border-rose-600'
                    : 'border-slate-200 focus:border-[#0071E3]'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                aria-pressed={showConfirm}
                aria-label={showConfirm ? 'Ẩn mật khẩu xác nhận' : 'Hiện mật khẩu xác nhận'}
                className="w-11 h-11 absolute right-0.5 top-1/2 -translate-y-1/2 flex items-center justify-center text-slate-500 hover:text-slate-800 rounded-xl"
              >
                {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {fieldErrors.confirm && (
              <p id={confirmErrId} className="mt-1.5 text-xs font-semibold text-rose-600 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{fieldErrors.confirm}</span>
              </p>
            )}
          </div>

          {/* Live Status Banner */}
          {serverMessage && (
            <div
              role="status"
              aria-live="polite"
              className={`rounded-2xl p-3 text-xs font-bold flex items-center gap-2 border ${
                serverMessage.type === 'success'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}
            >
              {serverMessage.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span>{serverMessage.text}</span>
            </div>
          )}

          {/* Actions */}
          <div className="grid grid-cols-2 gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="min-h-12 rounded-2xl bg-[#EFEFF4] hover:bg-slate-200 text-[#1D1D1F] font-bold text-sm transition"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-12 rounded-2xl bg-[#0071E3] hover:bg-[#005BB5] disabled:opacity-60 text-white font-bold text-sm shadow-sm active:scale-[0.98] transition"
            >
              {submitting ? 'Đang lưu...' : 'Lưu mật khẩu mới'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
