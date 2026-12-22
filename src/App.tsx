import { useCallback, useEffect, useState } from 'react';
import type { AdminDashboardSummary, AppSettings, UserPublic } from './types';
import { apiRequest, setAuthToken, setUnauthorizedHandler } from './lib/api';
import { ensureLocalDatabaseReady } from './lib/localStore';
import { LoginView } from './components/LoginView';
import { AppShell } from './components/AppShell';
import type { NavRoute } from './components/AppShell';
import { AccountModal } from './components/AccountModal';
import { AdminDashboardView } from './components/AdminDashboardView';
import { TeacherDashboardView } from './components/TeacherDashboardView';
import { TeachersView } from './components/TeachersView';
import { ProgramsShiftsView } from './components/ProgramsShiftsView';
import { SchedulesView } from './components/SchedulesView';
import { QrDisplayView } from './components/QrDisplayView';
import { QrScanView } from './components/QrScanView';
import { BadalView } from './components/BadalView';
import { CorrectionsView } from './components/CorrectionsView';
import { RecapView } from './components/RecapView';
import { TeacherHistoryView } from './components/TeacherHistoryView';
import { AuditLogsView } from './components/AuditLogsView';
import { SettingsView } from './components/SettingsView';

const DEFAULT_SETTINGS: AppSettings = {
  namaInstansi: 'TPQ Al-Hijrah',
  subjudul: 'Sistem Absensi Mandiri Guru TPQ Al-Hijrah',
  timezone: 'Asia/Jakarta',
  qrIntervalSeconds: 300,
};

export default function App() {
  const [user, setUser] = useState<UserPublic | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [route, setRoute] = useState<NavRoute>('dashboard');
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [pendingBadalCount, setPendingBadalCount] = useState(0);
  const [pendingCorrectionCount, setPendingCorrectionCount] = useState(0);

  const handleForceLogout = useCallback(() => {
    setAuthToken(null);
    setUser(null);
    setRoute('dashboard');
    setPendingBadalCount(0);
    setPendingCorrectionCount(0);
  }, []);

  useEffect(() => {
    void ensureLocalDatabaseReady();
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(handleForceLogout);
    return () => setUnauthorizedHandler(null);
  }, [handleForceLogout]);

  const refreshPendingCounts = useCallback(async () => {
    if (!user || user.role !== 'admin') return;
    try {
      const summary = await apiRequest<AdminDashboardSummary>('/api/dashboard/admin');
      setPendingBadalCount(summary.badalMenunggu);
      setPendingCorrectionCount(summary.koreksiMenunggu);
    } catch {
      // Ignore silent badge refresh error
    }
  }, [user]);

  useEffect(() => {
    if (user?.role === 'admin') {
      void refreshPendingCounts();
    }
  }, [user, route, refreshPendingCounts]);

  async function handleLogout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Continue clearing local session
    }
    handleForceLogout();
  }

  function handleLoginSuccess(loggedInUser: UserPublic, loadedSettings: AppSettings) {
    setUser(loggedInUser);
    setSettings(loadedSettings);
    setRoute('dashboard');
  }

  if (!user) {
    return <LoginView onLoginSuccess={handleLoginSuccess} />;
  }

  const isAdmin = user.role === 'admin';

  function renderView() {
    if (isAdmin) {
      switch (route) {
        case 'dashboard':
          return <AdminDashboardView onNavigate={setRoute} />;
        case 'teachers':
          return <TeachersView onChanged={refreshPendingCounts} />;
        case 'programs':
          return <ProgramsShiftsView />;
        case 'schedules':
          return <SchedulesView timezone={settings.timezone} />;
        case 'qr-display':
          return <QrDisplayView />;
        case 'badal':
          return <BadalView user={user!} timezone={settings.timezone} onChanged={refreshPendingCounts} />;
        case 'corrections':
          return <CorrectionsView user={user!} timezone={settings.timezone} onChanged={refreshPendingCounts} />;
        case 'recap':
          return <RecapView timezone={settings.timezone} />;
        case 'audit':
          return <AuditLogsView />;
        case 'settings':
          return <SettingsView settings={settings} onUpdated={setSettings} />;
        default:
          return <AdminDashboardView onNavigate={setRoute} />;
      }
    }

    // Teacher Role
    switch (route) {
      case 'dashboard':
        return <TeacherDashboardView onNavigate={setRoute} />;
      case 'qr-scan':
        return <QrScanView onDone={() => setRoute('dashboard')} />;
      case 'history':
        return <TeacherHistoryView />;
      case 'badal':
        return <BadalView user={user!} timezone={settings.timezone} />;
      case 'corrections':
        return <CorrectionsView user={user!} timezone={settings.timezone} />;
      default:
        return <TeacherDashboardView onNavigate={setRoute} />;
    }
  }

  return (
    <>
      <AppShell
        user={user}
        route={route}
        onNavigate={setRoute}
        onLogout={handleLogout}
        onOpenPassword={() => setPasswordOpen(true)}
        pendingBadalCount={pendingBadalCount}
        pendingCorrectionCount={pendingCorrectionCount}
      >
        {renderView()}
      </AppShell>
      <AccountModal open={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </>
  );
}
