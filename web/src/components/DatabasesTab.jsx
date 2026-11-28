import { useEffect, useState } from 'react';
import { Copy, Database, Plus, Trash2, X } from 'lucide-react';
import { apiFetch } from '../utils/api.js';
import { formatDualDate } from '../utils/format.js';

export default function DatabasesTab() {
  const [hosts, setHosts] = useState([]);
  const [databases, setDatabases] = useState([]);
  const [hostName, setHostName] = useState('');
  const [dbType, setDbType] = useState('pg');
  const [dbName, setDbName] = useState('');
  const [createdUri, setCreatedUri] = useState('');
  const [popupDb, setPopupDb] = useState(null);
  const [msg, setMsg] = useState({ type: '', text: '' });

  async function load() {
    try {
      const [hRes, dbRes] = await Promise.all([apiFetch('/api/hosts'), apiFetch('/api/databases')]);
      const hList = hRes.hosts || [];
      setHosts(hList);
      setDatabases(dbRes.databases || []);
      if (hList.length > 0 && !hostName) setHostName(hList[0].host_name);
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(e) {
    e.preventDefault();
    setMsg({ type: '', text: '' });
    setCreatedUri('');
    try {
      const data = await apiFetch('/api/databases', {
        method: 'POST',
        body: { host_name: hostName, db_type: dbType, db_name: dbName.trim().toLowerCase() },
      });
      setCreatedUri(data.connection_uri);
      const envNote = data.env_key ? ` และเพิ่มตัวแปร ${data.env_key} ลงใน .env ของแอปแล้ว` : '';
      setMsg({ type: 'ok', text: `สร้างฐานข้อมูล "${dbName}" สำเร็จ${envNote}` });
      setDbName('');
      load();
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  }

  async function handleDelete(name) {
    if (!window.confirm(`ยืนยันการลบฐานข้อมูล "${name}"? ข้อมูลทั้งหมดในฐานข้อมูลจะหายถาวร`)) return;
    try {
      await apiFetch(`/api/databases/${encodeURIComponent(name)}`, { method: 'DELETE' });
      setMsg({ type: 'ok', text: `ลบฐานข้อมูล "${name}" เรียบร้อยแล้ว` });
      load();
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  }

  function copyText(text) {
    navigator.clipboard?.writeText(text);
    setMsg({ type: 'ok', text: 'คัดลอก Connection String ลงคลิปบอร์ดแล้ว' });
  }

  function buildUriTemplate(db) {
    if (db.db_type === 'pg') {
      return `postgresql://${db.db_user}:<YOUR_PASSWORD>@127.0.0.1:5432/${db.db_name}`;
    }
    return `mongodb://${db.db_user}:<YOUR_PASSWORD>@127.0.0.1:27017/${db.db_name}?authSource=${db.db_name}`;
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-800">จัดการฐานข้อมูล (PostgreSQL & MongoDB 8.0)</h2>
        <p className="text-sm text-slate-500">คลิกที่ชื่อฐานข้อมูลเพื่อดู Connection Link สำหรับเชื่อมต่อบน 127.0.0.1</p>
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

      {createdUri && (
        <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 space-y-2">
          <div className="text-xs font-semibold text-blue-800">
            Connection String (แสดงครั้งเดียวเพื่อความปลอดภัย):
          </div>
          <div className="flex items-center gap-2">
            <code className="flex-1 p-2.5 rounded-lg bg-white border border-blue-200 text-xs font-mono break-all">
              {createdUri}
            </code>
            <button
              onClick={() => copyText(createdUri)}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-blue-700 text-white text-xs font-medium hover:bg-blue-800 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              คัดลอก
            </button>
          </div>
        </div>
      )}

      <form onSubmit={handleCreate} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
        <h3 className="font-semibold text-slate-800 mb-3 flex items-center gap-2">
          <Plus className="w-4 h-4 text-blue-600" />
          สร้างฐานข้อมูลใหม่
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <select
            value={hostName}
            onChange={(e) => setHostName(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          >
            {hosts.map((h) => (
              <option key={h.id} value={h.host_name}>
                {h.host_name}
              </option>
            ))}
          </select>
          <select
            value={dbType}
            onChange={(e) => setDbType(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          >
            <option value="pg">PostgreSQL (127.0.0.1:5432)</option>
            <option value="mongo">MongoDB 8.0 (127.0.0.1:27017)</option>
          </select>
          <input
            type="text"
            required
            pattern="^[a-z0-9_]{3,32}$"
            placeholder="ชื่อฐานข้อมูล (a-z0-9_)"
            value={dbName}
            onChange={(e) => setDbName(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
          <button
            type="submit"
            disabled={!hostName}
            className="px-4 py-2 rounded-lg bg-gradient-to-r from-blue-700 to-sky-600 text-white text-sm font-semibold hover:from-blue-800 hover:to-sky-700 cursor-pointer disabled:opacity-50"
          >
            สร้างฐานข้อมูล
          </button>
        </div>
      </form>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
            <tr>
              <th className="px-4 py-3 font-semibold">ประเภท</th>
              <th className="px-4 py-3 font-semibold">ชื่อฐานข้อมูล (คลิกดู Link)</th>
              <th className="px-4 py-3 font-semibold">Username</th>
              <th className="px-4 py-3 font-semibold">Host</th>
              <th className="px-4 py-3 font-semibold">วันที่สร้าง</th>
              <th className="px-4 py-3 font-semibold text-right">จัดการ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {databases.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                  ยังไม่มีฐานข้อมูล
                </td>
              </tr>
            ) : (
              databases.map((db) => {
                const dt = formatDualDate(db.created_at);
                return (
                  <tr key={db.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 uppercase">
                        <Database className="w-3 h-3" />
                        {db.db_type}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setPopupDb(db)}
                        className="font-mono font-semibold text-blue-700 hover:underline cursor-pointer"
                      >
                        {db.db_name}
                      </button>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600">{db.db_user}</td>
                    <td className="px-4 py-3 font-mono text-slate-600">{db.host_name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <div>{dt.thai}</div>
                      <div className="text-slate-400">{dt.gregorian}</div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => handleDelete(db.db_name)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-50 text-red-700 border border-red-200 text-xs hover:bg-red-100 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        ลบ
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Connection Link Popup Modal */}
      {popupDb && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                <Database className="w-5 h-5 text-blue-600" />
                ข้อมูลเชื่อมต่อฐานข้อมูล {popupDb.db_name}
              </h3>
              <button
                onClick={() => setPopupDb(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 p-3.5 rounded-xl">
              <div>
                <span className="text-slate-500">ประเภท:</span>{' '}
                <span className="font-semibold uppercase">{popupDb.db_type === 'pg' ? 'PostgreSQL' : 'MongoDB'}</span>
              </div>
              <div>
                <span className="text-slate-500">Host / Port:</span>{' '}
                <span className="font-mono font-semibold">
                  127.0.0.1:{popupDb.db_type === 'pg' ? '5432' : '27017'}
                </span>
              </div>
              <div>
                <span className="text-slate-500">Database:</span>{' '}
                <span className="font-mono font-semibold">{popupDb.db_name}</span>
              </div>
              <div>
                <span className="text-slate-500">Username:</span>{' '}
                <span className="font-mono font-semibold">{popupDb.db_user}</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-600">Connection URI (แทนที่ &lt;YOUR_PASSWORD&gt; ด้วยรหัสผ่านของคุณ):</div>
              <div className="flex items-center gap-2">
                <code className="flex-1 p-2.5 rounded-lg bg-slate-100 border border-slate-200 text-xs font-mono break-all">
                  {buildUriTemplate(popupDb)}
                </code>
                <button
                  onClick={() => copyText(buildUriTemplate(popupDb))}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-blue-700 text-white text-xs font-medium hover:bg-blue-800 cursor-pointer shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                  คัดลอก
                </button>
              </div>
            </div>

            <div className="text-right">
              <button
                onClick={() => setPopupDb(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium hover:bg-slate-50 cursor-pointer"
              >
                ปิด
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
