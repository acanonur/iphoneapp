import Foundation
import UserNotifications

/// Reminders that actually remind: a follow-up with a date becomes a
/// notification on this iPhone at that time. Nothing leaves the phone.
enum Reminders {
    /// iOS keeps quiet about a notification that falls due while its app is
    /// on screen, unless the app says otherwise. A reminder should ring
    /// whether Yaver is open or not.
    static func showWhileOpen() {
        UNUserNotificationCenter.current().delegate = ForegroundPresenter.shared
    }

    private static func name(_ id: String) -> String { "yaver.reminder.\(id)" }

    /// Takes back the notification of a follow-up that has been deleted.
    static func cancel(id: String) {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [name(id)])
        center.removeDeliveredNotifications(withIdentifiers: [name(id)])
    }

    static func cancelAll() {
        let center = UNUserNotificationCenter.current()
        center.removeAllPendingNotificationRequests()
        center.removeAllDeliveredNotifications()
    }

    /// Schedules the notification. Returns false when the user has not allowed
    /// Yaver to send notifications — the follow-up is then only a list entry.
    static func schedule(id: String, text: String, at date: Date) async -> Bool {
        guard await isAllowed() else { return false }
        return await add(id: id, text: text, at: date)
    }

    /// Sets the notifications that are missing. A follow-up is kept on the
    /// server, its notification only on this iPhone: so it is gone once Yaver
    /// was installed anew, or on a new iPhone, and it was never set if
    /// notifications were not allowed at that time.
    static func setMissing(for tasks: [SecretaryTask]) async {
        // One rings at the beginning of its minute. Whoever taps it then opens
        // Yaver within that minute, and must not hear it a second time.
        let coming = tasks.filter { task in
            task.kind == .followup && task.dueDate.map { $0.timeIntervalSinceNow > 60 } == true
        }
        guard !coming.isEmpty else { return }
        let waiting = Set(
            await UNUserNotificationCenter.current().pendingNotificationRequests().map(\.identifier)
        )
        let missing = coming.filter { !waiting.contains(name($0.id)) }
        guard !missing.isEmpty, await isAllowed() else { return }
        for task in missing {
            guard let due = task.dueDate else { continue }
            _ = await add(id: task.id, text: task.goal, at: due)
        }
    }

    /// Asks the user the first time; after that iOS answers by itself.
    private static func isAllowed() async -> Bool {
        let center = UNUserNotificationCenter.current()
        return (try? await center.requestAuthorization(options: [.alert, .sound])) == true
    }

    private static func add(id: String, text: String, at date: Date) async -> Bool {
        let content = UNMutableNotificationContent()
        content.title = Brand.name
        content.body = text
        content.sound = .default

        let trigger: UNNotificationTrigger
        if date.timeIntervalSinceNow < 60 {
            // A calendar trigger goes by whole minutes: one for the minute
            // that has already begun would never ring.
            trigger = UNTimeIntervalNotificationTrigger(
                timeInterval: max(1, date.timeIntervalSinceNow), repeats: false
            )
        } else {
            let moment = Calendar.current.dateComponents(
                [.year, .month, .day, .hour, .minute], from: date
            )
            trigger = UNCalendarNotificationTrigger(dateMatching: moment, repeats: false)
        }
        do {
            try await UNUserNotificationCenter.current().add(
                UNNotificationRequest(identifier: name(id), content: content, trigger: trigger)
            )
            return true
        } catch {
            return false
        }
    }
}

/// Shows a reminder as a banner, with its sound, also while Yaver is open.
final class ForegroundPresenter: NSObject, UNUserNotificationCenterDelegate {
    static let shared = ForegroundPresenter()

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([.banner, .list, .sound])
    }
}
