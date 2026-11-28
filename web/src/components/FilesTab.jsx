import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  File,
  Folder,
  FolderPlus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, uploadFileWithProgress } from '../utils/api.js';
import { formatBytes, formatDualDate } from '../utils/format.js';

const MAX_FILE_BYTES = 100 * 1024 * 1024; // 100 MB (Cloudflare limit)

export default function FilesTab() {
  const [hosts, setHosts] = useState([]);
  const [hostName, setHostName] = useState('');
  const [root, setRoot] = useState('public_html');
  const [currentPath, setCurrentPath] = useState('');
  const [entries, setEntries] = useState([]);
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [loading, setLoading] = useState(false);
  const [unzipping, setUnzipping] = useState(false);
  const [msg, setMsg] = useState({ type: '', text: '' });

  // Upload Queue State
  const [uploadMode, setUploadMode] = useState('zip'); // 'zip' | 'files'
  const [cleanTarget, setCleanTarget] = useState(false);
  const [queue, setQueue] = useState([]);
  const [uploading, setUploading] = useState(false);

  async function loadHosts() {
    try {
      const res = await apiFetch('/api/hosts');
      const list = res.hosts || [];
      setHosts(list);
      if (list.length > 0 && !hostName) {
        setHostName(list[0].host_name);
      }
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  }

  async function loadEntries(targetHost = hostName, targetRoot = root, targetPath = currentPath) {
    if (!targetHost) return;
    setLoading(true);
    setSelectedFiles([]);
    try {
      const res = await apiFetch(
        `/api/files/list?host=${encodeURIComponent(targetHost)}&root=${encodeURIComponent(targetRoot)}&path=${encodeURIComponent(targetPath)}`
      );
      setEntries(res.entries || []);
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
      setEntries([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadHosts();
  }, []);

  useEffect(() => {
    if (hostName) {
      loadEntries(hostName, root, currentPath);
    }
  }, [hostName, root, currentPath]);

  function joinRel(name) {
    return currentPath ? `${currentPath}/${name}` : name;
  }

  async function handleMkdir() {
    const folderName = window.prompt('ระบุชื่อโฟลเดอร์ใหม่:');
    if (!folderName || !folderName.trim()) return;
    setMsg({ type: '', text: '' });
    try {
      await apiFetch('/api/files/mkdir', {
        method: 'POST',
        body: { host_name: hostName, root, path: joinRel(folderName.trim()) },
      });
      setMsg({ type: 'ok', text: `สร้างโฟลเดอร์ "${folderName.trim()}" สำเร็จ` });
      loadEntries();
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  }

  async function handleDelete(entry) {
    const kind = entry.is_dir ? 'โฟลเดอร์' : 'ไฟล์';
    if (!window.confirm(`ยืนยันการลบ${kind} "${entry.name}"?`)) return;
    setMsg({ type: '', text: '' });
    try {
      await apiFetch('/api/files/delete', {
        method: 'POST',
        body: { host_name: hostName, root, path: joinRel(entry.name) },
      });
      setMsg({ type: 'ok', text: `ลบ "${entry.name}" เรียบร้อยแล้ว` });
      loadEntries();
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  }

  function toggleSelect(name) {
    const rel = joinRel(name);
    setSelectedFiles((prev) =>
      prev.includes(rel) ? prev.filter((p) => p !== rel) : [...prev, rel]
    );
  }

  async function handleUnzip(filesList, clean = false) {
    if (filesList.length === 0) return;
    const label = filesList.length === 1 ? filesList[0] : `${filesList.length} ไฟล์ที่เลือก`;
    if (clean && !window.confirm(`คำเตือน: Clean Deploy จะลบไฟล์เดิมในโฟลเดอร์นี้ก่อนแตก "${label}" ยืนยันหรือไม่?`)) {
      return;
    }
    setMsg({ type: '', text: '' });
    setUnzipping(true);
    try {
      const res = await apiFetch('/api/files/unzip', {
        method: 'POST',
        body: {
          host_name: hostName,
          root,
          dir_path: currentPath,
          files: filesList,
          clean_target: clean,
        },
      });
      setMsg({ type: 'ok', text: `แตกไฟล์สำเร็จ (${res.extracted_count} ไฟล์)` });
      await loadEntries();
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setUnzipping(false);
    }
  }

  function handleAddToQueue(e) {
    const picked = Array.from(e.target.files || []);
    if (picked.length === 0) return;

    const newItems = picked.map((file) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      file,
      name: file.name,
      size: file.size,
      oversized: file.size > MAX_FILE_BYTES,
      progress: 0,
      status: file.size > MAX_FILE_BYTES ? 'oversized' : 'pending', // pending | uploading | done | error | oversized
      error: file.size > MAX_FILE_BYTES ? 'ไฟล์มีขนาดเกิน 100 MB (เกินขีดจำกัด Cloudflare)' : '',
    }));

    setQueue((prev) => [...prev, ...newItems]);
    e.target.value = '';
  }

  function removeQueueItem(id) {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  }

  async function handleStartUpload() {
    if (!hostName || uploading) return;
    const hasOversized = queue.some((q) => q.oversized);
    if (hasOversized) {
      setMsg({
        type: 'error',
        text: 'พบไฟล์ขนาดเกิน 100 MB ในคิว กรุณาลบออกหรือแบ่งไฟล์ก่อนอัปโหลด (ข้อจำกัด Cloudflare)',
      });
      return;
    }

    setUploading(true);
    setMsg({ type: '', text: '' });

    for (const item of queue) {
      if (item.status === 'done') continue;

      setQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: 'uploading', progress: 0, error: '' } : q))
      );

      const formData = new FormData();
      formData.append('host_name', hostName);
      formData.append('root', root);
      formData.append('dir_path', currentPath);
      formData.append('auto_unzip', 'false');
      formData.append('clean_target', 'false');
      formData.append('file', item.file);

      try {
        await uploadFileWithProgress('/api/files/upload', formData, (pct) => {
          setQueue((prev) =>
            prev.map((q) => (q.id === item.id ? { ...q, progress: pct } : q))
          );
        });
        setQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, status: 'done', progress: 100 } : q))
        );
      } catch (err) {
        setQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, status: 'error', error: err.message } : q))
        );
      }
    }

    setUploading(false);
    loadEntries();
  }

  const breadcrumbs = currentPath ? currentPath.split('/').filter(Boolean) : [];
  const hasOversizedInQueue = queue.some((q) => q.oversized);

  function getUnzipTargets(entryName) {
    const lower = entryName.toLowerCase();
    const splitMatch = lower.match(/^(.+\.zip)\.(\d+)$/);
    if (splitMatch) {
      if (splitMatch[2] !== '001') return null; // Show Unzip only on main .001 file
      const prefix = entryName.slice(0, splitMatch[1].length + 1);
      const parts = entries
        .filter((e) => !e.is_dir && e.name.toLowerCase().startsWith(prefix.toLowerCase()))
        .map((e) => {
          const m = e.name.match(/\.(\d+)$/);
          return m ? { name: e.name, num: Number(m[1]) } : null;
        })
        .filter(Boolean)
        .sort((a, b) => a.num - b.num)
        .map((p) => joinRel(p.name));
      return parts.length > 0 ? parts : null;
    }
    if (lower.endsWith('.zip')) {
      return [joinRel(entryName)];
    }
    return null;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-800">จัดการไฟล์บน Host (File Manager & Deploy)</h2>
          <p className="text-sm text-slate-500">อัปโหลดไฟล์ผ่าน HTTPS (รองรับ Cloudflare สูงสุด 100 MB/ไฟล์), จัดการโฟลเดอร์ และสั่ง Unzip</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={hostName}
            onChange={(e) => {
              setHostName(e.target.value);
              setCurrentPath('');
            }}
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium"
          >
            {hosts.map((h) => (
              <option key={h.id} value={h.host_name}>
                Host: {h.host_name}
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
            {['public_html', 'app'].map((r) => (
              <button
                key={r}
                onClick={() => {
                  setRoot(r);
                  setCurrentPath('');
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  root === r ? 'bg-blue-700 text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                /{r}
              </button>
            ))}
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

      {/* Upload Panel (2 Modes) */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setUploadMode('zip');
                setQueue([]);
              }}
              className={`px-3.5 py-1.5 rounded-md text-sm font-semibold cursor-pointer ${
                uploadMode === 'zip' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600'
              }`}
            >
              แบบที่ 1: Deploy .zip
            </button>
            <button
              type="button"
              onClick={() => {
                setUploadMode('files');
                setQueue([]);
              }}
              className={`px-3.5 py-1.5 rounded-md text-sm font-semibold cursor-pointer ${
                uploadMode === 'files' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600'
              }`}
            >
              แบบที่ 2: Web File Manager
            </button>
          </div>

          <div className="text-xs text-slate-500 font-mono">
            ปลายทาง: /srv/host/{hostName || '...'}/{root}/{currentPath}
          </div>
        </div>

        <div className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
          <div>
            <strong>คำแนะนำการอัปโหลด:</strong> สามารถ Upload ไฟล์ได้ไม่เกิน <strong>ไฟล์ละ 100 MB</strong> ถ้าไฟล์มีขนาดใหญ่กว่า 100 MB
            ให้ย่อยไฟล์เป็นไฟล์ <code className="bg-amber-100 px-1 rounded">.zip</code> (เช่น <code className="bg-amber-100 px-1 rounded">app.zip.001</code>, <code className="bg-amber-100 px-1 rounded">app.zip.002</code>) ก่อนอัปโหลด แล้วกดปุ่ม <strong>Unzip</strong> ที่ไฟล์หลักเพื่อรวมและแตกไฟล์บน Server (ระบบจะไม่แตกไฟล์อัตโนมัติตอน Upload และจะลบไฟล์ zip ให้หลังแตกไฟล์เสร็จ)
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-blue-300 bg-blue-50 text-blue-700 text-sm font-semibold hover:bg-blue-100 cursor-pointer">
            <Upload className="w-4 h-4" />
            {uploadMode === 'zip' ? 'เพิ่มไฟล์ .zip / .zip.00x เข้าคิว' : 'เพิ่มไฟล์เข้าคิวอัปโหลด'}
            <input
              type="file"
              multiple
              onChange={handleAddToQueue}
              className="hidden"
            />
          </label>

          {queue.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleStartUpload}
                disabled={uploading || hasOversizedInQueue}
                className="px-4 py-2 rounded-lg bg-gradient-to-r from-blue-700 to-sky-600 text-white text-sm font-semibold hover:from-blue-800 hover:to-sky-700 disabled:opacity-50 cursor-pointer"
              >
                {uploading ? 'กำลังอัปโหลดทีละไฟล์...' : `เริ่มอัปโหลดทีละไฟล์ (${queue.length} ไฟล์)`}
              </button>
              <button
                type="button"
                disabled={uploading}
                onClick={() => setQueue([])}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                ล้างคิว
              </button>
            </>
          )}
        </div>

        {hasOversizedInQueue && (
          <div className="flex items-center gap-2 p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            มีไฟล์ขนาดเกิน 100 MB (Cloudflare จำกัด 100 MB/ไฟล์) กรุณาลบไฟล์ที่เกินออก หรือแบ่งไฟล์เป็นส่วนย่อย (เช่น `.zip.001`, `.zip.002`) แล้วอัปโหลดทีละส่วนเพื่อไปรวม Unzip บนเซิร์ฟเวอร์
          </div>
        )}

        {queue.length > 0 && (
          <div className="space-y-2 border-t border-slate-100 pt-3">
            {queue.map((item) => (
              <div key={item.id} className="p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-medium text-slate-800 truncate">
                    <span>{item.name}</span>
                    <span className="text-slate-500">({formatBytes(item.size)})</span>
                    {item.oversized && (
                      <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 font-semibold">
                        เกิน 100 MB
                      </span>
                    )}
                    {item.status === 'done' && (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" /> สำเร็จ
                      </span>
                    )}
                    {item.status === 'error' && (
                      <span className="text-red-600 font-semibold">{item.error}</span>
                    )}
                  </div>
                  {!uploading && (
                    <button
                      onClick={() => removeQueueItem(item.id)}
                      className="text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      item.oversized || item.status === 'error'
                        ? 'bg-red-500'
                        : item.status === 'done'
                        ? 'bg-emerald-500'
                        : 'bg-blue-600'
                    }`}
                    style={{ width: `${item.progress}%` }}
                  />
                </div>
                <div className="text-right text-[11px] text-slate-500">{item.progress}%</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* File Explorer */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 text-sm font-mono flex-wrap">
            <button
              onClick={() => setCurrentPath('')}
              className="px-2 py-1 rounded hover:bg-slate-100 text-blue-700 font-semibold cursor-pointer"
            >
              /{root}
            </button>
            {breadcrumbs.map((seg, idx) => {
              const target = breadcrumbs.slice(0, idx + 1).join('/');
              return (
                <span key={target} className="flex items-center gap-1">
                  <span className="text-slate-400">/</span>
                  <button
                    onClick={() => setCurrentPath(target)}
                    className="px-2 py-1 rounded hover:bg-slate-100 text-blue-700 cursor-pointer"
                  >
                    {seg}
                  </button>
                </span>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-red-700 mr-2 cursor-pointer">
              <input
                type="checkbox"
                checked={cleanTarget}
                onChange={(e) => setCleanTarget(e.target.checked)}
              />
              ล้างไฟล์เดิมก่อน Unzip
            </label>
            {selectedFiles.length > 0 && (
              <button
                onClick={() => handleUnzip(selectedFiles, cleanTarget)}
                disabled={unzipping}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-semibold hover:bg-sky-700 disabled:opacity-50 cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5" />
                รวมไฟล์ที่เลือกแล้ว Unzip ({selectedFiles.length})
              </button>
            )}
            <button
              onClick={handleMkdir}
              disabled={!hostName}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium hover:bg-slate-50 cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5 text-blue-600" />
              สร้างโฟลเดอร์
            </button>
            <button
              onClick={() => loadEntries()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              รีเฟรช
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 w-10">เลือก</th>
                <th className="px-4 py-2.5 font-semibold">ชื่อ</th>
                <th className="px-4 py-2.5 font-semibold">ขนาด</th>
                <th className="px-4 py-2.5 font-semibold">แก้ไขล่าสุด</th>
                <th className="px-4 py-2.5 font-semibold text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                    กำลังโหลดรายการไฟล์...
                  </td>
                </tr>
              ) : entries.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                    โฟลเดอร์นี้ว่างเปล่า
                  </td>
                </tr>
              ) : (
                entries.map((entry) => {
                  const rel = joinRel(entry.name);
                  const dt = formatDualDate(entry.mod_time);
                  const unzipTargets = entry.is_dir ? null : getUnzipTargets(entry.name);
                  return (
                    <tr key={entry.name} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        {!entry.is_dir && (
                          <input
                            type="checkbox"
                            checked={selectedFiles.includes(rel)}
                            onChange={() => toggleSelect(entry.name)}
                          />
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        {entry.is_dir ? (
                          <button
                            onClick={() => setCurrentPath(rel)}
                            className="inline-flex items-center gap-2 font-medium text-blue-700 hover:underline cursor-pointer"
                          >
                            <Folder className="w-4 h-4 text-amber-500" />
                            {entry.name}
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-2 text-slate-800">
                            <File className="w-4 h-4 text-slate-400" />
                            {entry.name}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 text-xs">
                        {entry.is_dir ? '-' : formatBytes(entry.size)}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-500">
                        {dt.thai} {dt.time}
                      </td>
                      <td className="px-4 py-2.5 text-right space-x-2">
                        {unzipTargets && (
                          <button
                            onClick={() => handleUnzip(unzipTargets, cleanTarget)}
                            disabled={unzipping}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 text-sky-700 border border-sky-200 text-xs hover:bg-sky-100 disabled:opacity-50 cursor-pointer"
                          >
                            <Archive className="w-3.5 h-3.5" />
                            {unzipping
                              ? 'กำลังแตกไฟล์...'
                              : unzipTargets.length > 1
                              ? `Unzip (${unzipTargets.length} ส่วน)`
                              : 'Unzip'}
                          </button>
                        )}
                        <button
                          onClick={() => handleDelete(entry)}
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
      </div>
    </div>
  );
}
