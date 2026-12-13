import type { SQLiteDatabase } from 'expo-sqlite';
import { migrateDatabase } from '@/db/migrations';

export async function initializeDemo(db: SQLiteDatabase) {
  await migrateDatabase(db);
  const now = new Date();
  // Calendar offsets preserve tray boundaries across daylight saving changes.
  const at = (day: number, hour = 0, minute = 0) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - 58 + day, hour, minute).getTime();

  await db.withTransactionAsync(async () => {
    await db.runAsync('INSERT INTO treatments (id, created_at) VALUES (1, ?)', at(0));
    await db.runAsync(
      `INSERT INTO treatment_plan_versions
        (treatment_id, total_trays, days_per_tray, daily_wear_goal_minutes, effective_at, created_at)
       VALUES (1, 24, 7, 1320, ?, ?)`, at(0), at(0));

    for (let tray = 1; tray <= 9; tray++) {
      const start = (tray - 1) * 7;
      await db.runAsync(
        `INSERT INTO tray_periods (id, treatment_id, tray_number, started_at, ended_at)
         VALUES (?, 1, ?, ?, ?)`, tray, tray, at(start), tray === 9 ? null : at(start + 7));

      const punches: (string | number)[] = [tray, 'IN', at(start)];
      for (let day = start; day < start + 7 && day <= 58; day++) {
        for (const [hour, minutes] of [[8, 22], [13, 33], [19, 42 + (day % 5) * 9]]) {
          const end = at(day, hour, minutes);
          if (end < now.getTime()) punches.push(tray, 'OUT', at(day, hour), tray, 'IN', end);
        }
      }
      if (tray < 9) punches.push(tray, 'OUT', at(start + 7));
      const values = Array(punches.length / 3).fill('(?, ?, ?)').join(',');
      await db.runAsync(
        'INSERT INTO wear_punches (tray_period_id, status, timestamp) VALUES ' + values, punches);
    }
  });
}
