import React, { useState } from 'react';
import { apiFetch, setAuthToken } from '../services/api';
import BrandLogo from './BrandLogo';
import RfidRegisterModal from './RfidRegisterModal';
import { User, Lock, X, CheckCircle2, Eye, EyeOff } from 'lucide-react';

export default function AuthModal({ isOpen, onClose, onLoginSuccess }) {
  const [tab, setTab] = useState('login');
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPass, setShowLoginPass] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  if (!isOpen) return null;

  if (tab === 'register') {
    return (
      <RfidRegisterModal
        isOpen={true}
        onClose={() => setTab('login')}
        onCreated={(user, _msg, token) => {
          if (token) setAuthToken(token);
          setTab('login');
          onLoginSuccess(user);
          onClose();
        }}
        endpoint="/auth/register"
        title="Điền thông tin tài khoản"
        subtitle="Bước 1/2: Chạm thẻ RFID mới vào đầu đọc để đăng ký tài khoản"
      />
    );
  }

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: loginUsername, password: loginPassword })
      });
      if (res.token) setAuthToken(res.token);
      setSuccessMsg('Đăng nhập thành công!');
      setTimeout(() => {
        onLoginSuccess(res.user);
        onClose();
      }, 350);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-fade-in">
      <div className="bg-white rounded-[28px] max-w-md w-full shadow-2xl border border-black/[0.08] overflow-hidden relative">
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng"
          className="absolute top-4 right-4 p-2 text-[#6E6E73] hover:text-[#1D1D1F] rounded-full hover:bg-black/[0.05] transition"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="p-6 pb-4 border-b border-black/[0.06] text-center">
          <BrandLogo className="w-12 h-12 mx-auto mb-2" />
          <h2 className="text-lg font-bold text-[#1D1D1F]">Tap Take Go</h2>
        </div>

        <div className="grid grid-cols-2 bg-[#EFEFF4] p-1 mx-6 mt-4 rounded-2xl">
          <button
            type="button"
            onClick={() => { setTab('login'); setErrorMsg(''); }}
            className={`py-2 text-xs font-semibold rounded-xl transition-all ${
              tab === 'login' ? 'bg-white text-[#1D1D1F] shadow-sm' : 'text-[#6E6E73] hover:text-[#1D1D1F]'
            }`}
          >
            Đăng nhập
          </button>
          <button
            type="button"
            onClick={() => { setTab('register'); setErrorMsg(''); }}
            className={`py-2 text-xs font-semibold rounded-xl transition-all ${
              tab === 'register' ? 'bg-white text-[#1D1D1F] shadow-sm' : 'text-[#6E6E73] hover:text-[#1D1D1F]'
            }`}
          >
            Đăng ký
          </button>
        </div>

        <div className="p-6 pt-4">
          {errorMsg && (
            <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium rounded-xl mb-4">
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div role="status" className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-medium rounded-xl mb-4 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" /> {successMsg}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-3.5">
            <div>
              <label htmlFor="modal-login-user" className="text-xs font-semibold text-slate-700 block mb-1">
                Số điện thoại hoặc tên đăng nhập
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="modal-login-user"
                  type="text"
                  required
                  autoComplete="username"
                  spellCheck={false}
                  autoCapitalize="none"
                  value={loginUsername}
                  onChange={(e) => setLoginUsername(e.target.value)}
                  placeholder="Nhập SĐT hoặc tài khoản"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50/60 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>
            </div>

            <div>
              <label htmlFor="modal-login-pass" className="text-xs font-semibold text-slate-700 block mb-1">
                Mật khẩu
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="modal-login-pass"
                  type={showLoginPass ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-10 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50/60 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={() => setShowLoginPass((v) => !v)}
                  aria-label={showLoginPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600"
                >
                  {showLoginPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 bg-[#0071E3] hover:bg-[#005BB5] text-white rounded-xl text-sm font-semibold shadow-sm transition active:scale-[0.99]"
            >
              {loading ? 'Đang xác thực...' : 'Đăng nhập'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
