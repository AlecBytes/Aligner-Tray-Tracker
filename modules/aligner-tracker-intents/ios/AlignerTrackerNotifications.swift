import Foundation
import UserNotifications

private let alignerReminderFingerprintKey = "alignerReminderFingerprint"
private let alignerReminderKindKey = "alignerReminderKind"
private let alignerMaximumPendingReminders = 64
private let alignerMaximumPendingOverdueReminders = 14

enum AlignerReminderKind: String, Sendable {
  case outTooLong = "out-too-long"
  case trayChange = "tray-change"
  case trayChangeOverdue = "tray-change-overdue"
}

struct AlignerReminder: Sendable {
  let body: String
  let fingerprint: String
  let kind: AlignerReminderKind
  let scheduledAt: Date
  var initialOUT = false
}

struct AlignerScheduledReminder: Sendable {
  let fingerprint: String?
  let identifier: String
  let kind: String?
}

struct AlignerReminderReconciliation: Sendable {
  let cancelIdentifiers: [String]
  let schedule: [AlignerReminder]
}

typealias AlignerNotificationReconciliationOperation = @Sendable (Date) async throws -> Void

actor AlignerTrackerNotificationCoordinator {
  static let shared = AlignerTrackerNotificationCoordinator()
  private var reconciliationTail: Task<Void, Never>?
  private let reconciliationOperation: AlignerNotificationReconciliationOperation

  init(reconciliationOperation: AlignerNotificationReconciliationOperation? = nil) {
    self.reconciliationOperation = reconciliationOperation ?? { now in
      try await Self.reconcileImmediately(now: now)
    }
  }

  func reconcile(now: Date? = nil) async throws {
    let predecessor = reconciliationTail
    let reconciliationOperation = reconciliationOperation
    let work = Task {
      if let predecessor {
        await predecessor.value
      }
      try await reconciliationOperation(now ?? Date())
    }
    reconciliationTail = Task {
      _ = await work.result
    }
    try await work.value
  }

  private static func reconcileImmediately(now: Date) async throws {
    let center = UNUserNotificationCenter.current()
    let authorization = await center.notificationSettings().authorizationStatus
    let canSchedule = authorization == .authorized
      || authorization == .provisional
      || authorization == .ephemeral
    let client = StrictModeAlarms.client
    let snapshot: AlignerNotificationSnapshot?
    do {
      snapshot = try AlignerTrackerStore.loadNotificationSnapshot()
    } catch AlignerTrackerStoreError.invalidTrackerState {
      if let client {
        _ = await StrictModeAlarms.reconcile(snapshot: nil, reminders: [], client: client)
      }
      throw AlignerTrackerStoreError.invalidTrackerState
    }
    let reminders = canSchedule || client != nil
      ? AlignerTrackerReminderPolicy.build(snapshot: snapshot, now: now)
      : []
    var delivery = StrictAlarmDelivery()
    if let client {
      delivery = await StrictModeAlarms.reconcile(
        snapshot: snapshot, reminders: reminders, client: client
      )
    }
    let desired = canSchedule ? delivery.ordinary(reminders) : []
    let pending = await center.pendingNotificationRequests()

    let reconciliation = AlignerTrackerReminderPolicy.plan(
      desired: desired,
      scheduled: pending.map {
        AlignerScheduledReminder(
          fingerprint: $0.content.userInfo[alignerReminderFingerprintKey] as? String,
          identifier: $0.identifier,
          kind: $0.content.userInfo[alignerReminderKindKey] as? String
        )
      }
    )

    if !reconciliation.cancelIdentifiers.isEmpty {
      center.removePendingNotificationRequests(
        withIdentifiers: reconciliation.cancelIdentifiers
      )
    }

    var failed = delivery.failed
    for reminder in reconciliation.schedule {
      let content = UNMutableNotificationContent()
      content.title = "Aligner Tracker"
      content.body = reminder.body
      content.sound = .default
      content.userInfo = [
        alignerReminderFingerprintKey: reminder.fingerprint,
        alignerReminderKindKey: reminder.kind.rawValue,
      ]

      var triggerCalendar = Calendar.current
      if reminder.kind == .trayChangeOverdue {
        // Pin this one-off request to the calculated instant, including the first
        // repeated hour. The next reconciliation rebuilds it for any new timezone.
        triggerCalendar = Calendar(identifier: .gregorian)
        triggerCalendar.timeZone = TimeZone(secondsFromGMT: 0)!
      }
      var triggerComponents = triggerCalendar.dateComponents(
        [.year, .month, .day, .hour, .minute, .second],
        from: reminder.scheduledAt
      )
      if reminder.kind == .trayChangeOverdue {
        triggerComponents.timeZone = triggerCalendar.timeZone
      }
      let request = UNNotificationRequest(
        identifier: identifier(for: reminder),
        content: content,
        trigger: UNCalendarNotificationTrigger(
          dateMatching: triggerComponents,
          repeats: false
        )
      )
      // One rejected request must not prevent delivery of the remaining series.
      do { try await center.add(request) }
      catch { failed = true }
    }
    if failed { throw ReminderError.updateFailed }
  }

  private enum ReminderError: Error { case updateFailed }

  private static func identifier(for reminder: AlignerReminder) -> String {
    switch reminder.kind {
    case .trayChange:
      return "aligner-tracker-tray-change"
    case .trayChangeOverdue:
      return "aligner-tracker-tray-change-overdue-\(reminder.fingerprint)"
    case .outTooLong:
      return "aligner-tracker-out-too-long-\(reminder.fingerprint)"
    }
  }
}

enum AlignerTrackerReminderPolicy {
  static func outDeadline(_ snapshot: AlignerNotificationSnapshot) -> Date {
    Date(timeIntervalSince1970: Double(snapshot.latestPunch.timestamp) / 1_000)
      .addingTimeInterval(TimeInterval(snapshot.settings.outReminderMinutes * 60))
  }

  static func persistentInterval(_ snapshot: AlignerNotificationSnapshot) -> TimeInterval {
    TimeInterval(snapshot.settings.outPersistentReminderIntervalMinutes * 60)
  }

  static func build(
    snapshot: AlignerNotificationSnapshot?,
    now: Date,
    calendar: Calendar = .current
  ) -> [AlignerReminder] {
    guard let snapshot else {
      return []
    }

    var reminders: [AlignerReminder] = []
    let trayStart = Date(timeIntervalSince1970: Double(snapshot.trayStartedAt) / 1_000)
    let nextTrayNumber = snapshot.currentTrayNumber + 1

    if snapshot.settings.trayChangeReminderEnabled,
       nextTrayNumber <= snapshot.totalTrays,
       let trayChangeDay = calendar.date(
         byAdding: .day,
         value: snapshot.daysPerTray,
         to: trayStart
       ),
       let trayChangeAt = calendar.date(
         bySettingHour: snapshot.settings.trayChangeReminderHour,
         minute: snapshot.settings.trayChangeReminderMinute,
         second: 0,
         of: trayChangeDay
       ),
       trayChangeAt > now {
      reminders.append(
        AlignerReminder(
          body: "You are scheduled to change to Tray \(nextTrayNumber) today.",
          fingerprint: fingerprint(
            kind: .trayChange,
            scheduledAt: trayChangeAt,
            subject: Int64(nextTrayNumber)
          ),
          kind: .trayChange,
          scheduledAt: trayChangeAt
        )
      )
    }

    if snapshot.settings.trayChangeReminderEnabled,
       snapshot.settings.trayChangeOverdueReminderEnabled,
       nextTrayNumber <= snapshot.totalTrays,
       let dueDay = calendar.date(byAdding: .day, value: snapshot.daysPerTray, to: trayStart) {
      let elapsedDays = calendar.dateComponents(
        [.day], from: calendar.startOfDay(for: dueDay), to: calendar.startOfDay(for: now)
      ).day ?? 0
      var firstDay = max(1, elapsedDays)
      func overdueTime(_ days: Int) -> Date? {
        guard let day = calendar.date(byAdding: .day, value: days, to: dueDay) else {
          return nil
        }
        return calendar.date(
          bySettingHour: snapshot.settings.trayChangeReminderHour,
          minute: snapshot.settings.trayChangeReminderMinute,
          second: 0,
          of: day,
          matchingPolicy: .nextTimePreservingSmallerComponents,
          repeatedTimePolicy: .first
        )
      }
      if let firstTime = overdueTime(firstDay), firstTime <= now {
        firstDay += 1
      }
      for index in 0..<alignerMaximumPendingOverdueReminders {
        let days = firstDay + index
        guard let scheduledAt = overdueTime(days) else { continue }
        let timestamp = Int64((scheduledAt.timeIntervalSince1970 * 1_000).rounded())
        let unit = days == 1 ? "day" : "days"
        reminders.append(AlignerReminder(
          body: "Your change to Tray \(nextTrayNumber) is \(days) \(unit) overdue.",
          fingerprint: "tray-change-overdue:\(timestamp):\(snapshot.trayPeriodId):\(nextTrayNumber):\(days)",
          kind: .trayChangeOverdue,
          scheduledAt: scheduledAt
        ))
      }
    }

    if snapshot.settings.outReminderEnabled,
       snapshot.latestPunch.status == .outTrays {
      let initialReminderAt = outDeadline(snapshot)
      let persistentInterval = Self.persistentInterval(snapshot)
      let firstReminderAt: Date
      if initialReminderAt > now {
        firstReminderAt = initialReminderAt
      } else {
        let elapsed = now.timeIntervalSince(initialReminderAt)
        let intervalsElapsed = floor(elapsed / persistentInterval) + 1
        firstReminderAt = initialReminderAt.addingTimeInterval(
          intervalsElapsed * persistentInterval
        )
      }

      let availableSlots = alignerMaximumPendingReminders - reminders.count
      for index in 0..<availableSlots {
        let scheduledAt = firstReminderAt.addingTimeInterval(
          TimeInterval(index) * persistentInterval
        )
        let isInitialReminder = scheduledAt == initialReminderAt
        reminders.append(
          AlignerReminder(
            body: isInitialReminder
              ? "Your trays have been out for \(snapshot.settings.outReminderMinutes) minutes."
              : "Your trays are still out. Put them back in.",
            fingerprint: fingerprint(
              kind: .outTooLong,
              scheduledAt: scheduledAt,
              subject: snapshot.trayPeriodId
            ),
            kind: .outTooLong,
            scheduledAt: scheduledAt,
            initialOUT: isInitialReminder
          )
        )
      }
    }

    return reminders
  }

  static func plan(
    desired: [AlignerReminder],
    scheduled: [AlignerScheduledReminder]
  ) -> AlignerReminderReconciliation {
    let desiredByFingerprint = Dictionary(
      uniqueKeysWithValues: desired.map { ($0.fingerprint, $0) }
    )
    var keptFingerprints = Set<String>()
    var cancelIdentifiers: [String] = []

    for reminder in scheduled {
      guard let kind = reminder.kind,
            AlignerReminderKind(rawValue: kind) != nil else {
        continue
      }

      if let fingerprint = reminder.fingerprint,
         desiredByFingerprint[fingerprint] != nil,
         !keptFingerprints.contains(fingerprint) {
        keptFingerprints.insert(fingerprint)
      } else {
        cancelIdentifiers.append(reminder.identifier)
      }
    }

    return AlignerReminderReconciliation(
      cancelIdentifiers: cancelIdentifiers,
      schedule: desired.filter { !keptFingerprints.contains($0.fingerprint) }
    )
  }

  private static func fingerprint(
    kind: AlignerReminderKind,
    scheduledAt: Date,
    subject: Int64
  ) -> String {
    let timestamp = Int64((scheduledAt.timeIntervalSince1970 * 1_000).rounded())
    return "\(kind.rawValue):\(timestamp):\(subject)"
  }
}
