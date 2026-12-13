import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { resetAppData } from '@/features/reset/reset-app-repository';
import { clearTrackerSessionHistory } from '@/features/tracker/tracker-history-session';
import { clearRetainerHistory } from '@/features/retainer/retainer-history-session';
import { useAppThemeState } from '@/theme/use-app-theme';
import { useTrackingMode } from '@/features/retainer/use-tracking-mode';
import { Icon, Row } from '../ui';

export default function Menu() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { reloadTheme } = useAppThemeState();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function reset() {
    if (busy || !window.confirm('Clear this demo session and start treatment setup? Reset Demo restores the example at any time.')) return;
    setBusy(true);
    try {
      await resetAppData(db);
      clearTrackerSessionHistory();
      clearRetainerHistory();
      await reloadTheme();
      router.dismissTo('/tracker');
    } catch {
      setBusy(false);
      setError('Could not reset the demo. Try refreshing this tab.');
    }
  }

  const { mode } = useTrackingMode();
  const retainer = mode?.kind === 'retainer';
  return (
    <div className="form-page menu">
      <div className="group">
        <Row icon="bell" title="Notifications" href="/notifications" />
        <Row icon="clock" title="Edit In/Out Times" href="/edit-times" />
        {!retainer && <Row icon="share" title="Share Progress" href="/share-progress" />}
        <Row icon="chart" title={retainer ? 'Completed Treatment Statistics' : 'Statistics'} href="/statistics" />
        <Row icon="person" title="Cloud Backup" href="/account" />
        <Row icon="palette" title="Themes" href="/themes" />
        <Row icon="moon" title="Retainer Mode" href="/retainer-mode" />
        {retainer ? <Row icon="plan" title="Completed Treatment History" href="/treatment-plan-history" />
          : <Row icon="plan" title="Treatment Plan" href="/treatment-plan" />}
      </div>
      <div className="group"><Row icon="help" title="Help" href="/help" /></div>
      <div className="group">
        {error && <p role="alert">{error}</p>}
        <button className="row danger" disabled={busy} onClick={reset}><Icon name="trash" />Reset App</button>
      </div>
    </div>
  );
}
