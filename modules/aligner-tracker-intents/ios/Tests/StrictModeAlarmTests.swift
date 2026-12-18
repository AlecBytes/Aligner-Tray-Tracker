import XCTest
@testable import AlignerTrackerIntents

// Mutated only by the serial reconciliation under test.
private final class TestAlarms: StrictAlarmClient, @unchecked Sendable {
  enum Failure: Error { case capacity, cancellation }
  var authorized = true
  var pending: [StrictAlarm] = []
  var scheduled: [Date] = []
  var stopped: [UUID] = []
  var failAt: Date?
  var failCancellation = false

  func alarms() throws -> [StrictAlarm] { pending }

  func schedule(id: UUID, date: Date) async throws {
    if date == failAt { throw Failure.capacity }
    scheduled.append(date)
    pending.append(StrictAlarm(id: id, date: date, alerting: false))
  }

  func cancel(id: UUID) throws {
    if failCancellation { throw Failure.cancellation }
    pending.removeAll { $0.id == id }
  }

  func stop(id: UUID) throws {
    guard pending.contains(where: { $0.id == id && $0.alerting }) else {
      throw Failure.cancellation
    }
    stopped.append(id)
    pending.removeAll { $0.id == id }
  }
}

final class StrictModeAlarmTests: XCTestCase {
  private func minute(_ value: Int) -> Date { Date(timeIntervalSince1970: Double(value * 60)) }

  private func snapshot(
    status: AlignerWearStatus = .outTrays, strict: Bool = true,
    repeats: Bool = true, enabled: Bool = true, timestamp: Int64 = 0, tray: Int64 = 1
  ) -> AlignerNotificationSnapshot {
    AlignerNotificationSnapshot(
      currentTrayNumber: 1, daysPerTray: 7,
      latestPunch: AlignerWearPunch(id: 1, status: status, timestamp: timestamp),
      settings: AlignerNotificationSettings(
        outReminderEnabled: enabled, outReminderMinutes: 45,
        outPersistentReminderIntervalMinutes: 5, trayChangeReminderEnabled: true,
        trayChangeReminderHour: 9, trayChangeReminderMinute: 0,
        trayChangeOverdueReminderEnabled: true, strictModeEnabled: strict,
        strictModeRepeatAlarmsEnabled: repeats
      ),
      totalTrays: 10, trayPeriodId: tray, trayStartedAt: 0
    )
  }

  @discardableResult
  private func refresh(
    _ client: TestAlarms, _ snapshot: AlignerNotificationSnapshot?, at minutes: Int = 1
  ) async -> StrictAlarmDelivery {
    let now = minute(minutes)
    let reminders = AlignerTrackerReminderPolicy.build(snapshot: snapshot, now: now)
    return await StrictModeAlarms.reconcile(
      snapshot: snapshot, reminders: reminders, client: client, clock: { now }
    )
  }

  func testFirstOnlyAndMissedDeadline() async {
    let client = TestAlarms()
    let first = snapshot(repeats: false)
    await refresh(client, first)
    XCTAssertEqual(client.scheduled, [minute(45)])
    client.pending.removeAll() // System Stop
    await refresh(client, first, at: 45)
    XCTAssertEqual(client.scheduled, [minute(45)])
    await refresh(client, snapshot(), at: 52)
    XCTAssertEqual(client.scheduled, [45, 55, 60, 65].map(minute))
    await refresh(client, snapshot(), at: 53)
    XCTAssertEqual(client.scheduled.count, 4)
  }

  func testPartialCapacityFailureAndRecoveryPreserveOrdinarySeries() async {
    let client = TestAlarms()
    client.failAt = minute(50)
    let state = snapshot()
    let policy = AlignerTrackerReminderPolicy.build(snapshot: state, now: minute(1))
    let result = await refresh(client, state)
    XCTAssertTrue(result.failed)
    XCTAssertEqual(client.scheduled, [45, 55].map(minute))
    let ordinary = result.ordinary(policy)
    XCTAssertEqual(ordinary.count, 62)
    XCTAssertEqual(ordinary.filter { $0.kind == .outTooLong }.prefix(2).map(\.scheduledAt), [50, 60].map(minute))
    XCTAssertEqual(ordinary.filter { $0.kind != .outTooLong }.count, 15)
    client.failAt = nil
    await refresh(client, state)
    XCTAssertEqual(client.scheduled, [45, 55, 50].map(minute))
    client.authorized = false
    let denied = await refresh(client, state)
    XCTAssertEqual(denied.ordinary(policy).count, 64)
    XCTAssertTrue(client.pending.isEmpty)
  }

  func testInvalidationStopsRingingAndCancelsOnlyOwnedAlarms() async throws {
    let invalidations: [AlignerNotificationSnapshot?] = [
      snapshot(status: .inTrays), snapshot(strict: false), snapshot(enabled: false), nil,
      snapshot(timestamp: 60_000), snapshot(tray: 2),
    ]
    for state in invalidations {
      let client = TestAlarms()
      await refresh(client, snapshot())
      let oldIDs = Set(client.pending.map(\.id))
      let first = try XCTUnwrap(client.pending.first)
      client.pending[0] = StrictAlarm(id: first.id, date: first.date, alerting: true)
      let unrelated = UUID()
      client.pending.append(StrictAlarm(id: unrelated, date: nil, alerting: false))
      await refresh(client, snapshot(), at: 46)
      XCTAssertTrue(client.stopped.isEmpty)
      await refresh(client, state, at: 46)
      XCTAssertEqual(client.stopped, [first.id])
      XCTAssertTrue(oldIDs.isDisjoint(with: client.pending.map(\.id)))
      XCTAssertTrue(client.pending.contains { $0.id == unrelated })
    }
  }

  func testTurningOffRepeatsStopsAnAlertingRepeat() async throws {
    let client = TestAlarms()
    await refresh(client, snapshot(), at: 46)
    let first = try XCTUnwrap(client.pending.first)
    client.pending[0] = StrictAlarm(id: first.id, date: first.date, alerting: true)
    await refresh(client, snapshot(repeats: false), at: 51)
    XCTAssertEqual(client.stopped, [first.id])
    XCTAssertTrue(client.pending.isEmpty)
  }

  func testFailedCancellationDoesNotDoubleTheAlarmBatchAfterCorrection() async {
    let client = TestAlarms()
    await refresh(client, snapshot())
    client.failCancellation = true
    let corrected = snapshot(timestamp: 60_000)
    let result = await refresh(client, corrected)
    XCTAssertTrue(result.failed)
    XCTAssertEqual(client.pending.count, 3)
    let policy = AlignerTrackerReminderPolicy.build(snapshot: corrected, now: minute(1))
    XCTAssertEqual(result.ordinary(policy).count, policy.count)
    client.failCancellation = false
    await refresh(client, corrected)
    XCTAssertEqual(client.pending.compactMap(\.date), [46, 51, 56].map(minute))
  }

  func testFailedCancellationRetriesWithoutDuplicatingReminders() async {
    let client = TestAlarms()
    await refresh(client, snapshot())
    client.failCancellation = true
    let disabled = snapshot(strict: false)
    let failed = await refresh(client, disabled)
    XCTAssertTrue(failed.failed)
    XCTAssertEqual(failed.covered.count, 3)
    client.failCancellation = false
    let restored = await refresh(client, disabled, at: 46)
    XCTAssertTrue(client.pending.isEmpty)
    let policy = AlignerTrackerReminderPolicy.build(snapshot: disabled, now: minute(46))
    XCTAssertEqual(restored.ordinary(policy).first { $0.kind == .outTooLong }?.scheduledAt, minute(50))
  }
}
