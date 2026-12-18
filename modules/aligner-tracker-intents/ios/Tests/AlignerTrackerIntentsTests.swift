import ExpoSQLite
import XCTest
@testable import AlignerTrackerIntents

private enum WatchBridgeTestError: Error {
  case notificationFailure
}

final class AlignerTrackerStoreTests: XCTestCase {
  func testRetainerModeRejectsNativeWritesAndClearsWatchTrayState() async throws {
    let url = try makeDatabase(databaseVersion: 8, initialStatus: "OUT")
    var database: OpaquePointer?
    XCTAssertEqual(exsqlite3_open(url.path, &database), SQLITE_OK)
    defer { exsqlite3_close(database) }
    try execute("""
      UPDATE tray_periods SET ended_at = 1500;
      UPDATE treatments SET completed_at = 1500;
      INSERT INTO retainer_periods VALUES (1, 1, 1500, NULL);
      """, database: database)
    let result = try AlignerTrackerStore.ensureWearStatus(.inTrays, timestamp: 2000, databaseURL: url)
    guard case .retainerMode = result else { return XCTFail("Retainer mode must reject aligner commands") }
    XCTAssertEqual(try punchCount(url), 1)
    let snapshot = try AlignerTrackerWatchBridge.currentSnapshotPayload(databaseURL: url)
    XCTAssertEqual(snapshot["kind"] as? String, "retainer-mode")
    XCTAssertNil(snapshot["currentTrayNumber"])
    let intent = try await AlignerTrackerIntentBridge.ensureWearStatus("IN", timestamp: 2000, databaseURL: url)
    guard case .retainerMode = intent.outcome else { return XCTFail("Siri must explain retainer mode") }
  }

  func testExpoConnectionSeesNativeCommitsAndNativeSeesExpoCommits() throws {
    let url = try makeDatabase(initialStatus: "OUT")
    var reader: OpaquePointer?
    XCTAssertEqual(exsqlite3_open(url.path, &reader), SQLITE_OK)
    defer { exsqlite3_close(reader) }

    func latestStatus() throws -> String {
      var statement: OpaquePointer?
      XCTAssertEqual(exsqlite3_prepare_v2(reader,
        "SELECT status FROM wear_punches ORDER BY timestamp DESC, id DESC LIMIT 1",
        -1, &statement, nil), SQLITE_OK)
      defer { exsqlite3_finalize(statement) }
      XCTAssertEqual(exsqlite3_step(statement), SQLITE_ROW)
      return String(cString: try XCTUnwrap(exsqlite3_column_text(statement, 0)))
    }

    XCTAssertEqual(try latestStatus(), "OUT")
    let result = try AlignerTrackerStore.ensureWearStatus(.inTrays, timestamp: 2_000, databaseURL: url)
    assertChanged(result, status: .inTrays, timestamp: 2_000)
    // Keep the original connection open across the native store's open/write/close.
    XCTAssertEqual(try latestStatus(), "IN")
    try execute("INSERT INTO wear_punches (tray_period_id, status, timestamp) VALUES (1, 'OUT', 3000)", database: reader)
    let snapshot = try XCTUnwrap(AlignerTrackerStore.loadNotificationSnapshot(databaseURL: url))
    XCTAssertEqual(snapshot.latestPunch.status, .outTrays)
    XCTAssertEqual(snapshot.latestPunch.timestamp, 3_000)
  }

  func testConcurrentExpoMutationsCreateOnlyOneTransition() async throws {
    let url = try makeDatabase(initialStatus: "OUT")
    let first = Task.detached {
      try AlignerTrackerStore.ensureWearStatus(.inTrays, timestamp: 2_000, databaseURL: url)
    }
    let second = Task.detached {
      try AlignerTrackerStore.ensureWearStatus(.inTrays, timestamp: 2_000, databaseURL: url)
    }
    let results = try await [first.value, second.value]
    let changedCount = results.filter { if case .changed = $0 { return true }; return false }.count
    let alreadyCount = results.filter { if case .already(.inTrays) = $0 { return true }; return false }.count
    XCTAssertEqual(changedCount, 1)
    XCTAssertEqual(alreadyCount, 1)
    XCTAssertEqual(try punchCount(url), 2)
  }

  func testChangesInToOutAndOutToIn() throws {
    let inDatabase = try makeDatabase(initialStatus: "IN")
    let outResult = try AlignerTrackerStore.ensureWearStatus(
      .outTrays,
      timestamp: 2_000,
      databaseURL: inDatabase
    )
    assertChanged(outResult, status: .outTrays, timestamp: 2_000)

    let outDatabase = try makeDatabase(initialStatus: "OUT")
    let inResult = try AlignerTrackerStore.ensureWearStatus(
      .inTrays,
      timestamp: 2_000,
      databaseURL: outDatabase
    )
    assertChanged(inResult, status: .inTrays, timestamp: 2_000)
  }

  func testMatchingDesiredStatesCreateNoPunch() throws {
    for status in [AlignerWearStatus.inTrays, .outTrays] {
      let database = try makeDatabase(initialStatus: status.rawValue)
      let result = try AlignerTrackerStore.ensureWearStatus(
        status,
        timestamp: 2_000,
        databaseURL: database
      )
      guard case let .already(actualStatus) = result else {
        return XCTFail("Expected an already-\(status.rawValue) result.")
      }
      XCTAssertEqual(actualStatus, status)
      XCTAssertEqual(try punchCount(database), 1)
    }
  }

  func testNewTrayCannotInheritPreviousOUTAlarm() throws {
    let database = try makeDatabase(databaseVersion: 9, initialStatus: "OUT")
    try execute("""
      UPDATE settings SET strict_mode_enabled = 1;
      UPDATE tray_periods SET ended_at = 2000;
      INSERT INTO tray_periods VALUES (2, 1, 2, 2000, NULL);
      """, databaseURL: database)
    XCTAssertThrowsError(try AlignerTrackerStore.loadNotificationSnapshot(databaseURL: database)) { error in
      guard case AlignerTrackerStoreError.invalidTrackerState = error else {
        return XCTFail("An empty active tray has no valid OUT session")
      }
    }
  }

  func testNotificationPreferencesAcrossSupportedSchemas() throws {
    for version in [4, 5, 6, 7, 8, 9] {
      let database = try makeDatabase(databaseVersion: version, initialStatus: "IN")
      let original = try XCTUnwrap(AlignerTrackerStore.loadNotificationSnapshot(databaseURL: database))
      XCTAssertFalse(original.settings.trayChangeOverdueReminderEnabled)
      XCTAssertFalse(original.settings.strictModeEnabled)
      XCTAssertFalse(original.settings.strictModeRepeatAlarmsEnabled)
      if version == 9 {
        try execute("UPDATE settings SET strict_mode_enabled = 1, strict_mode_repeat_alarms_enabled = 1", databaseURL: database)
        let settings = try XCTUnwrap(AlignerTrackerStore.loadNotificationSnapshot(databaseURL: database)).settings
        XCTAssertTrue(settings.strictModeEnabled)
        XCTAssertTrue(settings.strictModeRepeatAlarmsEnabled)
      }
      if version >= 7 {
        try execute("UPDATE settings SET tray_change_overdue_reminder_enabled = 1", databaseURL: database)
        let enabled = try XCTUnwrap(AlignerTrackerStore.loadNotificationSnapshot(databaseURL: database))
        XCTAssertTrue(enabled.settings.trayChangeOverdueReminderEnabled)
      }
    }
  }

  func testDatabaseSchemaCompatibilityIsBounded() throws {
    for version in [4, 5, 6, 7, 8, 9] {
      let database = try makeDatabase(
        databaseVersion: version,
        initialStatus: "IN"
      )
      let result = try AlignerTrackerStore.ensureWearStatus(
        .outTrays,
        timestamp: 2_000,
        databaseURL: database
      )
      assertChanged(result, status: .outTrays, timestamp: 2_000)
      XCTAssertEqual(try punchCount(database), 2)
    }

    let migrationDatabase = try makeDatabase(
      databaseVersion: 3,
      initialStatus: "IN"
    )
    XCTAssertThrowsError(
      try AlignerTrackerStore.ensureWearStatus(
        .outTrays,
        timestamp: 2_000,
        databaseURL: migrationDatabase
      )
    ) { error in
      guard case AlignerTrackerStoreError.databaseNeedsMigration = error else {
        return XCTFail("Expected databaseNeedsMigration, received \(error).")
      }
    }
    XCTAssertEqual(try punchCount(migrationDatabase), 1)

    let newerDatabase = try makeDatabase(
      databaseVersion: 10,
      initialStatus: "IN"
    )
    XCTAssertThrowsError(
      try AlignerTrackerStore.ensureWearStatus(
        .outTrays,
        timestamp: 2_000,
        databaseURL: newerDatabase
      )
    ) { error in
      if case AlignerTrackerStoreError.databaseNeedsMigration = error {
        XCTFail("A newer unsupported schema must not be reported as migration-needed.")
      }
    }
    XCTAssertEqual(try punchCount(newerDatabase), 1)
  }

  func testIntentBridgeMapsOnlyRecoverableDatabaseStatesToOpenApp() async throws {
    let missingDatabase = FileManager.default.temporaryDirectory
      .appendingPathComponent("aligner-intents-missing-\(UUID().uuidString).db")
    let missingResult = try await AlignerTrackerIntentBridge.ensureWearStatus(
      "OUT",
      timestamp: 2_000,
      databaseURL: missingDatabase
    )
    guard case .appOpenRequired = missingResult.outcome else {
      return XCTFail("Expected a missing database to require opening the app.")
    }

    let migrationDatabase = try makeDatabase(
      databaseVersion: 3,
      initialStatus: "IN"
    )
    let migrationResult = try await AlignerTrackerIntentBridge.ensureWearStatus(
      "OUT",
      timestamp: 2_000,
      databaseURL: migrationDatabase
    )
    guard case .appOpenRequired = migrationResult.outcome else {
      return XCTFail("Expected an old database to require opening the app.")
    }
    XCTAssertEqual(try punchCount(migrationDatabase), 1)

    let noTreatmentDatabase = try makeDatabase(activePeriodCount: 0, initialStatus: nil)
    let noTreatmentResult = try await AlignerTrackerIntentBridge.ensureWearStatus(
      "OUT",
      timestamp: 2_000,
      databaseURL: noTreatmentDatabase
    )
    guard case .noActiveTreatment = noTreatmentResult.outcome else {
      return XCTFail("Expected initialized data without a treatment to remain distinct.")
    }

    for version in [4, 5, 6, 7, 8, 9] {
      let supportedDatabase = try makeDatabase(
        databaseVersion: version,
        initialStatus: "IN"
      )
      let supportedResult = try await AlignerTrackerIntentBridge.ensureWearStatus(
        "OUT",
        timestamp: 2_000,
        databaseURL: supportedDatabase
      )
      guard case .changed = supportedResult.outcome else {
        return XCTFail("Expected schema version \(version) to remain supported.")
      }
      XCTAssertEqual(try punchCount(supportedDatabase), 2)
    }

    let newerDatabase = try makeDatabase(
      databaseVersion: 10,
      initialStatus: "IN"
    )
    do {
      _ = try await AlignerTrackerIntentBridge.ensureWearStatus(
        "OUT",
        timestamp: 2_000,
        databaseURL: newerDatabase
      )
      XCTFail("A newer unsupported schema must fail generically.")
    } catch AlignerTrackerStoreError.databaseNeedsMigration {
      XCTFail("A newer unsupported schema must not request an app migration.")
    } catch {
      // Expected generic failure.
    }
    XCTAssertEqual(try punchCount(newerDatabase), 1)

    let corruptDatabase = FileManager.default.temporaryDirectory
      .appendingPathComponent("aligner-intents-bridge-corrupt-\(UUID().uuidString).db")
    try Data("not a sqlite database".utf8).write(to: corruptDatabase)
    addTeardownBlock {
      try? FileManager.default.removeItem(at: corruptDatabase)
    }
    do {
      _ = try await AlignerTrackerIntentBridge.ensureWearStatus(
        "OUT",
        timestamp: 2_000,
        databaseURL: corruptDatabase
      )
      XCTFail("A corrupt database must fail generically.")
    } catch AlignerTrackerStoreError.databaseNeedsMigration {
      XCTFail("A corrupt database must not request an app migration.")
    } catch {
      // Expected generic failure.
    }
  }

  func testMissingActiveTreatmentReturnsWithoutWriting() throws {
    let database = try makeDatabase(activePeriodCount: 0, initialStatus: nil)
    let result = try AlignerTrackerStore.ensureWearStatus(
      .outTrays,
      timestamp: 2_000,
      databaseURL: database
    )
    guard case .noActiveTreatment = result else {
      return XCTFail("Expected no active treatment.")
    }
    XCTAssertEqual(try punchCount(database), 0)
  }

  func testForegroundCommitReturnsAuthoritativeUndoContextWithoutNotificationWork() async throws {
    let database = try makeDatabase(initialStatus: "IN")
    let mutation = try await AlignerTrackerWearStatusService.shared.commitWearStatus(
      .outTrays,
      timestamp: 2_000,
      emitChangeEvent: false,
      databaseURL: database
    )
    guard case let .changed(change) = mutation else {
      return XCTFail("Expected a changed result.")
    }
    XCTAssertEqual(change.trayPeriodId, 1)
    XCTAssertEqual(change.predecessor.id, 1)
    XCTAssertEqual(change.predecessor.status, .inTrays)
    XCTAssertEqual(change.predecessor.timestamp, 1_000)
    XCTAssertEqual(change.punch.status, .outTrays)
    XCTAssertEqual(change.punch.timestamp, 2_000)
    XCTAssertEqual(try punchCount(database), 2)
  }

  func testNotificationQueueSerializesWorkAndContinuesAfterFailure() async throws {
    let probe = NotificationQueueProbe()
    let coordinator = AlignerTrackerNotificationCoordinator { date in
      try await probe.run(Int(date.timeIntervalSince1970))
    }

    let first = Task { try await coordinator.reconcile(now: Date(timeIntervalSince1970: 1)) }
    await probe.waitForEventCount(1)
    let failed = Task { try await coordinator.reconcile(now: Date(timeIntervalSince1970: 2)) }
    await Task.yield()
    let eventsWhileFirstIsPending = await probe.events
    XCTAssertEqual(eventsWhileFirstIsPending, ["start-1"])

    await probe.releaseFirst()
    try await first.value
    do {
      try await failed.value
      XCTFail("Expected the middle reconciliation to fail.")
    } catch {
      // A failed pass must not stall the queue.
    }
    try await coordinator.reconcile(now: Date(timeIntervalSince1970: 3))
    let completedEvents = await probe.events
    XCTAssertEqual(
      completedEvents,
      ["start-1", "finish-1", "start-2", "start-3", "finish-3"]
    )
  }

  func testMultipleActivePeriodsFailWithoutWriting() throws {
    let database = try makeDatabase(
      activePeriodCount: 2,
      databaseVersion: 4,
      initialStatus: "IN"
    )
    XCTAssertThrowsError(
      try AlignerTrackerStore.ensureWearStatus(
        .outTrays,
        timestamp: 2_000,
        databaseURL: database
      )
    )
    XCTAssertEqual(try punchCount(database), 2)
  }

  func testMissingLatestPunchAndStaleTimestampFail() throws {
    let missingPunchDatabase = try makeDatabase(initialStatus: nil)
    XCTAssertThrowsError(
      try AlignerTrackerStore.ensureWearStatus(
        .outTrays,
        timestamp: 2_000,
        databaseURL: missingPunchDatabase
      )
    )

    let staleDatabase = try makeDatabase(initialStatus: "IN")
    XCTAssertThrowsError(
      try AlignerTrackerStore.ensureWearStatus(
        .outTrays,
        timestamp: 1_000,
        databaseURL: staleDatabase
      )
    )
    XCTAssertEqual(try punchCount(staleDatabase), 1)
  }

  func testMissingTreatmentPlanAndCorruptDatabaseFailWithoutWriting() throws {
    let missingPlanDatabase = try makeDatabase(
      initialStatus: "IN",
      includePlan: false
    )
    XCTAssertThrowsError(
      try AlignerTrackerStore.ensureWearStatus(
        .outTrays,
        timestamp: 2_000,
        databaseURL: missingPlanDatabase
      )
    )
    XCTAssertEqual(try punchCount(missingPlanDatabase), 1)

    let corruptDatabase = FileManager.default.temporaryDirectory
      .appendingPathComponent("aligner-intents-corrupt-\(UUID().uuidString).db")
    try Data("not a sqlite database".utf8).write(to: corruptDatabase)
    addTeardownBlock {
      try? FileManager.default.removeItem(at: corruptDatabase)
    }
    XCTAssertThrowsError(
      try AlignerTrackerStore.ensureWearStatus(
        .outTrays,
        timestamp: 2_000,
        databaseURL: corruptDatabase
      )
    )
  }

  func testConcurrentDuplicateCommandsCreateOnePunch() throws {
    let database = try makeDatabase(initialStatus: "IN")
    let lock = NSLock()
    var results: [AlignerWearMutation] = []
    var errors: [Error] = []

    DispatchQueue.concurrentPerform(iterations: 2) { index in
      do {
        let result = try AlignerTrackerStore.ensureWearStatus(
          .outTrays,
          timestamp: Int64(2_000 + index),
          databaseURL: database
        )
        lock.lock()
        results.append(result)
        lock.unlock()
      } catch {
        lock.lock()
        errors.append(error)
        lock.unlock()
      }
    }

    XCTAssertTrue(errors.isEmpty)
    XCTAssertEqual(results.count, 2)
    XCTAssertEqual(try punchCount(database), 2)
    XCTAssertEqual(
      results.filter {
        if case .changed = $0 { return true }
        return false
      }.count,
      1
    )
  }

  func testWatchSnapshotMatchesDailyTrackerStateToTheMinute() throws {
    let database = try makeDatabase(initialStatus: "IN")
    try execute(
      "INSERT INTO wear_punches VALUES (2, 1, 'OUT', 3601000);",
      databaseURL: database
    )
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(secondsFromGMT: 0)!

    let snapshot = try XCTUnwrap(
      AlignerTrackerStore.loadWatchTrackerSnapshot(
        now: Date(timeIntervalSince1970: 7_201),
        calendar: calendar,
        databaseURL: database
      )
    )

    XCTAssertEqual(snapshot.currentTrayNumber, 1)
    XCTAssertEqual(snapshot.totalTrays, 48)
    XCTAssertEqual(snapshot.trayDay, 1)
    XCTAssertEqual(snapshot.status, .outTrays)
    XCTAssertEqual(snapshot.inTodayMinutes, 60)
    XCTAssertEqual(snapshot.outTodayMinutes, 60)
    XCTAssertEqual(snapshot.generatedAt, 7_201_000)
  }

  func testWatchSnapshotReturnsNoTreatmentWithoutCreatingState() throws {
    let database = try makeDatabase(activePeriodCount: 0, initialStatus: nil)
    XCTAssertNil(
      try AlignerTrackerStore.loadWatchTrackerSnapshot(
        now: Date(timeIntervalSince1970: 2),
        databaseURL: database
      )
    )
    XCTAssertEqual(try punchCount(database), 0)
  }

  func testWatchProtocolRejectsMalformedAndUnknownRequests() async {
    let malformed = await AlignerTrackerWatchBridge.handle(["operation": "getSnapshot"])
    XCTAssertEqual(malformed["outcome"] as? String, "failed")

    let unknown = await AlignerTrackerWatchBridge.handle([
      "version": 1,
      "requestId": "request-1",
      "operation": "unknown",
    ])
    XCTAssertEqual(unknown["requestId"] as? String, "request-1")
    XCTAssertEqual(unknown["outcome"] as? String, "failed")
  }

  func testWatchBridgeCommitsExactlyOnePhoneTimestampedPunch() async throws {
    let database = try makeDatabase(initialStatus: "IN")
    let now = Date(timeIntervalSince1970: 2)
    let request: [String: Any] = [
      "version": 1,
      "requestId": "request-1",
      "operation": "setWearStatus",
      "expectedStatus": "IN",
      "desiredStatus": "OUT",
    ]

    let changed = await AlignerTrackerWatchBridge.handle(
      request,
      now: now,
      databaseURL: database,
      notificationReconciler: {}
    )
    XCTAssertEqual(changed["outcome"] as? String, "changed")
    XCTAssertEqual(changed["requestId"] as? String, "request-1")
    XCTAssertEqual(try punchCount(database), 2)
    XCTAssertEqual(try latestPunch(database).status, "OUT")
    XCTAssertEqual(try latestPunch(database).timestamp, 2_000)
    let snapshot = try XCTUnwrap(changed["snapshot"] as? [String: Any])
    XCTAssertEqual(snapshot["status"] as? String, "OUT")
    XCTAssertEqual((snapshot["generatedAtMs"] as? NSNumber)?.int64Value, 2_000)

    let repeated = await AlignerTrackerWatchBridge.handle(
      request.merging(["requestId": "request-2"], uniquingKeysWith: { _, replacement in
        replacement
      }),
      now: Date(timeIntervalSince1970: 3),
      databaseURL: database,
      notificationReconciler: {}
    )
    XCTAssertEqual(repeated["outcome"] as? String, "state-conflict")
    XCTAssertEqual(try punchCount(database), 2)
  }

  func testWatchBridgeReturnsNoTreatmentAndDatabaseFailuresWithoutWriting() async throws {
    let noTreatmentDatabase = try makeDatabase(activePeriodCount: 0, initialStatus: nil)
    let noTreatment = await AlignerTrackerWatchBridge.handle(
      [
        "version": 1,
        "requestId": "request-no-treatment",
        "operation": "setWearStatus",
        "expectedStatus": "IN",
        "desiredStatus": "OUT",
      ],
      now: Date(timeIntervalSince1970: 2),
      databaseURL: noTreatmentDatabase,
      notificationReconciler: {}
    )
    XCTAssertEqual(noTreatment["outcome"] as? String, "no-treatment")
    XCTAssertEqual(try punchCount(noTreatmentDatabase), 0)

    let corruptDatabase = FileManager.default.temporaryDirectory
      .appendingPathComponent("aligner-watch-corrupt-\(UUID().uuidString).db")
    try Data("not a sqlite database".utf8).write(to: corruptDatabase)
    addTeardownBlock {
      try? FileManager.default.removeItem(at: corruptDatabase)
    }
    let failed = await AlignerTrackerWatchBridge.handle(
      [
        "version": 1,
        "requestId": "request-failed",
        "operation": "setWearStatus",
        "expectedStatus": "IN",
        "desiredStatus": "OUT",
      ],
      now: Date(timeIntervalSince1970: 2),
      databaseURL: corruptDatabase,
      notificationReconciler: {}
    )
    XCTAssertEqual(failed["outcome"] as? String, "failed")
  }

  func testWatchBridgeReportsPostWriteNotificationWarning() async throws {
    let database = try makeDatabase(initialStatus: "IN")
    let response = await AlignerTrackerWatchBridge.handle(
      [
        "version": 1,
        "requestId": "request-warning",
        "operation": "setWearStatus",
        "expectedStatus": "IN",
        "desiredStatus": "OUT",
      ],
      now: Date(timeIntervalSince1970: 2),
      databaseURL: database,
      notificationReconciler: {
        throw WatchBridgeTestError.notificationFailure
      }
    )
    XCTAssertEqual(response["outcome"] as? String, "changed")
    XCTAssertEqual(response["notificationWarning"] as? Bool, true)
    XCTAssertEqual(try punchCount(database), 2)
  }

  func testWatchSnapshotUsesCalendarDaysAcrossDST() throws {
    let database = try makeDatabase(initialStatus: "IN")
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = try XCTUnwrap(TimeZone(identifier: "America/New_York"))
    let trayStartedAt = try XCTUnwrap(
      calendar.date(from: DateComponents(
        year: 2026,
        month: 3,
        day: 7,
        hour: 23,
        minute: 30
      ))
    )
    let now = try XCTUnwrap(
      calendar.date(from: DateComponents(
        year: 2026,
        month: 3,
        day: 9,
        hour: 0,
        minute: 30
      ))
    )
    try execute(
      "UPDATE tray_periods SET started_at = \(Int64(trayStartedAt.timeIntervalSince1970 * 1_000));",
      databaseURL: database
    )

    let snapshot = try XCTUnwrap(
      AlignerTrackerStore.loadWatchTrackerSnapshot(
        now: now,
        calendar: calendar,
        databaseURL: database
      )
    )
    XCTAssertEqual(snapshot.trayDay, 3)
  }

  private func assertChanged(
    _ mutation: AlignerWearMutation,
    status: AlignerWearStatus,
    timestamp: Int64
  ) {
    guard case let .changed(change) = mutation else {
      return XCTFail("Expected a changed result.")
    }
    XCTAssertEqual(change.punch.status, status)
    XCTAssertEqual(change.punch.timestamp, timestamp)
  }

  private func makeDatabase(
    activePeriodCount: Int = 1,
    databaseVersion: Int = 7,
    initialStatus: String?,
    includePlan: Bool = true
  ) throws -> URL {
    let url = FileManager.default.temporaryDirectory
      .appendingPathComponent("aligner-intents-\(UUID().uuidString).db")
    addTeardownBlock {
      try? FileManager.default.removeItem(at: url)
    }

    var database: OpaquePointer?
    XCTAssertEqual(exsqlite3_open(url.path, &database), SQLITE_OK)
    defer { exsqlite3_close(database) }

    try execute(
      """
      PRAGMA user_version = \(databaseVersion);
      PRAGMA journal_mode = WAL;
      CREATE TABLE treatments (id INTEGER PRIMARY KEY, created_at INTEGER NOT NULL);
      CREATE TABLE treatment_plan_versions (
        id INTEGER PRIMARY KEY,
        treatment_id INTEGER NOT NULL,
        total_trays INTEGER NOT NULL,
        days_per_tray INTEGER NOT NULL,
        daily_wear_goal_minutes INTEGER NOT NULL,
        effective_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE tray_periods (
        id INTEGER PRIMARY KEY,
        treatment_id INTEGER NOT NULL,
        tray_number INTEGER NOT NULL,
        started_at INTEGER NOT NULL,
        ended_at INTEGER
      );
      CREATE TABLE wear_punches (
        id INTEGER PRIMARY KEY,
        tray_period_id INTEGER NOT NULL,
        status TEXT NOT NULL,
        timestamp INTEGER NOT NULL
      );
      CREATE TABLE settings (
        id INTEGER PRIMARY KEY,
        out_reminder_enabled INTEGER NOT NULL,
        out_reminder_minutes INTEGER NOT NULL,
        out_persistent_reminder_interval_minutes INTEGER NOT NULL,
        tray_change_reminder_enabled INTEGER NOT NULL,
        tray_change_reminder_hour INTEGER NOT NULL,
        tray_change_reminder_minute INTEGER NOT NULL
      );
      INSERT INTO treatments VALUES (1, 0);
      INSERT INTO settings VALUES (1, 1, 45, 5, 1, 9, 0);
      """,
      database: database
    )

    if databaseVersion >= 5 {
      try execute(
        """
        CREATE UNIQUE INDEX tray_periods_one_active_per_treatment_idx
          ON tray_periods (treatment_id)
          WHERE ended_at IS NULL;
        """,
        database: database
      )
    }

    if databaseVersion >= 9 {
      try execute("""
        ALTER TABLE settings ADD COLUMN strict_mode_enabled INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE settings ADD COLUMN strict_mode_repeat_alarms_enabled INTEGER NOT NULL DEFAULT 0;
        """, database: database)
    }
    if databaseVersion >= 8 {
      try execute("""
        ALTER TABLE treatments ADD COLUMN completed_at INTEGER;
        CREATE TABLE retainer_periods (id INTEGER PRIMARY KEY, treatment_id INTEGER, started_at INTEGER, ended_at INTEGER);
        """, database: database)
    }
    if databaseVersion >= 7 {
      try execute("""
        ALTER TABLE settings ADD COLUMN tray_change_overdue_reminder_enabled INTEGER NOT NULL DEFAULT 0
          CHECK (tray_change_overdue_reminder_enabled IN (0, 1));
        """, database: database)
    }
    if databaseVersion >= 6 {
      try execute(
        "ALTER TABLE settings ADD COLUMN selected_theme_key TEXT NOT NULL DEFAULT 'default';",
        database: database
      )
    }

    if includePlan {
      try execute(
        "INSERT INTO treatment_plan_versions VALUES (1, 1, 48, 7, 1320, 0, 0);",
        database: database
      )
    }

    for index in 0..<activePeriodCount {
      let trayPeriodId = index + 1
      try execute(
        "INSERT INTO tray_periods VALUES (\(trayPeriodId), 1, \(trayPeriodId), \(index), NULL);",
        database: database
      )
      if let initialStatus {
        try execute(
          "INSERT INTO wear_punches VALUES (\(trayPeriodId), \(trayPeriodId), '\(initialStatus)', 1000);",
          database: database
        )
      }
    }
    return url
  }

  private func punchCount(_ url: URL) throws -> Int {
    var database: OpaquePointer?
    guard exsqlite3_open(url.path, &database) == SQLITE_OK else {
      throw NSError(
        domain: "AlignerTrackerIntentsTests",
        code: 2,
        userInfo: [NSLocalizedDescriptionKey: "Could not reopen temporary SQLite database."]
      )
    }
    defer { exsqlite3_close(database) }
    var statement: OpaquePointer?
    exsqlite3_prepare_v2(database, "SELECT COUNT(*) FROM wear_punches", -1, &statement, nil)
    defer { exsqlite3_finalize(statement) }
    XCTAssertEqual(exsqlite3_step(statement), SQLITE_ROW)
    return Int(exsqlite3_column_int64(statement, 0))
  }

  private func latestPunch(_ url: URL) throws -> (status: String, timestamp: Int64) {
    var database: OpaquePointer?
    guard exsqlite3_open(url.path, &database) == SQLITE_OK else {
      throw NSError(domain: "AlignerTrackerIntentsTests", code: 4)
    }
    defer { exsqlite3_close(database) }
    var statement: OpaquePointer?
    exsqlite3_prepare_v2(
      database,
      "SELECT status, timestamp FROM wear_punches ORDER BY timestamp DESC, id DESC LIMIT 1",
      -1,
      &statement,
      nil
    )
    defer { exsqlite3_finalize(statement) }
    guard exsqlite3_step(statement) == SQLITE_ROW,
          let statusPointer = exsqlite3_column_text(statement, 0) else {
      throw NSError(domain: "AlignerTrackerIntentsTests", code: 5)
    }
    return (String(cString: statusPointer), exsqlite3_column_int64(statement, 1))
  }

  private func execute(_ sql: String, database: OpaquePointer?) throws {
    var errorPointer: UnsafeMutablePointer<CChar>?
    guard exsqlite3_exec(database, sql, nil, nil, &errorPointer) == SQLITE_OK else {
      let message = errorPointer.map { String(cString: $0) } ?? "SQLite test setup failed."
      exsqlite3_free(errorPointer)
      throw NSError(domain: "AlignerTrackerIntentsTests", code: 1, userInfo: [
        NSLocalizedDescriptionKey: message,
      ])
    }
  }

  private func execute(_ sql: String, databaseURL: URL) throws {
    var database: OpaquePointer?
    guard exsqlite3_open(databaseURL.path, &database) == SQLITE_OK else {
      throw NSError(domain: "AlignerTrackerIntentsTests", code: 3)
    }
    defer { exsqlite3_close(database) }
    try execute(sql, database: database)
  }
}

private actor NotificationQueueProbe {
  private var eventWaiters: [CheckedContinuation<Void, Never>] = []
  private var firstRelease: CheckedContinuation<Void, Never>?
  private(set) var events: [String] = []

  func run(_ identifier: Int) async throws {
    events.append("start-\(identifier)")
    let waiters = eventWaiters
    eventWaiters.removeAll()
    waiters.forEach { $0.resume() }
    if identifier == 1 {
      await withCheckedContinuation { firstRelease = $0 }
    }
    if identifier == 2 {
      throw NotificationQueueProbeError.expectedFailure
    }
    events.append("finish-\(identifier)")
  }

  func waitForEventCount(_ count: Int) async {
    while events.count < count {
      await withCheckedContinuation { eventWaiters.append($0) }
    }
  }

  func releaseFirst() {
    firstRelease?.resume()
    firstRelease = nil
  }
}

private enum NotificationQueueProbeError: Error {
  case expectedFailure
}

final class AlignerTrackerReminderPolicyTests: XCTestCase {
  func testSharedNotificationPolicyParityFixtures() throws {
    let bundle = Bundle(for: type(of: self))
    let fixtureURL = try XCTUnwrap(
      bundle.url(forResource: "notification-policy", withExtension: "json")
        ?? Bundle.main.url(forResource: "notification-policy", withExtension: "json")
    )
    let fixtures = try JSONDecoder().decode(
      NotificationPolicyParityFixtures.self,
      from: Data(contentsOf: fixtureURL)
    )
    XCTAssertEqual(fixtures.timeZone, "UTC")
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = try XCTUnwrap(TimeZone(identifier: fixtures.timeZone))

    for fixture in fixtures.buildCases {
      calendar.timeZone = try XCTUnwrap(TimeZone(identifier: fixture.timeZone ?? fixtures.timeZone))
      let latestPunchStatus = try XCTUnwrap(
        AlignerWearStatus(rawValue: fixture.snapshot.latestPunch.status),
        fixture.name
      )
      let reminders = AlignerTrackerReminderPolicy.build(
        snapshot: fixture.snapshot.notificationSnapshot(
          latestPunchStatus: latestPunchStatus
        ),
        now: Date(millisecondsSince1970: fixture.nowMs),
        calendar: calendar
      )
      let kindCounts = Dictionary(grouping: reminders, by: { $0.kind.rawValue })
        .mapValues(\.count)

      XCTAssertEqual(reminders.count, fixture.expected.totalCount, fixture.name)
      XCTAssertEqual(
        kindCounts["out-too-long", default: 0],
        fixture.expected.kindCounts["out-too-long", default: 0],
        fixture.name
      )
      XCTAssertEqual(
        kindCounts["tray-change", default: 0],
        fixture.expected.kindCounts["tray-change", default: 0],
        fixture.name
      )

      XCTAssertEqual(
        kindCounts["tray-change-overdue", default: 0],
        fixture.expected.kindCounts["tray-change-overdue", default: 0],
        fixture.name
      )
      XCTAssertTrue(reminders.allSatisfy { $0.scheduledAt.millisecondsSince1970 > fixture.nowMs })
      XCTAssertEqual(Set(reminders.map(\.fingerprint)).count, reminders.count)

      for sample in fixture.expected.samples {
        let actual = try XCTUnwrap(
          reminders.indices.contains(sample.index) ? reminders[sample.index] : nil,
          fixture.name
        )
        XCTAssertEqual(actual.body, sample.body, fixture.name)
        XCTAssertEqual(actual.fingerprint, sample.fingerprint, fixture.name)
        XCTAssertEqual(actual.kind.rawValue, sample.kind, fixture.name)
        XCTAssertEqual(actual.scheduledAt.millisecondsSince1970, sample.scheduledAtMs, fixture.name)
      }
    }

    for fixture in fixtures.reconciliationCases {
      let desired = try fixture.desired.map { reminder -> AlignerReminder in
        let kind = try XCTUnwrap(AlignerReminderKind(rawValue: reminder.kind), fixture.name)
        return AlignerReminder(
          body: reminder.body,
          fingerprint: reminder.fingerprint,
          kind: kind,
          scheduledAt: Date(millisecondsSince1970: reminder.scheduledAtMs)
        )
      }
      let reconciliation = AlignerTrackerReminderPolicy.plan(
        desired: desired,
        scheduled: fixture.scheduled.map {
          AlignerScheduledReminder(
            fingerprint: $0.fingerprint,
            identifier: $0.identifier,
            kind: $0.kind
          )
        }
      )

      XCTAssertEqual(
        reconciliation.cancelIdentifiers,
        fixture.expected.cancelIdentifiers,
        fixture.name
      )
      XCTAssertEqual(
        reconciliation.schedule.map(\.fingerprint),
        fixture.expected.scheduleFingerprints,
        fixture.name
      )
    }
  }

  func testOutReminderUsesInitialAndPersistentSchedule() {
    let now = Date(timeIntervalSince1970: 1_000)
    let snapshot = makeSnapshot(
      latestStatus: .outTrays,
      latestTimestamp: 1_000_000,
      trayChangeEnabled: false
    )
    let reminders = AlignerTrackerReminderPolicy.build(snapshot: snapshot, now: now)

    XCTAssertEqual(reminders.count, 64)
    XCTAssertEqual(reminders.first?.kind, .outTooLong)
    XCTAssertEqual(
      reminders.first?.scheduledAt,
      Date(timeIntervalSince1970: 1_000 + 45 * 60)
    )
    XCTAssertEqual(
      reminders.dropFirst().first?.scheduledAt,
      Date(timeIntervalSince1970: 1_000 + 50 * 60)
    )
  }

  func testTrayChangeReservesOneOfTheSixtyFourSlots() {
    let now = Date(timeIntervalSince1970: 1_000)
    let snapshot = makeSnapshot(
      latestStatus: .outTrays,
      latestTimestamp: 1_000_000,
      trayChangeEnabled: true
    )
    let reminders = AlignerTrackerReminderPolicy.build(snapshot: snapshot, now: now)

    XCTAssertEqual(reminders.count, 64)
    XCTAssertEqual(reminders.filter { $0.kind == .trayChange }.count, 1)
    XCTAssertEqual(reminders.filter { $0.kind == .outTooLong }.count, 63)
  }

  func testInStateAndDisabledTrayChangeCreateNoReminders() {
    let snapshot = makeSnapshot(
      latestStatus: .inTrays,
      latestTimestamp: 1_000_000,
      trayChangeEnabled: false
    )
    XCTAssertTrue(
      AlignerTrackerReminderPolicy.build(
        snapshot: snapshot,
        now: Date(timeIntervalSince1970: 1_000)
      ).isEmpty
    )
  }

  func testDisabledSettingsCreateNoReminders() {
    let snapshot = makeSnapshot(
      latestStatus: .outTrays,
      latestTimestamp: 1_000_000,
      outReminderEnabled: false,
      trayChangeEnabled: false
    )
    XCTAssertTrue(
      AlignerTrackerReminderPolicy.build(
        snapshot: snapshot,
        now: Date(timeIntervalSince1970: 1_000)
      ).isEmpty
    )
  }

  func testOverdueReminderAdvancesToTheNextPersistentInterval() {
    let snapshot = makeSnapshot(
      latestStatus: .outTrays,
      latestTimestamp: 1_000_000,
      trayChangeEnabled: false
    )
    let initialReminder = Date(timeIntervalSince1970: 1_000 + 45 * 60)
    let reminders = AlignerTrackerReminderPolicy.build(
      snapshot: snapshot,
      now: initialReminder
    )

    XCTAssertEqual(
      reminders.first?.scheduledAt,
      initialReminder.addingTimeInterval(5 * 60)
    )
    XCTAssertEqual(
      reminders.first?.body,
      "Your trays are still out. Put them back in."
    )
  }

  func testTrayChangeReminderUsesConfiguredLocalTime() {
    let snapshot = makeSnapshot(
      latestStatus: .inTrays,
      latestTimestamp: 1_000_000,
      trayChangeEnabled: true
    )
    let now = Date(timeIntervalSince1970: 1_000)
    let reminder = AlignerTrackerReminderPolicy.build(
      snapshot: snapshot,
      now: now
    ).first { $0.kind == .trayChange }
    let trayStart = Date(timeIntervalSince1970: 1_000)
    let dueDay = Calendar.current.date(byAdding: .day, value: 7, to: trayStart)
    let expected = dueDay.flatMap {
      Calendar.current.date(bySettingHour: 9, minute: 0, second: 0, of: $0)
    }

    XCTAssertEqual(reminder?.scheduledAt, expected)
    XCTAssertEqual(reminder?.body, "You are scheduled to change to Tray 10 today.")
  }

  func testReconciliationDeduplicatesAndPreservesUnrelatedRequests() {
    let first = AlignerReminder(
      body: "First",
      fingerprint: "out-too-long:1000:1",
      kind: .outTooLong,
      scheduledAt: Date(timeIntervalSince1970: 1)
    )
    let second = AlignerReminder(
      body: "Second",
      fingerprint: "tray-change:2000:2",
      kind: .trayChange,
      scheduledAt: Date(timeIntervalSince1970: 2)
    )
    let result = AlignerTrackerReminderPolicy.plan(
      desired: [first, second],
      scheduled: [
        AlignerScheduledReminder(
          fingerprint: first.fingerprint,
          identifier: "keep-first",
          kind: first.kind.rawValue
        ),
        AlignerScheduledReminder(
          fingerprint: first.fingerprint,
          identifier: "duplicate-first",
          kind: first.kind.rawValue
        ),
        AlignerScheduledReminder(
          fingerprint: "out-too-long:old:1",
          identifier: "stale",
          kind: AlignerReminderKind.outTooLong.rawValue
        ),
        AlignerScheduledReminder(
          fingerprint: nil,
          identifier: "unrelated",
          kind: "some-other-feature"
        ),
      ]
    )

    XCTAssertEqual(result.cancelIdentifiers, ["duplicate-first", "stale"])
    XCTAssertEqual(result.schedule.map(\.fingerprint), [second.fingerprint])
  }

  private func makeSnapshot(
    latestStatus: AlignerWearStatus,
    latestTimestamp: Int64,
    outReminderEnabled: Bool = true,
    trayChangeEnabled: Bool
  ) -> AlignerNotificationSnapshot {
    AlignerNotificationSnapshot(
      currentTrayNumber: 9,
      daysPerTray: 7,
      latestPunch: AlignerWearPunch(
        id: 1,
        status: latestStatus,
        timestamp: latestTimestamp
      ),
      settings: AlignerNotificationSettings(
        outReminderEnabled: outReminderEnabled,
        outReminderMinutes: 45,
        outPersistentReminderIntervalMinutes: 5,
        trayChangeReminderEnabled: trayChangeEnabled,
        trayChangeReminderHour: 9,
        trayChangeReminderMinute: 0,
        trayChangeOverdueReminderEnabled: false
      ),
      totalTrays: 48,
      trayPeriodId: 1,
      trayStartedAt: 1_000_000
    )
  }
}

private extension Date {
  init(millisecondsSince1970: Int64) {
    self.init(timeIntervalSince1970: Double(millisecondsSince1970) / 1_000)
  }

  var millisecondsSince1970: Int64 {
    Int64((timeIntervalSince1970 * 1_000).rounded())
  }
}

private struct NotificationPolicyParityFixtures: Decodable {
  let timeZone: String
  let buildCases: [NotificationBuildFixture]
  let reconciliationCases: [NotificationReconciliationFixture]
}

private struct NotificationBuildFixture: Decodable {
  let timeZone: String?
  let name: String
  let nowMs: Int64
  let snapshot: NotificationSnapshotFixture
  let expected: NotificationBuildExpectedFixture
}

private struct NotificationSnapshotFixture: Decodable {
  let currentTrayNumber: Int
  let daysPerTray: Int
  let latestPunch: NotificationPunchFixture
  let settings: NotificationSettingsFixture
  let totalTrays: Int
  let trayPeriodId: Int64
  let trayStartedAt: Int64

  func notificationSnapshot(
    latestPunchStatus: AlignerWearStatus
  ) -> AlignerNotificationSnapshot {
    AlignerNotificationSnapshot(
      currentTrayNumber: currentTrayNumber,
      daysPerTray: daysPerTray,
      latestPunch: AlignerWearPunch(
        id: latestPunch.id,
        status: latestPunchStatus,
        timestamp: latestPunch.timestamp
      ),
      settings: AlignerNotificationSettings(
        outReminderEnabled: settings.outReminderEnabled,
        outReminderMinutes: settings.outReminderMinutes,
        outPersistentReminderIntervalMinutes: settings.outPersistentReminderIntervalMinutes,
        trayChangeReminderEnabled: settings.trayChangeReminderEnabled,
        trayChangeReminderHour: settings.trayChangeReminderHour,
        trayChangeReminderMinute: settings.trayChangeReminderMinute,
        trayChangeOverdueReminderEnabled: settings.trayChangeOverdueReminderEnabled
      ),
      totalTrays: totalTrays,
      trayPeriodId: trayPeriodId,
      trayStartedAt: trayStartedAt
    )
  }
}

private struct NotificationPunchFixture: Decodable {
  let id: Int64
  let status: String
  let timestamp: Int64
}

private struct NotificationSettingsFixture: Decodable {
  let outReminderEnabled: Bool
  let outReminderMinutes: Int
  let outPersistentReminderIntervalMinutes: Int
  let trayChangeReminderEnabled: Bool
  let trayChangeReminderHour: Int
  let trayChangeReminderMinute: Int
  let trayChangeOverdueReminderEnabled: Bool
}

private struct NotificationBuildExpectedFixture: Decodable {
  let totalCount: Int
  let kindCounts: [String: Int]
  let samples: [NotificationReminderSampleFixture]
}

private struct NotificationReminderSampleFixture: Decodable {
  let index: Int
  let body: String
  let fingerprint: String
  let kind: String
  let scheduledAtMs: Int64
}

private struct NotificationReconciliationFixture: Decodable {
  let name: String
  let desired: [NotificationReminderFixture]
  let scheduled: [NotificationScheduledFixture]
  let expected: NotificationReconciliationExpectedFixture
}

private struct NotificationReminderFixture: Decodable {
  let body: String
  let fingerprint: String
  let kind: String
  let scheduledAtMs: Int64
}

private struct NotificationScheduledFixture: Decodable {
  let fingerprint: String?
  let identifier: String
  let kind: String?
}

private struct NotificationReconciliationExpectedFixture: Decodable {
  let cancelIdentifiers: [String]
  let scheduleFingerprints: [String]
}
