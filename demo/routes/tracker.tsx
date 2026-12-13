import { Redirect } from 'expo-router';
import { TrackerScreen } from '@/features/tracker/tracker-screen';
import { RetainerTrackerScreen } from '@/features/retainer/retainer-tracker-screen';
import { useTrackingMode } from '@/features/retainer/use-tracking-mode';

export default function Tracker() {
  const { mode, error } = useTrackingMode();
  if (!mode) return <p>{error || 'Loading…'}</p>;
  if (mode.kind === 'setup') return <Redirect href="/setup" />;
  return mode.kind === 'retainer' ? <RetainerTrackerScreen /> : <TrackerScreen />;
}
