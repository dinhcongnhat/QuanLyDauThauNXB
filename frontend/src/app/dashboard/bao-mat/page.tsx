'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock3,
  Copy,
  KeyRound,
  LockKeyhole,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '@/lib/api';
import { useAuthStore } from '@/lib/store';

export default function AccountSecurityPage() {
  const { user, setUser } = useAuthStore();
  const [mfaStatus, setMfaStatus] = useState<{
    mfaEnabled: boolean;
    recoveryCodesRemaining: number;
    idleTimeoutSeconds: number;
  } | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);

  // Password form
  const [pwForm, setPwForm] = useState({ old: '', next: '', confirm: '' });
  const [pwSaving, setPwSaving] = useState(false);

  // MFA setup flow
  const [setupData, setSetupData] = useState<{
    secret: string;
    otpauthUri: string;
    issuer: string;
    account: string;
  } | null>(null);
  const [totpInput, setTotpInput] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  // MFA disable flow
  const [showDisable, setShowDisable] = useState(false);
  const [disablePw, setDisablePw] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [disableByRecovery, setDisableByRecovery] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const st = await api.getMfaStatus();
      setMfaStatus(st);
    } catch (err: any) {
      toast.error(err.message || 'Không thể tải trạng thái bảo mật');
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const refreshProfile = async () => {
    try {
      const profile = await api.getProfile();
      setUser(profile);
    } catch {
      // ignore
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pwForm.old || !pwForm.next) {
      toast.error('Vui lòng điền đầy đủ mật khẩu hiện tại và mật khẩu mới');
      return;
    }
    if (pwForm.next !== pwForm.confirm) {
      toast.error('Xác nhận mật khẩu mới không khớp');
      return;
    }
    const minLen = mfaStatus?.mfaEnabled ? 12 : 14;
    if (pwForm.next.length < minLen) {
      toast.error(`Mật khẩu phải có tối thiểu ${minLen} ký tự (gồm chữ hoa, chữ thường, số và ký tự đặc biệt)`);
      return;
    }
    setPwSaving(true);
    try {
      await api.changePassword(pwForm.old, pwForm.next);
      toast.success('Đổi mật khẩu thành công');
      setPwForm({ old: '', next: '', confirm: '' });
      await refreshProfile();
    } catch (err: any) {
      toast.error(err.message || 'Không thể đổi mật khẩu');
    } finally {
      setPwSaving(false);
    }
  };

  const handleStartSetup = async () => {
    setMfaBusy(true);
    try {
      const res = await api.setupMfa();
      setSetupData(res);
      setTotpInput('');
      setRecoveryCodes(null);
    } catch (err: any) {
      toast.error(err.message || 'Không thể khởi tạo MFA');
    } finally {
      setMfaBusy(false);
    }
  };

  const handleEnableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!totpInput.trim()) {
      toast.error('Vui lòng nhập mã OTP 6 chữ số');
      return;
    }
    setMfaBusy(true);
    try {
      const res = await api.enableMfa(totpInput.trim());
      toast.success(res.message || 'Đã bật xác thực 2 lớp (MFA)');
      setSetupData(null);
      setTotpInput('');
      setRecoveryCodes(res.recoveryCodes || []);
      await Promise.all([loadStatus(), refreshProfile()]);
    } catch (err: any) {
      toast.error(err.message || 'Mã OTP không chính xác');
    } finally {
      setMfaBusy(false);
    }
  };

  const handleDisableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disablePw || !disableCode.trim()) {
      toast.error('Vui lòng nhập mật khẩu hiện tại và mã xác thực');
      return;
    }
    setMfaBusy(true);
    try {
      const res = await api.disableMfa(
        disablePw,
        disableByRecovery
          ? { recoveryCode: disableCode.trim() }
          : { totpCode: disableCode.trim() },
      );
      toast.success(res.message || 'Đã tắt MFA');
      setShowDisable(false);
      setDisablePw('');
      setDisableCode('');
      setRecoveryCodes(null);
      await Promise.all([loadStatus(), refreshProfile()]);
    } catch (err: any) {
      toast.error(err.message || 'Không thể tắt MFA');
    } finally {
      setMfaBusy(false);
    }
  };

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`Đã sao chép ${label}`);
    } catch {
      toast.error('Trình duyệt không hỗ trợ sao chép tự động');
    }
  };

  const idleMinutes = Math.round(
    (mfaStatus?.idleTimeoutSeconds || user?.idleTimeoutSeconds || (user?.role === 'ADMIN' ? 300 : 900)) / 60,
  );
  const minPasswordLen = mfaStatus?.mfaEnabled ? 12 : 14;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-heading font-bold text-[#1F2328]">Bảo mật tài khoản</h1>
        <p className="mt-1 text-sm text-[#667085]">
          Quản lý mật khẩu mạnh, xác thực 2 lớp (MFA TOTP) và chính sách phiên làm việc theo TCVN 14423:2026 cấp độ 2.
        </p>
      </div>

      {/* Policy overview strip */}
      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-[#E4E7EC] bg-white p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#1F2328]">
            <ShieldCheck className="h-4 w-4 text-primary-700" />
            Trạng thái MFA
          </div>
          <p className="mt-2 text-sm text-[#475467]">
            {loadingStatus ? (
              'Đang kiểm tra...'
            ) : mfaStatus?.mfaEnabled ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 px-2.5 py-0.5 font-medium text-green-700">
                <CheckCircle2 className="h-3.5 w-3.5" /> Đã bật ({mfaStatus.recoveryCodesRemaining} mã khôi phục còn lại)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-0.5 font-medium text-amber-800">
                <ShieldAlert className="h-3.5 w-3.5" /> Chưa bật (khuyến nghị bật cho quản trị)
              </span>
            )}
          </p>
        </div>

        <div className="rounded-xl border border-[#E4E7EC] bg-white p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#1F2328]">
            <Clock3 className="h-4 w-4 text-primary-700" />
            Tự ngắt phiên nhàn rỗi
          </div>
          <p className="mt-2 text-sm text-[#475467]">
            Tự động đăng xuất sau <strong>{idleMinutes} phút</strong> không phát sinh thao tác ({user?.role === 'ADMIN' ? 'Tài khoản quản trị' : 'Tài khoản nghiệp vụ'}).
          </p>
        </div>

        <div className="rounded-xl border border-[#E4E7EC] bg-white p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#1F2328]">
            <LockKeyhole className="h-4 w-4 text-primary-700" />
            Chuẩn mật khẩu
          </div>
          <p className="mt-2 text-sm text-[#475467]">
            Tối thiểu <strong>{minPasswordLen} ký tự</strong> (chữ hoa, chữ thường, số, ký tự đặc biệt), không trùng 5 mật khẩu gần nhất.
          </p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* MFA Section */}
        <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#1F2328]">Xác thực 2 lớp (MFA - TOTP RFC 6238)</h2>
              <p className="mt-1 text-sm text-[#667085]">
                Sử dụng Google Authenticator, Microsoft Authenticator hoặc ứng dụng TOTP chuẩn để sinh mã 6 chữ số mỗi 30 giây.
              </p>
            </div>
          </div>

          {recoveryCodes && recoveryCodes.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-amber-900">
                  Lưu ngay 8 mã khôi phục dùng một lần (chỉ hiển thị duy nhất lần này):
                </p>
                <button
                  type="button"
                  onClick={() => copyText(recoveryCodes.join('\n'), 'danh sách mã khôi phục')}
                  className="inline-flex items-center gap-1 rounded-md bg-white px-2.5 py-1 text-xs font-medium text-amber-900 border border-amber-300 hover:bg-amber-100"
                >
                  <Copy className="h-3.5 w-3.5" /> Sao chép
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 font-mono text-sm">
                {recoveryCodes.map((code) => (
                  <div key={code} className="rounded bg-white px-3 py-1.5 text-center border border-amber-200 text-[#1F2328]">
                    {code}
                  </div>
                ))}
              </div>
            </div>
          )}

          {!mfaStatus?.mfaEnabled && !setupData && (
            <div className="pt-2">
              <button
                type="button"
                onClick={handleStartSetup}
                disabled={mfaBusy || loadingStatus}
                className="btn-primary inline-flex items-center gap-2"
              >
                <KeyRound className="h-4 w-4" />
                {mfaBusy ? 'Đang khởi tạo...' : 'Thiết lập xác thực 2 lớp (MFA)'}
              </button>
            </div>
          )}

          {setupData && (
            <form onSubmit={handleEnableMfa} className="space-y-4 rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-4">
              <div>
                <p className="text-sm font-semibold text-[#1F2328]">Bước 1: Thêm khóa bí mật vào ứng dụng Authenticator</p>
                <p className="mt-1 text-xs text-[#667085]">
                  Mở ứng dụng Authenticator → Chọn <em>Nhập khóa thiết lập (Enter a setup key)</em> → Nhập khóa dưới đây (loại theo thời gian - Time based):
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <code className="flex-1 rounded-md border border-[#D0D5DD] bg-white px-3 py-2 font-mono text-sm break-all text-[#1F2328]">
                    {setupData.secret}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText(setupData.secret, 'khóa bí mật MFA')}
                    className="btn-secondary shrink-0 inline-flex items-center gap-1.5"
                  >
                    <Copy className="h-4 w-4" /> Sao chép
                  </button>
                </div>
                <p className="mt-2 text-xs text-[#667085] break-all">
                  URI chuẩn: <span className="font-mono">{setupData.otpauthUri}</span>
                </p>
              </div>

              <div>
                <label htmlFor="setup-otp" className="block text-sm font-semibold text-[#1F2328] mb-1">
                  Bước 2: Nhập mã OTP 6 chữ số để kích hoạt
                </label>
                <input
                  id="setup-otp"
                  type="text"
                  inputMode="numeric"
                  maxLength={8}
                  value={totpInput}
                  onChange={(e) => setTotpInput(e.target.value)}
                  placeholder="123456"
                  className="h-10 w-full rounded-md border border-[#D0D5DD] bg-white px-3 font-mono text-sm tracking-widest outline-none focus:border-primary-700 focus:ring-4 focus:ring-primary-100"
                  required
                />
              </div>

              <div className="flex gap-2">
                <button type="submit" disabled={mfaBusy} className="btn-primary">
                  {mfaBusy ? 'Đang kích hoạt...' : 'Xác nhận và bật MFA'}
                </button>
                <button
                  type="button"
                  onClick={() => setSetupData(null)}
                  className="btn-neutral"
                >
                  Hủy
                </button>
              </div>
            </form>
          )}

          {mfaStatus?.mfaEnabled && !showDisable && (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setShowDisable(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-100"
              >
                <ShieldOff className="h-4 w-4" />
                Tắt xác thực 2 lớp (MFA)
              </button>
            </div>
          )}

          {mfaStatus?.mfaEnabled && showDisable && (
            <form onSubmit={handleDisableMfa} className="space-y-3 rounded-lg border border-red-200 bg-red-50/40 p-4">
              <p className="text-sm font-semibold text-red-800">Xác nhận tắt MFA</p>
              <div>
                <label className="block text-xs font-medium text-[#344054] mb-1">Mật khẩu hiện tại</label>
                <input
                  type="password"
                  value={disablePw}
                  onChange={(e) => setDisablePw(e.target.value)}
                  className="h-10 w-full rounded-md border border-[#D0D5DD] bg-white px-3 text-sm outline-none focus:border-primary-700"
                  required
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-[#344054]">
                    {disableByRecovery ? 'Mã khôi phục MFA' : 'Mã OTP 6 chữ số hiện tại'}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setDisableByRecovery((v) => !v);
                      setDisableCode('');
                    }}
                    className="text-xs font-medium text-primary-700 hover:underline"
                  >
                    {disableByRecovery ? 'Dùng mã OTP' : 'Dùng mã khôi phục'}
                  </button>
                </div>
                <input
                  type="text"
                  value={disableCode}
                  onChange={(e) => setDisableCode(e.target.value)}
                  placeholder={disableByRecovery ? 'ABCD-EFGH' : '123456'}
                  className="h-10 w-full rounded-md border border-[#D0D5DD] bg-white px-3 font-mono text-sm outline-none focus:border-primary-700"
                  required
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={mfaBusy}
                  className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {mfaBusy ? 'Đang xử lý...' : 'Xác nhận tắt MFA'}
                </button>
                <button type="button" onClick={() => setShowDisable(false)} className="btn-neutral">
                  Hủy
                </button>
              </div>
            </form>
          )}
        </section>

        {/* Change Password Section */}
        <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[#1F2328]">Đổi mật khẩu</h2>
            <p className="mt-1 text-sm text-[#667085]">
              Mật khẩu phải dài tối thiểu {minPasswordLen} ký tự, chứa chữ hoa, chữ thường, chữ số và ký tự đặc biệt; không chứa tên tài khoản email và không trùng 5 mật khẩu gần nhất.
            </p>
          </div>
          <form onSubmit={handleChangePassword} className="space-y-4">
            <div>
              <label htmlFor="sec-old-pw" className="block text-sm font-medium text-[#344054] mb-1">
                Mật khẩu hiện tại
              </label>
              <input
                id="sec-old-pw"
                type="password"
                autoComplete="current-password"
                value={pwForm.old}
                onChange={(e) => setPwForm({ ...pwForm, old: e.target.value })}
                className="h-10 w-full rounded-md border border-[#D0D5DD] bg-white px-3 text-sm outline-none focus:border-primary-700 focus:ring-4 focus:ring-primary-100"
                required
              />
            </div>
            <div>
              <label htmlFor="sec-new-pw" className="block text-sm font-medium text-[#344054] mb-1">
                Mật khẩu mới
              </label>
              <input
                id="sec-new-pw"
                type="password"
                autoComplete="new-password"
                value={pwForm.next}
                onChange={(e) => setPwForm({ ...pwForm, next: e.target.value })}
                placeholder={`Tối thiểu ${minPasswordLen} ký tự (Hoa, thường, số, ký tự đặc biệt)`}
                className="h-10 w-full rounded-md border border-[#D0D5DD] bg-white px-3 text-sm outline-none focus:border-primary-700 focus:ring-4 focus:ring-primary-100"
                required
              />
            </div>
            <div>
              <label htmlFor="sec-confirm-pw" className="block text-sm font-medium text-[#344054] mb-1">
                Xác nhận mật khẩu mới
              </label>
              <input
                id="sec-confirm-pw"
                type="password"
                autoComplete="new-password"
                value={pwForm.confirm}
                onChange={(e) => setPwForm({ ...pwForm, confirm: e.target.value })}
                className="h-10 w-full rounded-md border border-[#D0D5DD] bg-white px-3 text-sm outline-none focus:border-primary-700 focus:ring-4 focus:ring-primary-100"
                required
              />
            </div>
            <button type="submit" disabled={pwSaving} className="btn-primary">
              {pwSaving ? 'Đang cập nhật...' : 'Cập nhật mật khẩu'}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
