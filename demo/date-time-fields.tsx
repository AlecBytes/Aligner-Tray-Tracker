import type { ComponentProps } from 'react';
import type { DateTimeFields as Fields } from '@/features/edit-times/date-time-fields';
import { formatReminderTime, parseReminderTime } from '@/features/notifications/notification-settings-model';
import { timeInput } from './ui';

// Retain the shared correction form's local h:mm AM/PM contract, including
// its validation of nonexistent wall times during daylight saving changes.
export function DateTimeFields({ label, dateValue, timeValue, disabled, onChangeDate, onChangeTime }: ComponentProps<typeof Fields>) {
  const time = parseReminderTime(timeValue);
  return <fieldset className="date-time" disabled={disabled}>
    <legend>{label}</legend>
    <label>Date<input type="date" value={dateValue} onChange={e => onChangeDate(e.target.value)} /></label>
    <label>Time<input type="time" value={time ? timeInput(time.hour * 60 + time.minute) : ''}
      onChange={e => {
        const [hour, minute] = e.target.value.split(':').map(Number);
        onChangeTime(e.target.value ? formatReminderTime(hour, minute) : '');
      }} /></label>
  </fieldset>;
}
