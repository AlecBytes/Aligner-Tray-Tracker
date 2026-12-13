import '../demo.css';
import { useAppTheme } from '@/theme/use-app-theme';
import { Icon } from '../ui';
import { Stack, usePathname, useRouter } from 'expo-router';
import { SQLiteProvider, type SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { AppThemeProvider } from '@/theme/app-theme-provider';
import { initializeDemo } from '../seed';

const root = '/Aligner-Tray-Tracker/';
const demo = root + 'demo';

async function isolate() {
  const marker = root + 'isolating';
  const retried = sessionStorage.getItem(marker);
  sessionStorage.removeItem(marker);
  if (window.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined') return;
  if (!navigator.serviceWorker || retried) {
    throw new Error('Cross-origin isolation unavailable');
  }
  await navigator.serviceWorker.register(root + 'isolate.js', { scope: root });
  await navigator.serviceWorker.ready;
  sessionStorage.setItem(marker, '1');
  location.replace(demo);
  // Wait for navigation. Never open SQLite on the uncontrolled document.
  return new Promise<void>(() => {});
}

function Screens() {
  const router = useRouter();
  const path = usePathname();
  const editTitle = path.endsWith('/event') ? 'Edit Event' : path.endsWith('/add') ? 'Add Time' :
    path.endsWith('/day') ? 'Daily History' : 'Edit Times';
  return (
    <Stack screenOptions={{
      header: ({ options, back }) => (
        <div className="nav-bar">
          {back && <button className="glass" onClick={() => router.back()}>
            <Icon name="back" />{path.startsWith('/edit-times/') && back.title === 'Menu' ? 'Back' :
              back.title === 'Aligner Tracker' ? 'tracker' :
              back.title && back.title.length <= 7 ? back.title : 'Back'}
          </button>}
          <strong>{options.title}</strong>
        </div>
      ),
    }}>
      <Stack.Screen name="themes" options={{ title: 'Themes' }} />
      <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
      <Stack.Screen name="share-progress" options={{ title: 'Share Progress' }} />
      <Stack.Screen name="account" options={{ title: 'Cloud Backup' }} />
      <Stack.Screen name="retainer-mode" options={{ title: 'Retainer Mode' }} />
      <Stack.Screen name="setup" options={{ title: 'Treatment Setup', headerShown: false }} />
      <Stack.Screen name="demo" options={{ headerShown: false, title: 'Aligner Tracker' }} />
      <Stack.Screen name="menu" options={{ title: 'Menu' }} />
      <Stack.Screen name="change-tray" options={{ title: 'Change Tray' }} />
      <Stack.Screen name="treatment-plan" options={{ title: 'Treatment Plan' }} />
      <Stack.Screen name="treatment-plan-history" options={{ title: 'Plan History' }} />
      <Stack.Screen name="statistics" options={{ title: 'Statistics' }} />
      <Stack.Screen name="statistics/graphs/index" options={{ title: 'Graphs' }} />
      <Stack.Screen name="statistics/graphs/[graph]" options={{ title: 'Graph' }} />
      <Stack.Screen name="edit-times" options={{ title: editTitle }} />
      <Stack.Screen name="intervals" options={{ title: 'Intervals' }} />
      <Stack.Screen name="help" options={{ title: 'Help' }} />
    </Stack>
  );
}

function Phone() {
  const theme = useAppTheme();
  return (
    <div className="phone" style={{
      '--accent': theme.primary, '--ink': theme.text, '--paper': theme.surface,
      '--canvas': theme.background, '--contrast': theme.onPrimary, '--line': theme.border,
    } as React.CSSProperties}>
      <Screens />
    </div>
  );
}

function Failure() {
  return <p role="alert">The demo could not start. Try a regular
    Chrome window with site storage, workers and WebAssembly enabled. <a href={demo}>Retry</a></p>;
}

export default function Demo() {
  const [started, setStarted] = useState(false);
  const openDemo = useCallback(async (db: SQLiteDatabase) => {
    await initializeDemo(db);
    setStarted(true);
  }, []);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (started) return;
    const timeout = setTimeout(() => setFailed(true), 25000);
    return () => clearTimeout(timeout);
  }, [started]);

  useEffect(() => {
    isolate().then(() => setReady(true)).catch(() => setFailed(true));
  }, []);

  return (
    <main className="demo">
      <header>
        <strong>Aligner Tracker · Demo</strong>
        <a style={{ color: 'inherit' }} href={demo}>Reset Demo</a>
      </header>
      <section>
        {failed ? <Failure /> : !ready ? <p>Preparing sample treatment…</p> : (
          <SQLiteProvider databaseName=":memory:" onInit={openDemo} onError={() => setFailed(true)}>
            <AppThemeProvider><Phone /></AppThemeProvider>
          </SQLiteProvider>
        )}
      </section>
    </main>
  );
}
