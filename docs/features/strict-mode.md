# Strict Mode — Phase 1

## Status and goal

Approved for planning and implementation as a post-1.0 enhancement. Strict Mode is an optional, free upgrade to active-treatment OUT reminders that makes them harder to miss. It does not add friction to recording wear or delay the initial release.

Phase 1 is the only authorized implementation scope. Screen Time app restrictions, app selection, Family Controls entitlement requests, and any associated Pro entitlement are deferred pending a separate product decision. Do not implement dismissal challenges, QR codes, math problems, photo verification, phone lockdown, or any work for later phases.

## Settings

Extend the existing Notifications screen's OUT Reminder section using the existing native SwiftUI controls and save flow:

- Strict Mode (default off): use a system alarm for the first eligible OUT reminder.
- Repeat alarms (default off): when Strict Mode is on, use system alarms for subsequent eligible persistent reminders as well.
- Retain the existing Remind me after and Persistent reminder interval settings (defaults 45 and 5 minutes, respectively); do not introduce separate timing controls.
- If OUT reminders are disabled, disable Strict Mode controls, cancel related alarms, and retain the saved preferences. If Strict Mode is off, disable its repeat-alarm control, retain its preference, and restore ordinary notifications.
- Explain that system alarms may sound during Silent Mode and Focus, and can be stopped using iOS controls. Show actual alarm authorization/availability separately from notification permission; never imply that a saved preference means an alarm is scheduled.
- Request AlarmKit authorization only when the user explicitly enables/saves Strict Mode on a supported device, not at app startup. Provide an appropriate way to manage denied permissions. Preserve preferences without repeatedly prompting.
- On iOS versions before 26 and other unsupported platforms, retain the existing standard reminders. Show a concise requirement if the settings are exposed; never raise the existing minimum iOS version.

Strict Mode and repeat alarms are free; no sign-in, RevenueCat, or new purchase required.

## Reminder behavior

The existing timestamp-based OUT notification policy remains authoritative for due times:

- First occurrence = latest committed OUT timestamp + configured OUT reminder duration.
- Persistent occurrences = that deadline + integer multiples of the existing persistent interval, while the state is OUT.
- When Strict Mode is off, keep existing behavior unchanged.
- When Strict Mode is on and authorized, replace the first eligible occurrence at the original deadline with a one-time AlarmKit alarm. Subsequent occurrences remain normal local notifications by default.
- With Repeat alarms enabled, replace up to the next **three** eligible future OUT occurrences per reconciliation with one-time AlarmKit alarms (including the initial alarm, if still future). Keep later occurrences as ordinary notifications in the existing bounded series. Replenish on the same reconciliation events as normal reminders; never promise unlimited repeat alarms while the app remains closed. Describe the bounded behavior in the setting's help copy.
- If the first deadline was missed, do not trigger an immediate catch-up alarm or reclassify a later persistent occurrence as the original first alarm. Repeat alarms, when enabled, may begin at the next future persistent occurrence. Use the original OUT timestamp; do not reset the timer when settings change.
- Only suppress the ordinary notification for an occurrence once its matching system alarm has been scheduled successfully. If authorization, OS availability, or the alarm limit/scheduling operation prevents an alarm, keep the standard reminder when notification permission permits. Never send both for the same occurrence in the steady state.
- Use clear alarm copy such as “Time to put your aligners back in.” System-provided Stop dismisses the current alarm only; it must not record IN, cancel future persistent reminders, change the OUT timestamp, or require a challenge. If a secondary action is offered, label it “Open Tracker” and route to the tracker; do not record IN from dismissal.
- The normal IN control remains one tap. After an IN commit, stop any currently sounding app-owned OUT alarm and cancel all remaining OUT alarms and ordinary OUT reminders. Disabling Strict Mode stops/cancels its alarms and reconciles ordinary reminders; disabling OUT reminders cancels both types. No explicit emergency override flow is needed because users can stop an alarm or disable the feature.
- No change to tray-change, overdue tray-change, or Retainer Mode notifications. Cancel Strict Mode alarms on entering Retainer Mode, ending active treatment, or when no valid active OUT session exists.

Example: OUT at 12:00, deadline at 12:45, interval 5 minutes. With Strict Mode on and repeat off, 12:45 is an alarm; 12:50 and later are ordinary notifications. With repeat on, the next up to three scheduled occurrences are alarms and subsequent ones remain ordinary reminders. Marking IN at 12:53 clears all remaining OUT reminders and stops an active alarm.

## Architecture and persistence

- Preserve SQLite as source of truth. Extend the existing notification settings schema and repository with two default-false booleans (suggested names `strictModeEnabled`, `strictModeRepeatAlarmsEnabled`). Use a forward migration, update native schema compatibility, and retain old settings. Update logical backups and validation using the existing settings-extension pattern: omitted fields restore false, present values must be valid booleans. OS grants and scheduled alarm IDs are device-local; never restore them from backup.
- Integrate with the existing serialized Swift `AlignerTrackerNotificationCoordinator` in `modules/aligner-tracker-intents/ios/AlignerTrackerNotifications.swift` and existing notification policy rather than adding an independent timer or scheduler. Preserve the existing Expo notification fallback elsewhere. Keep ordinary timing and Swift/TypeScript policy fixtures aligned; platform-specific delivery selection must not alter shared due times.
- Runtime-guard AlarmKit for iOS 26+. Add `NSAlarmKitUsageDescription` via the existing Expo/native configuration, describing overdue aligner alarms. Use a native build with the required SDK. Prefer the existing local native module and system-provided alarm UI; add no third-party dependency or custom widget unless a proven platform requirement demands it. Explicitly explain any unavoidable native build additions.
- Track only app-owned alarms using durable identifiers tied to the current OUT session and occurrence. Match existing alarm state with desired future occurrences; keep matching alarms, remove stale ones, and avoid duplicates across rapid state changes or process restart. A completed/dismissed occurrence must not be recreated. Respect AlarmKit's own capacity and the existing 64-request ordinary-notification budget; do not assume the two capacities are identical.
- Reconcile after relevant committed mutations, including IN/OUT, undo/redo, punch corrections, tray change, treatment changes/retainer entry, notification settings, restore/reset and startup/resume. If a native Siri/watch path changes wear status, it must use the same reconciliation when those features are enabled. Check latest committed state at execution time; do not act on stale queued data. Stop/cancel pending and alerting alarms on invalidation without holding the foreground tracker visual-response path open.
- A scheduling, cancellation, or authorization failure must not undo a wear punch or prevent tracking. Surface a concise reminder warning; retry on a relevant reconciliation event. Preserve normal fallback where possible and verify failure paths do not leave stale active alarms. No network, cloud infrastructure, background polling, repeating background timers, or auth.

## Native build and release scope

Only explicit `development` and `preview` values of `APP_VARIANT` enable the native Strict Mode flag and add `NSAlarmKitUsageDescription`. Production, unknown and unset variants disable the feature, including after restoring enabled preferences. The local module uses fixed system alarms with the standard Stop action. The minimum iOS version remains 16.4. No widget, entitlement or third-party package is required.

Rebuild with the iOS 26 SDK. The iOS update runtime uses the app version with a `-db9` suffix so older binaries cannot receive the schema 9 migration through EAS Update. The Android runtime and the marketing version are unchanged.

### Outstanding native verification

These checks require a new build. Record the build, OS version and device with the results before release.

- [ ] Build the app and run the local module's XCTest target on macOS, including `StrictModeAlarmTests`, store compatibility, shared policy fixtures and serialized reconciliation. Test upgrade from schema 8 before and after the first launch.
- [ ] On iOS 26+, test the physical-device delivery and permission matrix below. Compare actual firing times with the original OUT deadline. Stop one alert and verify unchanged wear history and future reminders.
- [ ] Separately verify cancellation of both ringing and pending alarms for every invalidation below, including rapid changes, restart, Siri and Watch when enabled. Confirm one-tap IN remains responsive and check for duplicates after resume.
- [ ] Test ordinary reminders on an older supported iPhone. Inspect a production build for hidden controls, no alarm permission prompt and ordinary delivery after restoring enabled preferences.

## Validation and release gates

- Existing users, older backups and new installs default off; standard behavior and persistent cadence unchanged.
- Both settings persist, disabled controls retain their preferences, and denied/unsupported permissions fall back without blocking tracking.
- Strict Mode first alarm uses the existing deadline; repeat option uses the existing cadence and bounded three-future-alarm policy. No immediate catch-up, duplicate ordinary notification, or re-arming of dismissed occurrences. Verify fallback on partial alarm scheduling failure, including capacity error.
- Validate cancellation of pending and sounding alarms after IN, strict off, OUT reminders off, corrections/undo/redo, tray changes, treatment exit, reset/restore, and rapid toggles. No stale alarm can alter wear history.
- Verify that disabling Strict Mode while OUT restores only the appropriate future ordinary reminders, and tray-change/retainer notifications remain untouched.
- Test with existing policy, repository, UI and native test infrastructure; run `npm run validate` and relevant native policy/XCTest checks.
- Before release, run a rebuilt iOS 26+ physical-device test with the app foregrounded/backgrounded/terminated, phone locked, Silent Mode and Focus enabled, notification permission and alarm permission independently granted/denied/revoked, alarm stopped via system UI, and returning IN before/after expiration. Test older-iOS fallback. Report unverified native/device behavior explicitly; simulations do not establish device delivery.
- Verify any release flag/configuration keeps Strict Mode out of the initial 1.0 release if that release is still pending.

## References

- [Notification Settings](notification-settings.md)
- [Paid access](paid-access.md)
- [Retainer Mode](retainer-mode.md)
- [Apple: AlarmKit scheduling](https://developer.apple.com/documentation/alarmkit/scheduling-an-alarm-with-alarmkit)
- [Apple: AlarmManager](https://developer.apple.com/documentation/alarmkit/alarmmanager)
- [Apple: usage description](https://developer.apple.com/documentation/bundleresources/information-property-list/nsalarmkitusagedescription)
