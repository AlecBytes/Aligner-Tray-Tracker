export type DatabaseId = number;

export type WearStatus = 'IN' | 'OUT';

export type Treatment = {
  completedAt: number | null;
  createdAt: number;
  id: DatabaseId;
};

export type TreatmentPlanVersion = {
  createdAt: number;
  dailyWearGoalMinutes: number;
  daysPerTray: number;
  effectiveAt: number;
  id: DatabaseId;
  totalTrays: number;
  treatmentId: DatabaseId;
};

export type TrayPeriod = {
  endedAt: number | null;
  id: DatabaseId;
  startedAt: number;
  trayNumber: number;
  treatmentId: DatabaseId;
};

export type WearPunch = {
  id: DatabaseId;
  status: WearStatus;
  timestamp: number;
  trayPeriodId: DatabaseId;
};

export type Settings = {
  outReminderEnabled: boolean;
  outReminderMinutes: number;
  outPersistentReminderIntervalMinutes: number;
  trayChangeReminderEnabled: boolean;
  trayChangeOverdueReminderEnabled: boolean;
  strictModeEnabled: boolean;
  strictModeRepeatAlarmsEnabled: boolean;
  trayChangeReminderHour: number;
  trayChangeReminderMinute: number;
};
