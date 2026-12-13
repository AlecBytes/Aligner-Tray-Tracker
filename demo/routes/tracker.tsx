import { TrackerScreen } from '@/features/tracker/tracker-screen';

export default function Tracker() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'auto' }}>
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 710 }}>
        <TrackerScreen />
      </div>
    </div>
  );
}
