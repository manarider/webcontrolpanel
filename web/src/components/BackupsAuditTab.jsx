import { useEffect, useState } from 'react';
import { ArchiveRestore, Play, ShieldAlert, Trash2, UserPlus } from 'lucide-react';
import { apiFetch } from '../utils/api.js';
import { formatDualDate } from '../utils/format.js';

export default function BackupsAuditTab({ user }) {
  const [snapshots, setSnapshots] = useState([]);
  const [logs, setLogs] = useState([]);
  const [users, setUsers] = useState([]);
  const [msg, setMsg] = useState({ type: '', text: '' });
  const [running, setRunning] = useState(false);

  const [newUser, setNewUser] = useState({ username: '', email: '', password: '', role: 'tenant' });
  const isSuperadmin = user?.role === 'superadmin';

  async function load() {
    try {
      const requests = [
        apiFetch('/api/system/backups/snapshots').catch(() => ({ snapshots: [] })),
        apiFetch('/api/auth/users'),
        isSuperadmin ? apiFetch('/api/system/audit-logs') : Promise.resolve({ logs: [] }),
      ];
      const [sRes, uRes, lRes] = await Promise.all(requests);
      setSnapshots(sRes.snapshots || []);
      setUsers(uRes.users || []);
      setLogs(lRes.logs || []);
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  }

  useEffect(() => {
    load();
  }, [isSuperadmin]);

  async function handleRunBackup() {
    setRunning(true);
    setMsg({ type: '', text: '' });
    try {
      await apiFetch('/api/system/backups/run', { method: 'POST' });
      setMsg({ type: 'ok', text: 'สำรองข้อมูล Restic เสร็จสมบูรณ์' });
      load();
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setRunning(false);
    }
  }

  async function handleRestore(snapshotId) {
    const includePath = window.prompt('ระบุ Path ที่ต้องการกู้คืน (เช่น /srv/host/demo01):', '/srv/host/');
    if (!includePath) return;
    try {
      await apiFetch('/api/system/backups/restore', {
        method: 'POST',
        body: { snapshot_id: snapshotId, include_path: includePath, target_dir: '/srv/backups/restore' },
      });
      setMsg({ type: 'ok', text: `กู้คืนไฟล์จาก Snapshot ${snapshotId} ไปยัง /srv/backups/restore สำเร็จ` });
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  }

  async function handleCreateUser(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/auth/users', { method: 'POST', body: newUser });
      setMsg({ type: 'ok', text: `สร้างผู้ใช้ "${newUser.username}" สำเร็จ` });
      setNewUser({ username: '', email: '', password: '', role: 'tenant' });
      load();
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  }

  async function handleDeleteUser(u) {
    if (!window.confirm(`ยืนยันการลบผู้ใช้ "${u.username}" (${u.role})?`)) return;
    try {
      await apiFetch(`/api/auth/users/${u.id}`, { method: 'DELETE' });
      setMsg({ type: 'ok', text: `ลบผู้ใช้ "${u.username}" สำเร็จ` });
      load();
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  }

  return (
    <div className="space-y-8">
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

      {/* Restic Backups */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold text-slate-800">ระบบสำรองข้อมูลอัตโนมัติ (Restic Snapshots)</h2>
            <p className="text-sm text-slate-500">สำรองอัตโนมัติทุกวันเวลา 02:00 น. หรือสั่งสำรองข้อมูลทันที</p>
          </div>
          <button
            onClick={handleRunBackup}
            disabled={running}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-blue-700 to-sky-600 text-white text-sm font-semibold hover:from-blue-800 hover:to-sky-700 disabled:opacity-60 cursor-pointer"
          >
            <Play className="w-4 h-4" />
            {running ? 'กำลังสำรองข้อมูล...' : 'สำรองข้อมูลทันที'}
          </button>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 font-semibold">Snapshot ID</th>
                <th className="px-4 py-3 font-semibold">เวลาที่สำรอง (พ.ศ. / ค.ศ.)</th>
                <th className="px-4 py-3 font-semibold">Tags</th>
                <th className="px-4 py-3 font-semibold text-right">กู้คืน</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshots.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-5 text-center text-slate-400">
                    ไม่พบ Snapshot (หรือ Go Agent ยังไม่ทำงาน)
                  </td>
                </tr>
              ) : (
                snapshots.map((s) => {
                  const dt = formatDualDate(s.time);
                  return (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-blue-700">{s.short_id || s.id?.slice(0, 8)}</td>
                      <td className="px-4 py-3 text-xs">
                        <div>{dt.thai} {dt.time}</div>
                        <div className="text-slate-400">{dt.gregorian}</div>
                      </td>
                      <td className="px-4 py-3 text-xs">{(s.tags || []).join(', ') || '-'}</td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => handleRestore(s.short_id || s.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 text-xs hover:bg-slate-100 cursor-pointer"
                        >
                          <ArchiveRestore className="w-3.5 h-3.5" />
                          Restore
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Users */}
      <section className="space-y-3">
        <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
          <UserPlus className="w-5 h-5 text-blue-600" />
          บัญชีผู้ใช้งานระบบ ({isSuperadmin ? 'Superadmin / Admin / Tenant' : 'จัดการสมาชิก Tenant'})
        </h3>
        <form onSubmit={handleCreateUser} className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm grid grid-cols-1 md:grid-cols-5 gap-3">
          <input
            type="text"
            required
            placeholder="Username"
            value={newUser.username}
            onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
          <input
            type="email"
            required
            placeholder="Email"
            value={newUser.email}
            onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
          <input
            type="password"
            required
            minLength={12}
            placeholder="Password (>= 12)"
            value={newUser.password}
            onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
          <select
            value={newUser.role}
            onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
            disabled={!isSuperadmin}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
          >
            <option value="tenant">Tenant (ผู้เช่า)</option>
            {isSuperadmin && <option value="admin">Admin (ผู้ดูแลระบบ)</option>}
            {isSuperadmin && <option value="superadmin">Superadmin</option>}
          </select>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 cursor-pointer"
          >
            เพิ่มผู้ใช้
          </button>
        </form>

        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Username</th>
                <th className="px-4 py-2.5 font-semibold">Email</th>
                <th className="px-4 py-2.5 font-semibold">สิทธิ์ (Role)</th>
                <th className="px-4 py-2.5 font-semibold text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => {
                const canDelete =
                  u.id !== user.id && (isSuperadmin || u.role === 'tenant');
                return (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-medium">{u.username}</td>
                    <td className="px-4 py-2.5 text-slate-600">{u.email}</td>
                    <td className="px-4 py-2.5">
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 uppercase">
                        {u.role}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {canDelete && (
                        <button
                          onClick={() => handleDeleteUser(u)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-50 text-red-700 border border-red-200 text-xs hover:bg-red-100 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          ลบ
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Audit Logs - Superadmin ONLY */}
      {isSuperadmin && (
        <section className="space-y-3">
          <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-blue-600" />
            บันทึกการตรวจสอบความปลอดภัย (Audit Logs — เฉพาะ Superadmin)
          </h3>
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2.5">เมื่อไหร่ (พ.ศ. / ค.ศ.)</th>
                  <th className="px-3 py-2.5">ใคร</th>
                  <th className="px-3 py-2.5">ทำอะไร</th>
                  <th className="px-3 py-2.5">ที่ไหน (IP / Target)</th>
                  <th className="px-3 py-2.5">อย่างไร (สถานะ / รายละเอียด)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((l) => {
                  const dt = formatDualDate(l.created_at);
                  const detailsStr = l.details && Object.keys(l.details).length > 0 ? JSON.stringify(l.details) : '-';
                  return (
                    <tr key={l.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 whitespace-nowrap">{dt.full}</td>
                      <td className="px-3 py-2 font-medium">{l.actor_username}</td>
                      <td className="px-3 py-2 font-mono text-blue-700">{l.action}</td>
                      <td className="px-3 py-2 font-mono">
                        <div>{l.target}</div>
                        <div className="text-slate-400">{l.ip_address}</div>
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`px-2 py-0.5 rounded-full font-semibold mr-2 ${
                            l.status === 'success' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {l.status}
                        </span>
                        <span className="font-mono text-slate-500">{detailsStr}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
