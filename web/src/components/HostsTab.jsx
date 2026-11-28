import { useEffect, useState } from 'react';
import { HardDrive, KeyRound, Plus, Trash2, UserCog } from 'lucide-react';
import { apiFetch } from '../utils/api.js';
import { formatBytes, formatDualDate } from '../utils/format.js';

export default function HostsTab({ user }) {
  const [hosts, setHosts] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState({ type: '', text: '' });

  const [hostName, setHostName] = useState('');
  const [quotaValue, setQuotaValue] = useState(10);
  const [quotaUnit, setQuotaUnit] = useState('GB');
  const [password, setPassword] = useState('');
  const [ownerId, setOwnerId] = useState(String(user.id));

  const [editQuotaHost, setEditQuotaHost] = useState('');
  const [editQuotaValue, setEditQuotaValue] = useState(10);
  const [editQuotaUnit, setEditQuotaUnit] = useState('GB');

  const [editOwnerHost, setEditOwnerHost] = useState('');
  const [editOwnerId, setEditOwnerId] = useState('');

  const isAdmin = user.role === 'superadmin' || user.role === 'admin';

  async function load() {
    setLoading(true);
    try {
      const [hRes, uRes] = await Promise.all([
        apiFetch('/api/hosts'),
        isAdmin ? apiFetch('/api/auth/users').catch(() => ({ users: [] })) : Promise.resolve({ users: [] }),
      ]);
      setHosts(hRes.hosts || []);
      setUsers(uRes.users || []);
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(e) {
    e.preventDefault();
    setMsg({ type: '', text: '' });
    try {
      await apiFetch('/api/hosts', {
        method: 'POST',
        body: {
          host_name: hostName.trim(),
          quota_value: Number(quotaValue),
          quota_unit: quotaUnit,
          password,
          owner_id: Number(ownerId) || user.id,
        },
      });
      setMsg({ type: 'ok', text: `สร้าง Host "${hostName}" (${quotaValue} ${quotaUnit}) สำเร็จ` });
      setHostName('');
      setPassword('');
      load();
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  }

  async function handleDelete(name) {
    if (!window.confirm(`ยืนยันการลบ Host "${name}" และไฟล์ทั้งหมด? (ไม่สามารถกู้คืนได้)`)) return;
    try {
      await apiFetch(`/api/hosts/${encodeURIComponent(name)}`, { method: 'DELETE' });
      setMsg({ type: 'ok', text: `ลบ Host "${name}" เรียบร้อยแล้ว` });
      load();
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  }

  async function handleSaveQuota(e) {
    e.preventDefault();
    try {
      await apiFetch(`/api/hosts/${encodeURIComponent(editQuotaHost)}/quota`, {
        method: 'PATCH',
        body: { quota_value: Number(editQuotaValue), quota_unit: editQuotaUnit },
      });
      setMsg({ type: 'ok', text: `ปรับ Quota ของ "${editQuotaHost}" เป็น ${editQuotaValue} ${editQuotaUnit} แล้ว` });
      setEditQuotaHost('');
      load();
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  }

  async function handleSaveOwner(e) {
    e.preventDefault();
    try {
      await apiFetch(`/api/hosts/${encodeURIComponent(editOwnerHost)}/owner`, {
        method: 'PATCH',
        body: { owner_id: Number(editOwnerId) },
      });
      setMsg({ type: 'ok', text: `กำหนดผู้ดูแล Host "${editOwnerHost}" เรียบร้อยแล้ว` });
      setEditOwnerHost('');
      load();
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  }

  async function handleResetPassword(name) {
    const pw = window.prompt(`ระบุรหัสผ่าน SFTP ใหม่สำหรับ ${name} (อย่างน้อย 12 ตัวอักษร):`);
    if (!pw) return;
    try {
      await apiFetch(`/api/hosts/${encodeURIComponent(name)}/password`, {
        method: 'POST',
        body: { password: pw },
      });
      setMsg({ type: 'ok', text: `เปลี่ยนรหัสผ่าน SFTP ของ "${name}" สำเร็จ` });
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-800">จัดการ Host และพื้นที่จัดเก็บ (XFS Quota)</h2>
        <p className="text-sm text-slate-500">สร้าง/ลบ Host ผู้เช่า กำหนดโควตาพื้นที่ (MB / GB / TB) และจัดการรหัสผ่าน SFTP</p>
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

      {isAdmin && (
        <form onSubmit={handleCreate} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <h3 className="font-semibold text-slate-800 mb-3 flex items-center gap-2">
            <Plus className="w-4 h-4 text-blue-600" />
            เพิ่ม Host ใหม่
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            <input
              type="text"
              required
              pattern="^[a-z0-9]{3,20}$"
              placeholder="ชื่อ Host (a-z0-9, 3-20 ตัว)"
              value={hostName}
              onChange={(e) => setHostName(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <div className="flex">
              <input
                type="number"
                required
                min={1}
                step="any"
                placeholder="ขนาดพื้นที่"
                value={quotaValue}
                onChange={(e) => setQuotaValue(e.target.value)}
                className="w-full px-3 py-2 rounded-l-lg border border-r-0 border-slate-300 text-sm"
              />
              <select
                value={quotaUnit}
                onChange={(e) => setQuotaUnit(e.target.value)}
                className="px-2.5 py-2 rounded-r-lg border border-slate-300 bg-slate-50 text-sm font-medium text-slate-700"
              >
                <option value="MB">MB</option>
                <option value="GB">GB</option>
                <option value="TB">TB</option>
              </select>
            </div>
            <input
              type="password"
              required
              minLength={12}
              placeholder="รหัสผ่าน SFTP (>= 12 ตัว)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <select
              value={ownerId}
              onChange={(e) => setOwnerId(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            >
              <option value={user.id}>ผู้ดูแล: {user.username} (ตัวเอง)</option>
              {users
                .filter((u) => u.id !== user.id)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.username} ({u.role})
                  </option>
                ))}
            </select>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-gradient-to-r from-blue-700 to-sky-600 text-white text-sm font-semibold hover:from-blue-800 hover:to-sky-700 cursor-pointer"
            >
              สร้าง Host
            </button>
          </div>
        </form>
      )}

      {isAdmin && editQuotaHost && (
        <form onSubmit={handleSaveQuota} className="bg-blue-50 rounded-xl border border-blue-200 p-4 flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold text-blue-900">
            ปรับพื้นที่ของ <code className="font-mono">{editQuotaHost}</code>:
          </span>
          <div className="flex">
            <input
              type="number"
              required
              min={1}
              step="any"
              value={editQuotaValue}
              onChange={(e) => setEditQuotaValue(e.target.value)}
              className="w-28 px-3 py-1.5 rounded-l-lg border border-r-0 border-blue-300 bg-white text-sm"
            />
            <select
              value={editQuotaUnit}
              onChange={(e) => setEditQuotaUnit(e.target.value)}
              className="px-2.5 py-1.5 rounded-r-lg border border-blue-300 bg-white text-sm font-medium"
            >
              <option value="MB">MB</option>
              <option value="GB">GB</option>
              <option value="TB">TB</option>
            </select>
          </div>
          <button type="submit" className="px-3.5 py-1.5 rounded-lg bg-blue-700 text-white text-sm font-medium cursor-pointer">
            บันทึก
          </button>
          <button
            type="button"
            onClick={() => setEditQuotaHost('')}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm cursor-pointer"
          >
            ยกเลิก
          </button>
        </form>
      )}

      {isAdmin && editOwnerHost && (
        <form onSubmit={handleSaveOwner} className="bg-sky-50 rounded-xl border border-sky-200 p-4 flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold text-sky-900">
            กำหนดผู้ดูแลของ <code className="font-mono">{editOwnerHost}</code>:
          </span>
          <select
            value={editOwnerId}
            onChange={(e) => setEditOwnerId(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-sky-300 bg-white text-sm"
          >
            <option value={user.id}>{user.username} ({user.role})</option>
            {users
              .filter((u) => u.id !== user.id)
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.username} ({u.role})
                </option>
              ))}
          </select>
          <button type="submit" className="px-3.5 py-1.5 rounded-lg bg-sky-700 text-white text-sm font-medium cursor-pointer">
            บันทึก
          </button>
          <button
            type="button"
            onClick={() => setEditOwnerHost('')}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm cursor-pointer"
          >
            ยกเลิก
          </button>
        </form>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
            <tr>
              <th className="px-4 py-3 font-semibold">Host</th>
              <th className="px-4 py-3 font-semibold">ผู้ดูแล</th>
              <th className="px-4 py-3 font-semibold">การใช้พื้นที่ (XFS Quota)</th>
              <th className="px-4 py-3 font-semibold">วันที่สร้าง</th>
              <th className="px-4 py-3 font-semibold text-right">จัดการ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                  กำลังโหลดข้อมูล...
                </td>
              </tr>
            ) : hosts.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                  ยังไม่มี Host ในระบบ
                </td>
              </tr>
            ) : (
              hosts.map((h) => {
                const pct = h.hard_mb > 0 ? Math.min(100, (h.used_mb / h.hard_mb) * 100) : 0;
                const dt = formatDualDate(h.created_at);
                return (
                  <tr key={h.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono font-semibold text-blue-700">{h.host_name}</td>
                    <td className="px-4 py-3 text-slate-600">{h.owner_username}</td>
                    <td className="px-4 py-3 w-64">
                      <div className="flex justify-between text-xs text-slate-600 mb-1">
                        <span>{formatBytes(h.used_mb * 1024 * 1024)}</span>
                        <span>
                          {formatBytes(h.hard_mb * 1024 * 1024)} ({pct.toFixed(1)}%)
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full ${pct > 85 ? 'bg-red-500' : 'bg-blue-600'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <div>{dt.thai}</div>
                      <div className="text-slate-400">{dt.gregorian}</div>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <button
                        onClick={() => handleResetPassword(h.host_name)}
                        title="รีเซ็ตรหัสผ่าน SFTP"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs hover:bg-slate-100 cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        SFTP
                      </button>
                      {isAdmin && (
                        <>
                          <button
                            onClick={() => {
                              setEditOwnerHost(h.host_name);
                              setEditOwnerId(String(h.owner_id));
                            }}
                            title="กำหนด/เปลี่ยนผู้ดูแล Host"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs hover:bg-slate-100 cursor-pointer"
                          >
                            <UserCog className="w-3.5 h-3.5" />
                            ผู้ดูแล
                          </button>
                          <button
                            onClick={() => {
                              setEditQuotaHost(h.host_name);
                              setEditQuotaValue(Math.max(1, Math.round(h.hard_mb / 1024)));
                              setEditQuotaUnit('GB');
                            }}
                            title="ปรับขนาด Quota"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs hover:bg-slate-100 cursor-pointer"
                          >
                            <HardDrive className="w-3.5 h-3.5" />
                            Quota
                          </button>
                          <button
                            onClick={() => handleDelete(h.host_name)}
                            title="ลบ Host"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 text-red-700 border border-red-200 text-xs hover:bg-red-100 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            ลบ
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
