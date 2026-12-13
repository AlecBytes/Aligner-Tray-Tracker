import { Stack } from 'expo-router';
import { SQLiteProvider, type SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { AppThemeProvider } from '@/theme/app-theme-provider';
import { initializeDemo } from '../seed';

const root = '/Aligner-Tray-Tracker/';

async function isolate() {
  if (window.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined') return;
  if (!navigator.serviceWorker || location.search.includes('isolating=1')) {
    throw new Error('Cross-origin isolation unavailable');
  }
  await navigator.serviceWorker.register(root + 'isolate.js', { scope: root });
  await navigator.serviceWorker.ready;
  location.replace(root + '?isolating=1');
  // Wait for navigation. Never open SQLite on the uncontrolled document.
  return new Promise<void>(() => {});
}

function Screens() {
  return (
    <Stack screenOptions={{ headerBackTitle: 'Back' }}>
      <Stack.Screen name="tracker" options={{ headerShown: false, title: 'Aligner Tracker' }} />
      <Stack.Screen name="menu" options={{ title: 'Menu' }} />
      <Stack.Screen name="change-tray" options={{ title: 'Change Tray' }} />
      <Stack.Screen name="treatment-plan" options={{ title: 'Treatment Plan' }} />
      <Stack.Screen name="treatment-plan-history" options={{ title: 'Plan History' }} />
      <Stack.Screen name="statistics" options={{ title: 'Statistics' }} />
      <Stack.Screen name="statistics/graphs/index" options={{ title: 'Graphs' }} />
      <Stack.Screen name="statistics/graphs/[graph]" options={{ title: 'Graph' }} />
      <Stack.Screen name="edit-times/index" options={{ title: 'Edit Times' }} />
      <Stack.Screen name="edit-times/event" options={{ title: 'Edit Event' }} />
      <Stack.Screen name="edit-times/add" options={{ title: 'Add Time' }} />
      <Stack.Screen name="edit-times/day" options={{ title: 'Daily History' }} />
      <Stack.Screen name="intervals" options={{ title: 'Intervals' }} />
      <Stack.Screen name="help" options={{ title: 'Help' }} />
    </Stack>
  );
}

function Failure() {
  return <p role="alert">The demo could not start. Close other demo tabs and try a regular
    Chrome window with site storage, workers and WebAssembly enabled. <a href={root}>Retry</a></p>;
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
    <main style={{ height: '100dvh', display: 'flex', flexDirection: 'column',
      alignItems: 'center', fontFamily: 'system-ui', background: '#e5eef5', color: '#16344c' }}>
      <header style={{ display: 'flex', width: 'min(100%, 430px)', alignItems: 'center',
        justifyContent: 'space-between', padding: '10px 12px', boxSizing: 'border-box' }}>
        <strong>Aligner Tracker · Demo</strong>
        <a style={{ color: 'inherit' }} href={root}>Reset Demo</a>
      </header>
      <section style={{ width: 'min(100%, 430px)', height: 'min(100%, 870px)', minHeight: 0,
        overflow: 'auto', display: 'flex', flexDirection: 'column', background: 'white' }}>
        {failed ? <Failure /> : !ready ? <p>Preparing sample treatment…</p> : (
          <SQLiteProvider databaseName=":memory:" onInit={openDemo} onError={() => setFailed(true)}>
            <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
              <AppThemeProvider><Screens /></AppThemeProvider>
            </div>
          </SQLiteProvider>
        )}
      </section>
    </main>
  );
}
