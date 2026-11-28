import { useEffect, useState } from 'react';
import {
  Activity,
  Archive,
  Database,
  FolderOpen,
  Globe,
  HardDrive,
  LogOut,
  Server,
  User,
} from 'lucide-react';
import { apiFetch } from './utils/api.js';
import { formatDualDate } from './utils/format.js';
import LoginView from './components/LoginView.jsx';
import DashboardTab from './components/DashboardTab.jsx';
import HostsTab from './components/HostsTab.jsx';
import FilesTab from './components/FilesTab.jsx';
import DomainsAppsTab from './components/DomainsAppsTab.jsx';
import DatabasesTab from './components/DatabasesTab.jsx';
import BackupsAuditTab from './components/BackupsAuditTab.jsx';
import ProfileTab from './components/ProfileTab.jsx';

export default function App() {
  const [user, setUser] = useState(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('dashboard');

  useEffect(() => {
    async function init() {
      try {
        const setup = await apiFetch('/api/auth/setup-status');
        setNeedsSetup(Boolean(setup.needsSetup));
        if (!setup.needsSetup) {
          const me = await apiFetch('/api/auth/me').catch(() => null);
          if (me?.user) setUser(me.user);
        }
      } finally {
        setLoading(false);
      }
    }
    init();
  }, []);

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null);
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500">
        กำลังโหลด NSM Webhost Control Panel...
      </div>
    );
  }

  if (!user) {
    return (
      <LoginView
        needsSetup={needsSetup}
        onSuccess={(u) => {
          setNeedsSetup(false);
          setUser(u);
        }}
      />
    );
  }

  const nowDual = formatDualDate(new Date().toISOString());
  const isAdmin = user.role === 'superadmin' || user.role === 'admin';
  const navItems = [
    { id: 'dashboard', label: 'แดชบอร์ด', icon: Activity },
    { id: 'hosts', label: 'จัดการ Host', icon: HardDrive },
    { id: 'files', label: 'จัดการไฟล์', icon: FolderOpen },
    { id: 'domains', label: 'Domain & App', icon: Globe },
    { id: 'databases', label: 'ฐานข้อมูล', icon: Database },
    ...(isAdmin
      ? [{ id: 'backups', label: user.role === 'superadmin' ? 'Backup, Users & Audit' : 'Backup & Users', icon: Archive }]
      : [{ id: 'profile', label: 'บัญชีผู้ใช้', icon: User }]),
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      {/* Header */}
      <header className="bg-gradient-to-r from-blue-900 via-blue-800 to-sky-700 text-white shadow-md">
        <div className="max-w-7xl mx-auto px-4 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-white/15">
              <Server className="w-6 h-6" />
            </div>
            <div>
              <h1 className="font-bold text-lg leading-tight">NSM Modern Webhost Control Panel</h1>
              <p className="text-xs text-blue-100">
                {nowDual.thai} | {nowDual.gregorian}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right text-xs">
              <div className="font-semibold">{user.username}</div>
              <div className="text-blue-200 uppercase">{user.role}</div>
            </div>
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-medium cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              ออกจากระบบ
            </button>
          </div>
        </div>
      </header>

      {/* Navigation Tabs */}
      <nav className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 flex gap-1 overflow-x-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-blue-700 text-blue-700 bg-blue-50/50'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-6">
        {tab === 'dashboard' && <DashboardTab user={user} />}
        {tab === 'hosts' && <HostsTab user={user} />}
        {tab === 'files' && <FilesTab />}
        {tab === 'domains' && <DomainsAppsTab user={user} />}
        {tab === 'databases' && <DatabasesTab />}
        {tab === 'backups' && isAdmin && <BackupsAuditTab user={user} />}
        {tab === 'profile' && <ProfileTab user={user} />}
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-slate-200 py-4 text-center text-xs text-slate-500">
        งานจัดทำและพัฒนาระบบข้อมูลสารสนเทศ กลุ่มงานสถิติข้อมูลและสารสนเทศ เทศบาลนครนครสวรรค์ by manarider
      </footer>
    </div>
  );
}
