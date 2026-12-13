import type { SQLiteDatabase } from 'expo-sqlite';
import { DATABASE_VERSION } from '@/db/migrations';
import { initializeDemo } from './seed';

const { DatabaseSync } = jest.requireActual('node:sqlite') as {
  DatabaseSync: new (path: string) => {
    exec(sql: string): void;
    close(): void;
    prepare(sql: string): {
      run(...args: unknown[]): unknown;
      all(...args: unknown[]): unknown[];
      get(): unknown;
    };
  };
};

test.each(['2026-03-08T00:00:00', '2026-11-03T13:15:00'])(
  'demo migrates a blank database and seeds consistent local days at %s',
  async (date) => {
    const now = new Date(date);
    jest.useFakeTimers({ now });
    const sqlite = new DatabaseSync(':memory:');
    try {
      const db = {
        execAsync: async (sql: string) => sqlite.exec(sql),
        getFirstAsync: async (sql: string) => sqlite.prepare(sql).get() ?? null,
        runAsync: async (sql: string, ...args: unknown[]) =>
          sqlite.prepare(sql).run(...args.flat()),
        withTransactionAsync: async (task: () => Promise<void>) => {
          sqlite.exec('BEGIN');
          try {
            await task();
            sqlite.exec('COMMIT');
          } catch (error) {
            sqlite.exec('ROLLBACK');
            throw error;
          }
        },
      } as unknown as SQLiteDatabase;
      await initializeDemo(db);
      expect(sqlite.prepare('PRAGMA user_version').get()).toEqual({ user_version: DATABASE_VERSION });
      expect(sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      const start = new Date(now);
      start.setDate(start.getDate() - 2);
      start.setHours(0, 0, 0, 0);
      expect(sqlite.prepare('SELECT tray_number, started_at FROM tray_periods WHERE ended_at IS NULL').all())
        .toEqual([{ tray_number: 9, started_at: start.getTime() }]);
      expect(sqlite.prepare('SELECT COUNT(*) AS n FROM tray_periods').get()).toEqual({ n: 9 });
      expect(sqlite.prepare(`
        SELECT * FROM wear_punches p JOIN tray_periods t ON t.id = p.tray_period_id
        WHERE p.timestamp < t.started_at OR p.timestamp > t.ended_at OR p.timestamp > ?
      `).all(now.getTime())).toEqual([]);
      expect(sqlite.prepare('SELECT status FROM wear_punches ORDER BY timestamp DESC LIMIT 1').get())
        .toEqual({ status: 'IN' });
    } finally {
      sqlite.close();
      jest.useRealTimers();
    }
  },
);
