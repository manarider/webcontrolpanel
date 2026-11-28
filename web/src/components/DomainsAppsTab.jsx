import { useEffect, useState } from 'react';
import { Globe, Play, RotateCw, Square, Terminal, Trash2 } from 'lucide-react';
import { apiFetch } from '../utils/api.js';

export default function DomainsAppsTab({ user }) {
  const [hosts, setHosts] = useState([]);
  const [domains, setDomains] = useState([]);
  const [msg, setMsg] = useState({ type: '', text: '' });

  const [selectedHost, setSelectedHost] = useState('');
  const [domainName, setDomainName] = useState('');
  const [runtimeType, setRuntimeType] = useState('php');

  const [appHost, setAppHost] = useState('');
  const [startCmd, setStartCmd] = useState('');
  const [envContent, setEnvContent] = useState('');
  const [logs, setLogs] = useState('');

  const isAdmin = user?.role === 'superadmin' || user?.role === 'admin';

  async function loadAppConfig(targetHost) {
    if (!targetHost) return;
    try {
      const cfg = await apiFetch(`/api/apps/${encodeURIComponent(targetHost)}/config`);
      setStartCmd(cfg.start_cmd || '');
      setEnvContent(cfg.env_content || '');
    } catch {
      setStartCmd('');
      setEnvContent('');
    }
  }

  async function load() {
    try {
      const [hRes, dRes] = await Promise.all([apiFetch('/api/hosts'), apiFetch('/api/domains')]);
      const hList = hRes.hosts || [];
      setHosts(hList);
      setDomains(dRes.domains || []);
      if (hList.length > 0 && !selectedHost) setSelectedHost(hList[0].host_name);
      if (hList.length > 0 && !appHost) {
        setAppHost(hList[0].host_name);
      }
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  }

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (appHost) {
      loadAppConfig(appHost);
    }
  }, [appHost]);

  async function handleBindDomain(e) {
    e.preventDefault();
    setMsg({ type: '', text: '' });
    try {
      const res = await apiFetch('/api/domains', {
        method: 'POST',
        body: { host_name: selectedHost, domain_name: domainName.trim().toLowerCase(), runtime_type: runtimeType },
      });
      const portNote = res.domain?.internal_port ? ` (พอร์ต ${res.domain.internal_port})` : '';
      setMsg({ type: 'ok', text: `ผูกโดเมน "${domainName}" เข้ากับ "${selectedHost}" (${runtimeType})${portNote} และสร้าง .start_cmd / .env อัตโนมัติแล้ว` });
      setDomainName('');
      setAppHost(selectedHost);
      await load();
      await loadAppConfig(selectedHost);
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  }

  async function handleDeleteDomain(domain) {
    if (!window.confirm(`ยืนยันการลบโดเมน "${domain}"?`)) return;
    try {
      await apiFetch(`/api/domains/${encodeURIComponent(domain)}`, { method: 'DELETE' });
      setMsg({ type: 'ok', text: `ลบโดเมน "${domain}" สำเร็จ` });
      load();
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  }

  async function handleSaveAppConfig(e) {
    e.preventDefault();
    setMsg({ type: '', text: '' });
    try {
      await apiFetch(`/api/apps/${encodeURIComponent(appHost)}/config`, {
        method: 'POST',
        body: { start_cmd: startCmd, env_content: envContent },
      });
      setMsg({ type: 'ok', text: `บันทึก .start_cmd / .env ของ "${appHost}" สำเร็จ` });
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  }

  async function handleServiceAction(action) {
    setMsg({ type: '', text: '' });
    try {
      const res = await apiFetch(`/api/apps/${encodeURIComponent(appHost)}/service`, {
        method: 'POST',
        body: { action },
      });
      setMsg({ type: 'ok', text: res.status || `สั่ง ${action} webapp@${appHost} สำเร็จ` });
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  }

  async function handleFetchLogs() {
    try {
      const res = await apiFetch(`/api/apps/${encodeURIComponent(appHost)}/logs?lines=100`);
      setLogs(res.logs || '(ไม่มีบันทึก Log)');
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-800">จัดการ Domain และ Web Application Runtime</h2>
        <p className="text-sm text-slate-500">คลิกชื่อโดเมนในตาราง หรือเลือก `webapp@host` เพื่อดูและแก้ไข `.start_cmd` และ `.env`</p>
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
        <form onSubmit={handleBindDomain} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <h3 className="font-semibold text-slate-800 mb-3 flex items-center gap-2">
            <Globe className="w-4 h-4 text-blue-600" />
            ชี้ Domain ไปยัง Host
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <select
              value={selectedHost}
              onChange={(e) => setSelectedHost(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            >
              {hosts.map((h) => (
                <option key={h.id} value={h.host_name}>
                  {h.host_name}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              placeholder="เช่น app.example.go.th"
              value={domainName}
              onChange={(e) => setDomainName(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <select
              value={runtimeType}
              onChange={(e) => setRuntimeType(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            >
              <option value="php">PHP 8.5 (FPM Socket)</option>
              <option value="node">Node.js 26 (Reverse Proxy)</option>
              <option value="go">Go Binary (Reverse Proxy)</option>
              <option value="python">Python 3 (Reverse Proxy)</option>
            </select>
            <button
              type="submit"
              disabled={!selectedHost}
              className="px-4 py-2 rounded-lg bg-gradient-to-r from-blue-700 to-sky-600 text-white text-sm font-semibold hover:from-blue-800 hover:to-sky-700 cursor-pointer disabled:opacity-50"
            >
              ผูกโดเมน
            </button>
          </div>
        </form>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
            <tr>
              <th className="px-4 py-3 font-semibold">Domain (คลิกเพื่อดู Config)</th>
              <th className="px-4 py-3 font-semibold">Host</th>
              <th className="px-4 py-3 font-semibold">Runtime</th>
              <th className="px-4 py-3 font-semibold">Internal Port</th>
              {isAdmin && <th className="px-4 py-3 font-semibold text-right">จัดการ</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {domains.length === 0 ? (
              <tr>
                <td colSpan={isAdmin ? 5 : 4} className="px-4 py-5 text-center text-slate-400">
                  ยังไม่มีโดเมนที่ผูกไว้
                </td>
              </tr>
            ) : (
              domains.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => {
                        setAppHost(d.host_name);
                        loadAppConfig(d.host_name);
                      }}
                      className="font-medium text-blue-700 hover:underline cursor-pointer"
                    >
                      {d.domain_name}
                    </button>
                  </td>
                  <td className="px-4 py-3 font-mono">{d.host_name}</td>
                  <td className="px-4 py-3">
                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-sky-50 text-sky-700 uppercase">
                      {d.runtime_type}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-600">{d.internal_port || 'PHP-FPM Socket'}</td>
                  {isAdmin && (
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => handleDeleteDomain(d.domain_name)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-50 text-red-700 border border-red-200 text-xs hover:bg-red-100 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        ลบ
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-semibold text-slate-800 flex items-center gap-2">
            <Terminal className="w-4 h-4 text-blue-600" />
            ตั้งค่า Web App (Node.js / Go / Python) & ควบคุม Service
          </h3>
          <select
            value={appHost}
            onChange={(e) => setAppHost(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm"
          >
            {hosts.map((h) => (
              <option key={h.id} value={h.host_name}>
                webapp@{h.host_name}
              </option>
            ))}
          </select>
        </div>

        <form onSubmit={handleSaveAppConfig} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              คำสั่งเริ่มแอป (.start_cmd) เช่น <code className="bg-slate-100 px-1 rounded">/srv/host/oob/app/oob-server</code>
            </label>
            <input
              type="text"
              value={startCmd}
              onChange={(e) => setStartCmd(e.target.value)}
              placeholder="node dist/index.js"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">ตัวแปรสภาพแวดล้อม (.env)</label>
            <textarea
              rows={4}
              value={envContent}
              onChange={(e) => setEnvContent(e.target.value)}
              placeholder={'PORT=3100\nNODE_ENV=production'}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-sm"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={!appHost}
              className="px-4 py-2 rounded-lg bg-blue-700 text-white text-sm font-medium hover:bg-blue-800 cursor-pointer"
            >
              บันทึกค่า Config
            </button>
            <button
              type="button"
              onClick={() => handleServiceAction('start')}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-emerald-600 text-white text-sm hover:bg-emerald-700 cursor-pointer"
            >
              <Play className="w-4 h-4" /> Start
            </button>
            <button
              type="button"
              onClick={() => handleServiceAction('restart')}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-sky-600 text-white text-sm hover:bg-sky-700 cursor-pointer"
            >
              <RotateCw className="w-4 h-4" /> Restart
            </button>
            <button
              type="button"
              onClick={() => handleServiceAction('stop')}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-red-600 text-white text-sm hover:bg-red-700 cursor-pointer"
            >
              <Square className="w-4 h-4" /> Stop
            </button>
            <button
              type="button"
              onClick={handleFetchLogs}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm hover:bg-slate-50 cursor-pointer"
            >
              ดู Journalctl Logs (100 บรรทัด)
            </button>
          </div>
        </form>

        {logs && (
          <pre className="p-4 rounded-lg bg-slate-900 text-emerald-300 text-xs font-mono overflow-x-auto max-h-72">
            {logs}
          </pre>
        )}
      </div>
    </div>
  );
}
