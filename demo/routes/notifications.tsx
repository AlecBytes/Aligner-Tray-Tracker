import { useState } from 'react';
import { useRouter } from 'expo-router';
import { formatReminderTime, validateNotificationSettings } from '@/features/notifications/notification-settings-model';
import { getNotificationSettings, updateNotificationSettings } from '@/features/notifications/notification-settings-repository';
import { useSample, timeInput } from '../ui';

export default function Notifications() {
  const router = useRouter();
  const { value, db, setValue, error, setError } = useSample(getNotificationSettings);
  const [busy, setBusy] = useState(false);
  if (!value) return <p>{error || 'Loading…'}</p>;
  return <form className="form-page" onSubmit={async event => {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const [hour, minute] = String(fields.get('time')).split(':').map(Number);
    const result = validateNotificationSettings({
      outReminderMinutes: String(fields.get('delay') ?? value.outReminderMinutes),
      outPersistentReminderIntervalMinutes: String(fields.get('repeat') ?? value.outPersistentReminderIntervalMinutes),
      trayChangeReminderTime: value.trayChangeReminderEnabled ? formatReminderTime(hour, minute)
        : formatReminderTime(value.trayChangeReminderHour, value.trayChangeReminderMinute),
    });
    if (!result.success) return setError(Object.values(result.errors).join(' '));
    setBusy(true);
    try {
      await updateNotificationSettings(db, { ...value, ...result.data });
      router.back();
    } catch { setError('Could not save reminders.'); setBusy(false); }
  }}>
    <h2>Device permission</h2>
    <div className="group"><p>Demo only · Notifications off</p></div>
    <small>Settings last for this session. No alerts will be sent.</small>
    <h2>OUT Reminder</h2>
    <div className="group">
      <label className="row">Remind me when trays have been out too long
        <input type="checkbox" checked={value.outReminderEnabled}
          onChange={e => setValue({ ...value, outReminderEnabled: e.target.checked })} /></label>
      <label className="row"><span>Remind me after</span>
        <input type="number" name="delay" disabled={!value.outReminderEnabled} defaultValue={value.outReminderMinutes} />minutes</label>
      <label className="row"><span>Repeat every</span>
        <input type="number" name="repeat" disabled={!value.outReminderEnabled} defaultValue={value.outPersistentReminderIntervalMinutes} />minutes</label>
    </div>
    <h2>Tray Change Reminder</h2>
    <div className="group">
      <label className="row">Remind me when it is time to change trays
        <input type="checkbox" checked={value.trayChangeReminderEnabled}
          onChange={e => setValue({ ...value, trayChangeReminderEnabled: e.target.checked })} /></label>
      <label className="row">Reminder time
        <input name="time" type="time" required disabled={!value.trayChangeReminderEnabled}
          defaultValue={timeInput(value.trayChangeReminderHour * 60 + value.trayChangeReminderMinute)} /></label>
      <label className="row">Remind me daily when overdue
        <input type="checkbox" disabled={!value.trayChangeReminderEnabled} checked={value.trayChangeOverdueReminderEnabled}
          onChange={e => setValue({ ...value, trayChangeOverdueReminderEnabled: e.target.checked })} /></label>
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="group save"><button className="primary" disabled={busy}>Save changes</button></div>
  </form>;
}
