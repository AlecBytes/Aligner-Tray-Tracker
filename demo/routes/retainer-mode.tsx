import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTrackingMode } from '@/features/retainer/use-tracking-mode';
import { disableRetainerMode, enableRetainerMode, getRetainerSettings, saveRetainerSettings } from '@/features/retainer/retainer-repository';
import { timeInput, useSample } from '../ui';

export default function Retainer() {
  const { mode } = useTrackingMode();
  const router = useRouter();
  const { value, db, setValue, error, setError } = useSample(getRetainerSettings);
  const [busy, setBusy] = useState(false);
  const active = mode?.kind === 'retainer';

  async function perform(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await action(); }
    catch { setError('Could not update Retainer Mode.'); }
    finally { setBusy(false); }
  }

  if (!value) return <p>{error || 'Loading…'}</p>;
  function update(key: string, next: number) {
    if (!value) return;
    const settings = { ...value, [key]: next };
    void perform(async () => {
      await saveRetainerSettings(db, settings);
      setValue(settings);
    });
  }

  return <div className="form-page">
    <div className="group">
      <p>Retainer Mode is for after active aligner treatment is complete. It replaces tray progression with nighttime retainer reminders and wear tracking.</p>
      <label className="row">Retainer Mode
        <input type="checkbox" checked={active} disabled={!mode || busy} onChange={() => {
          if (!window.confirm(active ? 'Leave Retainer Mode and set up another sample treatment?' :
            'Complete this sample treatment and switch to retainer tracking? Your history will be preserved.')) return;
          void perform(async () => {
            if (active) await disableRetainerMode(db);
            else await enableRetainerMode(db);
            router.dismissTo('/tracker');
          });
        }} />
      </label>
    </div>
    <small>Reminder settings are a preview. No alerts will be sent.</small>
    {error && <p role="alert">{error}</p>}
    {(['bedtime', 'morning', 'automatic'] as const).map(kind => {
      const enabled = `${kind}_enabled` as const;
      const minutes = `${kind}_minutes` as const;
      return <div key={kind}>
        <h2>{{ bedtime: 'Bedtime Reminder', morning: 'Morning Reminder', automatic: 'Automatic Morning OUT' }[kind]}</h2>
        <div className="group">
          <label className="row">{kind === 'automatic' ? 'Automatically mark retainers OUT' : 'Enabled'}
            <input type="checkbox" disabled={!active || busy} checked={!!value[enabled]}
              onChange={e => update(enabled, +e.target.checked)} /></label>
          <label className="row">Time
            <input type="time" disabled={!active || busy || !value[enabled]} value={timeInput(value[minutes])}
              onChange={e => { if (e.target.value) update(minutes, e.target.valueAsNumber / 60000); }} /></label>
        </div>
      </div>;
    })}
  </div>;
}
