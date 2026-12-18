import CryptoKit
import Foundation
#if canImport(AlarmKit)
import AlarmKit
import SwiftUI
#endif

struct StrictAlarm: Sendable {
  let id: UUID
  let date: Date?
  let alerting: Bool
}

protocol StrictAlarmClient: Sendable {
  var authorized: Bool { get }
  func alarms() throws -> [StrictAlarm]
  func schedule(id: UUID, date: Date) async throws
  func stop(id: UUID) throws
  func cancel(id: UUID) throws
}

struct StrictAlarmDelivery {
  var covered = Set<Date>()
  var failed = false

  func ordinary(_ reminders: [AlignerReminder]) -> [AlignerReminder] {
    guard !covered.isEmpty else { return reminders }
    return reminders.filter { $0.kind != .outTooLong || !covered.contains($0.scheduledAt) }
  }
}

enum StrictModeAlarms {
  private static var enabled: Bool {
    Bundle.main.object(forInfoDictionaryKey: "AlignerTrackerStrictModeEnabled") as? Bool == true
      && Bundle.main.object(forInfoDictionaryKey: "NSAlarmKitUsageDescription") != nil
  }

  static func permission(request: Bool) async -> String {
    guard enabled else { return "disabled" }
    #if canImport(AlarmKit)
    if #available(iOS 26.0, *) {
      let manager = AlarmManager.shared
      var state = manager.authorizationState
      if request && state == .notDetermined {
        do { state = try await manager.requestAuthorization() }
        catch { return "unavailable" }
      }
      switch state {
      case .authorized: return "granted"
      case .denied: return "denied"
      case .notDetermined: return "undetermined"
      @unknown default: return "unavailable"
      }
    }
    #endif
    return "unsupported"
  }

  static var client: (any StrictAlarmClient)? {
    #if canImport(AlarmKit)
    if enabled, #available(iOS 26.0, *),
       AlarmManager.shared.authorizationState != .notDetermined {
      return SystemAlarmClient()
    }
    #endif
    return nil
  }

  private static let maximumFutureAlarms = 3
  // A stable namespace allows discovery after a crash without a second database.
  private static let namespace = "A17E0A17-"

  static func identifier(_ snapshot: AlignerNotificationSnapshot, _ date: Date) -> UUID {
    let punch = snapshot.latestPunch
    let key = "\(snapshot.trayPeriodId):\(punch.id):\(punch.timestamp):\(Int64(date.timeIntervalSince1970.rounded()))"
    let b = Array(SHA256.hash(data: Data(key.utf8)))
    return UUID(uuid: (0xa1, 0x7e, 0x0a, 0x17, b[0], b[1], b[2], b[3],
                       b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11]))
  }

  private static func isCurrentOccurrence(_ date: Date, _ session: AlignerNotificationSnapshot) -> Bool {
    let offset = date.timeIntervalSince(AlignerTrackerReminderPolicy.outDeadline(session)).rounded()
    if offset == 0 { return true }
    let interval = AlignerTrackerReminderPolicy.persistentInterval(session)
    return session.settings.strictModeRepeatAlarmsEnabled && offset > 0
      && offset.truncatingRemainder(dividingBy: interval) == 0
  }

  static func reconcile(
    snapshot: AlignerNotificationSnapshot?,
    reminders: [AlignerReminder],
    client: any StrictAlarmClient,
    clock: () -> Date = { Date() }
  ) async -> StrictAlarmDelivery {
    var delivery = StrictAlarmDelivery()
    let session = snapshot.flatMap {
      $0.settings.strictModeEnabled && $0.settings.outReminderEnabled &&
        $0.latestPunch.status == .outTrays && client.authorized ? $0 : nil
    }
    var targets: [(id: UUID, date: Date)] = []
    if let session {
      let repeatAlarms = session.settings.strictModeRepeatAlarmsEnabled
      for item in reminders where item.kind == .outTooLong && (repeatAlarms || item.initialOUT) {
        targets.append((identifier(session, item.scheduledAt), item.scheduledAt))
        if targets.count == maximumFutureAlarms { break }
      }
    }

    let existing: [StrictAlarm]
    do { existing = try client.alarms() }
    catch { return StrictAlarmDelivery(failed: true) }

    var remainingSlots = maximumFutureAlarms
    for alarm in existing where alarm.id.uuidString.hasPrefix(namespace) {
      if let match = targets.first(where: { $0.id == alarm.id }) {
        remainingSlots -= 1
        delivery.covered.insert(match.date)
        continue
      }
      // Foregrounding while ringing must not silence the current session.
      if alarm.alerting, let session, let date = alarm.date,
         identifier(session, date) == alarm.id, isCurrentOccurrence(date, session) {
        continue
      }
      do {
        if alarm.alerting {
          do { try client.stop(id: alarm.id) }
          catch { try client.cancel(id: alarm.id) }
        } else {
          try client.cancel(id: alarm.id)
        }
      } catch {
        delivery.failed = true
        // Re-check after a race with delivery. Only a confirmed, still pending
        // alarm can replace an ordinary reminder. Count it against the bound.
        do {
          if let current = try client.alarms().first(where: { $0.id == alarm.id }) {
            if current.alerting {
              try client.stop(id: current.id)
            } else {
              remainingSlots -= 1
              if let date = current.date { delivery.covered.insert(date) }
            }
          }
        } catch {
          remainingSlots = 0
        }
      }
    }

    for target in targets where !delivery.covered.contains(target.date) && target.date > clock() {
      guard remainingSlots > 0 else { break }
      do {
        try await client.schedule(id: target.id, date: target.date)
        remainingSlots -= 1
        delivery.covered.insert(target.date)
      } catch {
        // Leave this occurrence in the ordinary series, including on capacity errors.
        delivery.failed = true
      }
    }
    return delivery
  }
}

#if canImport(AlarmKit)
@available(iOS 26.0, *)
private struct OUTAlarmMetadata: AlarmMetadata {}

@available(iOS 26.0, *)
private struct SystemAlarmClient: StrictAlarmClient {
  var authorized: Bool { AlarmManager.shared.authorizationState == .authorized }

  func alarms() throws -> [StrictAlarm] {
    try AlarmManager.shared.alarms.map { alarm in
      var date: Date?
      if case .fixed(let scheduled)? = alarm.schedule { date = scheduled }
      return StrictAlarm(id: alarm.id, date: date, alerting: alarm.state == .alerting)
    }
  }

  func schedule(id: UUID, date: Date) async throws {
    let alert = AlarmPresentation.Alert(
      title: "Time to put your aligners back in.",
      stopButton: AlarmButton(text: "Stop", textColor: .white, systemImageName: "stop.fill")
    )
    let attributes = AlarmAttributes(
      presentation: AlarmPresentation(alert: alert),
      metadata: OUTAlarmMetadata(),
      tintColor: .blue
    )
    _ = try await AlarmManager.shared.schedule(
      id: id, configuration: .alarm(schedule: .fixed(date), attributes: attributes)
    )
  }

  func stop(id: UUID) throws { try AlarmManager.shared.stop(id: id) }
  func cancel(id: UUID) throws { try AlarmManager.shared.cancel(id: id) }
}
#endif
