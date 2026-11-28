import { useEffect, useState } from 'react';
import { Activity, Cpu, Database, HardDrive, RefreshCw } from 'lucide-react';
import { apiFetch } from '../utils/api.js';
import { formatBytes } from '../utils/format.js';

export default function DashboardTab({ user }) {
  const [telemetry, setTelemetry] = useState(null);
  const [tenantData, setTenantData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const isAdmin = user?.role === 'superadmin' || user?.role === 'admin';

  async function load() {
    setLoading(true);
    setError('');
    try {
      if (isAdmin) {
        const data = await apiFetch('/api/system/telemetry');
        setTelemetry(data);
      } else {
        const data = await apiFetch('/api/system/tenant-summary');
        setTenantData(data);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [isAdmin]);

  if (!isAdmin) {
    const hosts = tenantData?.hosts || [];
    const databases = tenantData?.databases || [];

    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold text-slate-800">แดชบอร์ดพื้นที่ใช้งานของคุณ</h2>
            <p className="text-sm text-slate-500">แสดงพื้นที่ Host และพื้นที่ฐานข้อมูลเฉพาะบัญชีของคุณ</p>
          </div>
          <button
            onClick={load}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-white border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            รีเฟรช
          </button>
        </div>

        {error && (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm">
            ไม่สามารถดึงข้อมูลได้: {error}
          </div>
        )}

        <div className="space-y-3">
          <h3 className="font-semibold text-slate-800 flex items-center gap-2">
            <HardDrive className="w-5 h-5 text-blue-600" />
            พื้นที่ Host ของคุณ
          </h3>
          {hosts.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-5 text-sm text-slate-400">
              ยังไม่มี Host ในบัญชีของคุณ
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {hosts.map((h) => {
                const pct = h.total_mb > 0 ? Math.min(100, (h.used_mb / h.total_mb) * 100) : 0;
                return (
                  <div key={h.id} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-lg text-blue-700">{h.host_name}</span>
                      <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700">
                        ใช้ไป {pct.toFixed(1)}%
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${pct > 85 ? 'bg-red-500' : 'bg-gradient-to-r from-blue-600 to-sky-500'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs pt-1">
                      <div className="p-2.5 rounded-lg bg-slate-50">
                        <div className="text-slate-500">พื้นที่ทั้งหมด</div>
                        <div className="font-bold text-slate-800">{formatBytes(h.total_mb * 1024 * 1024)}</div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-blue-50/60">
                        <div className="text-slate-500">พื้นที่ที่ใช้</div>
                        <div className="font-bold text-blue-700">{formatBytes(h.used_mb * 1024 * 1024)}</div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-emerald-50/60">
                        <div className="text-slate-500">พื้นที่คงเหลือ</div>
                        <div className="font-bold text-emerald-700">{formatBytes(h.free_mb * 1024 * 1024)}</div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="space-y-3">
          <h3 className="font-semibold text-slate-800 flex items-center gap-2">
            <Database className="w-5 h-5 text-blue-600" />
            พื้นที่ฐานข้อมูลที่ใช้ไป (PostgreSQL / MongoDB)
          </h3>
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-semibold">ชื่อฐานข้อมูล</th>
                  <th className="px-4 py-3 font-semibold">ประเภท</th>
                  <th className="px-4 py-3 font-semibold">Host</th>
                  <th className="px-4 py-3 font-semibold text-right">พื้นที่ที่ใช้ไป</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {databases.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-5 text-center text-slate-400">
                      ยังไม่มีฐานข้อมูล
                    </td>
                  </tr>
                ) : (
                  databases.map((db) => (
                    <tr key={db.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono font-semibold text-blue-700">{db.db_name}</td>
                      <td className="px-4 py-3 uppercase text-xs font-semibold text-slate-600">{db.db_type}</td>
                      <td className="px-4 py-3 font-mono text-slate-600">{db.host_name}</td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-800">
                        {formatBytes(db.size_bytes)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  const memPct =
    telemetry?.memory_total_mb > 0
      ? ((telemetry.memory_used_mb / telemetry.memory_total_mb) * 100).toFixed(1)
      : '0';

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-800">ภาพรวมระบบเซิร์ฟเวอร์ (System Telemetry)</h2>
          <p className="text-sm text-slate-500">ตรวจสอบสถานะ CPU, หน่วยความจำ, พื้นที่จัดเก็บ และบริการหลัก</p>
        </div>
        <button
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-white border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          รีเฟรช
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm">
          ไม่สามารถดึงข้อมูลจาก Go Agent ได้: {error}
        </div>
      )}

      {telemetry && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
              <div className="flex items-center gap-2 text-blue-700 font-semibold mb-2">
                <Cpu className="w-5 h-5" />
                <span>CPU Load Average (1 / 5 / 15 นาที)</span>
              </div>
              <div className="text-2xl font-bold text-slate-800">{telemetry.load_avg || '-'}</div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
              <div className="flex items-center justify-between text-blue-700 font-semibold mb-2">
                <span className="flex items-center gap-2">
                  <Activity className="w-5 h-5" />
                  หน่วยความจำ (RAM)
                </span>
                <span className="text-sm text-slate-600">{memPct}%</span>
              </div>
              <div className="text-2xl font-bold text-slate-800 mb-2">
                {telemetry.memory_used_mb} MB / {telemetry.memory_total_mb} MB
              </div>
              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div className="h-full bg-gradient-to-r from-blue-600 to-sky-500" style={{ width: `${memPct}%` }} />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {(telemetry.disks || []).map((d) => (
              <div key={d.path} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                <div className="flex items-center justify-between mb-2">
                  <span className="flex items-center gap-2 font-semibold text-slate-800">
                    <HardDrive className="w-4 h-4 text-blue-600" />
                    {d.path}
                  </span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">
                    {d.used_pct.toFixed(1)}%
                  </span>
                </div>
                <p className="text-sm text-slate-600 mb-2">
                  ใช้ไป {formatBytes(d.used_bytes)} / {formatBytes(d.total_bytes)}
                </p>
                <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-blue-600 to-sky-400"
                    style={{ width: `${Math.min(100, d.used_pct).toFixed(1)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <h3 className="font-semibold text-slate-800 mb-3">สถานะบริการหลัก (Core Services)</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {Object.entries(telemetry.services || {}).map(([name, status]) => {
                const ok = status === 'active';
                return (
                  <div
                    key={name}
                    className={`p-3 rounded-lg border flex items-center justify-between ${
                      ok ? 'bg-emerald-50 border-emerald-200' : 'bg-red-50 border-red-200'
                    }`}
                  >
                    <span className="font-mono text-sm font-medium text-slate-800">{name}</span>
                    <span
                      className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                        ok ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'
                      }`}
                    >
                      {status}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
