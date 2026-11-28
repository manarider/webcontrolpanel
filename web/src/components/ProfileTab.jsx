import { useState } from 'react';
import { KeyRound, User } from 'lucide-react';
import { apiFetch } from '../utils/api.js';

export default function ProfileTab({ user }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [msg, setMsg] = useState({ type: '', text: '' });
  const [loading, setLoading] = useState(false);

  async function handleChangePassword(e) {
    e.preventDefault();
    setMsg({ type: '', text: '' });
    if (newPassword !== confirmPassword) {
      setMsg({ type: 'error', text: 'รหัสผ่านใหม่และการยืนยันรหัสผ่านไม่ตรงกัน' });
      return;
    }
    setLoading(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: { current_password: currentPassword, new_password: newPassword },
      });
      setMsg({ type: 'ok', text: 'เปลี่ยนรหัสผ่านสำเร็จเรียบร้อยแล้ว' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-xl space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-800">บัญชีผู้ใช้ของฉัน</h2>
        <p className="text-sm text-slate-500">ตรวจสอบข้อมูลบัญชีและเปลี่ยนรหัสผ่านเข้าสู่ระบบ</p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex items-center gap-4">
        <div className="p-3 rounded-full bg-blue-50 text-blue-700">
          <User className="w-6 h-6" />
        </div>
        <div className="text-sm space-y-0.5">
          <div className="font-bold text-base text-slate-800">{user.username}</div>
          <div className="text-slate-500">{user.email}</div>
          <div>
            <span className="inline-block px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 uppercase">
              {user.role}
            </span>
          </div>
        </div>
      </div>

      {msg.text && (
        <div
          className={`p-3.5 rounded-lg text-sm border ${
            msg.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {msg.text}
        </div>
      )}

      <form onSubmit={handleChangePassword} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
        <h3 className="font-semibold text-slate-800 flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-blue-600" />
          เปลี่ยนรหัสผ่าน
        </h3>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">รหัสผ่านปัจจุบัน</label>
          <input
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">รหัสผ่านใหม่ (อย่างน้อย 12 ตัวอักษร)</label>
          <input
            type="password"
            required
            minLength={12}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">ยืนยันรหัสผ่านใหม่</label>
          <input
            type="password"
            required
            minLength={12}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="px-4 py-2 rounded-lg bg-gradient-to-r from-blue-700 to-sky-600 text-white text-sm font-semibold hover:from-blue-800 hover:to-sky-700 disabled:opacity-60 cursor-pointer"
        >
          {loading ? 'กำลังบันทึก...' : 'บันทึกรหัสผ่านใหม่'}
        </button>
      </form>
    </div>
  );
}
