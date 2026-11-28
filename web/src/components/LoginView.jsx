import { useState } from 'react';
import { Server, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../utils/api.js';

export default function LoginView({ needsSetup, onSuccess }) {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = needsSetup ? '/api/auth/setup' : '/api/auth/login';
      const body = needsSetup ? { username, email, password } : { username, password };
      const data = await apiFetch(endpoint, { method: 'POST', body });
      onSuccess(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col justify-between bg-gradient-to-br from-blue-900 via-blue-800 to-sky-700 p-4">
      <div className="flex-1 flex items-center justify-center">
        <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-8 border border-blue-100">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-3 rounded-xl bg-gradient-to-br from-blue-600 to-sky-500 text-white shadow">
              {needsSetup ? <ShieldCheck className="w-6 h-6" /> : <Server className="w-6 h-6" />}
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-800">NSM Webhost Control Panel</h1>
              <p className="text-sm text-slate-500">
                {needsSetup ? 'ตั้งค่าผู้ดูแลระบบสูงสุดครั้งแรก (Superadmin)' : 'เข้าสู่ระบบจัดการเว็บโฮสติ้ง'}
              </p>
            </div>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">ชื่อผู้ใช้ (Username)</label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="เช่น admin"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {needsSetup && (
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">อีเมล (Email)</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@nsm.go.th"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">รหัสผ่าน (Password)</label>
              <input
                type="password"
                required
                minLength={needsSetup ? 12 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={needsSetup ? 'อย่างน้อย 12 ตัวอักษร' : '••••••••••••'}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-lg bg-gradient-to-r from-blue-700 to-sky-600 text-white font-semibold hover:from-blue-800 hover:to-sky-700 transition disabled:opacity-60 cursor-pointer"
            >
              {loading ? 'กำลังดำเนินการ...' : needsSetup ? 'สร้างบัญชี Superadmin' : 'เข้าสู่ระบบ'}
            </button>
          </form>
        </div>
      </div>

      <footer className="text-center text-xs text-blue-100 py-3">
        งานจัดทำและพัฒนาระบบข้อมูลสารสนเทศ กลุ่มงานสถิติข้อมูลและสารสนเทศ เทศบาลนครนครสวรรค์ by manarider
      </footer>
    </div>
  );
}
