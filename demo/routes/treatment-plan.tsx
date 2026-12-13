import { useRouter } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useState } from 'react';
import { Image } from 'react-native';
import { validateTreatmentPlan } from '@/features/treatment/treatment-plan-validation';
import { createTreatmentPlanVersion, getActiveTrayNumber, getCurrentTreatmentPlan } from '@/features/treatment/treatment-repository';
import { Row, useSample } from '../ui';

async function read(db: SQLiteDatabase) {
  const plan = await getCurrentTreatmentPlan(db);
  const tray = await getActiveTrayNumber(db);
  if (!plan || !tray) throw new Error('Missing plan');
  return { tray, totalTrays: plan.totalTrays, daysPerTray: plan.daysPerTray,
    prescribedHoursPerDay: plan.dailyWearGoalMinutes / 60 };
}

export default function Plan() {
  const router = useRouter();
  const { db, value, error, setError } = useSample(read);
  const [busy, setBusy] = useState(false);
  if (!value) return <p>{error || 'Loading…'}</p>;
  return <form className="form-page plan" onSubmit={async event => {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const result = validateTreatmentPlan({
      totalTrays: String(form.get('totalTrays')),
      daysPerTray: String(form.get('daysPerTray')),
      prescribedHoursPerDay: String(form.get('prescribedHoursPerDay')),
    }, value.tray);
    if (!result.success) return setError(Object.values(result.errors).join(' '));
    setBusy(true);
    try {
      await createTreatmentPlanVersion(db, result.data, Date.now());
      router.dismissTo('/tracker');
    } catch { setError('Could not save your plan.'); setBusy(false); }
  }}>
    <Image resizeMode="contain" source={require('../../assets/images/top-tray.png')}
      style={{ height: 139, alignSelf: 'center', width: '90%', margin: 'auto' }} />
    {([['totalTrays', 'Total trays'], ['daysPerTray', 'Days per tray'],
      ['prescribedHoursPerDay', 'Prescribed hours per day']] as const).map(([key, label]) =>
      <div key={key}>
        <h2><label htmlFor={key}>{label}</label></h2>
        <input id={key} name={key} defaultValue={value[key]} inputMode={key === 'prescribedHoursPerDay' ? 'decimal' : 'numeric'} />
      </div>)}
    {error && <p role="alert">{error}</p>}
    <div className="group save"><button className="primary" disabled={busy}>Save changes</button></div>
    <small>Update the plan prescribed for your current treatment.</small>
    <div className="group"><Row icon="clock" title="View Plan History" href="/treatment-plan-history" /></div>
    <Image resizeMode="contain" source={require('../../assets/images/bottom-tray.png')}
      style={{ height: 135, width: '90%', margin: 'auto' }} />
  </form>;
}
