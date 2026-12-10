import UIKit
import WebKit
import AuthenticationServices
import UserNotifications
import Capacitor

// Cinema Roll's iOS shell (2026-12-10). The screens are the website
// (capacitor.config.json server.url = https://cinemaroll.org), so every web
// deploy reaches this app like any browser; nothing here needs rebuilding for
// an ordinary change. Only Matt runs it (a direct install from his Mac), for
// his iPhone Duo: inside an app the page covers the whole screen, including
// the strip under the phone's own status column, which a web page in Safari
// or on the Home Screen can't draw in.
//
// What this file adds is what only an app can do:
//   - Google sign-in in the system sign-in sheet (Google refuses embedded web
//     views). The page asks through the cinemarollAuth message; the sheet
//     opens /#/native-signin, which hands Google's tokens back through
//     cinemaroll://auth#…, and they go to window.__cinemarollAuthResult.
//   - Notifications. A web view has no Push API, so the app registers with
//     Apple and tells the page its device token (window.__cinemarollDevice);
//     the page files it with the account and the push Lambdas send through
//     Apple (aws-lambda/apnsSend.js). Permission is asked only when the page
//     asks (the Settings switch), never at launch. A tap opens the screen the
//     notification names. The page also sets the icon's number and takes
//     notifications down (cinemarollBadge, cinemarollClear).
//   - cinemaroll://open#/some/route opens that screen.
//
// The page knows it is in here by "CinemaRollNative/<n>" in the user agent
// (capacitor.config.json appendUserAgent; src/utils/nativeShell.js). Raise the
// number when the page needs to know the shell can do something new.
@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate, WKScriptMessageHandler, ASWebAuthenticationPresentationContextProviding, UNUserNotificationCenterDelegate {

    var window: UIWindow?
    static let site = "https://cinemaroll.org"

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // For looking at a screen in the simulator: `simctl launch … --open /insights`.
        let args = ProcessInfo.processInfo.arguments
        if let at = args.firstIndex(of: "--open"), at + 1 < args.count, args[at + 1].hasPrefix("/") {
            launchRoute = args[at + 1]
        }
        UNUserNotificationCenter.current().delegate = self
        return true
    }
    var launchRoute: String?
    #if DEBUG
    static let sandbox = true
    #else
    static let sandbox = false
    #endif

    var keyWindow: UIWindow? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.flatMap { $0.windows }.first { $0.isKeyWindow } ?? scenes.first?.windows.first
    }

    var webView: WKWebView? {
        return (keyWindow?.rootViewController as? CAPBridgeViewController)?.webView
    }

    func becameActive() {
        addHooks()
        watchStatus()
        UNUserNotificationCenter.current().delegate = self
        refreshDevice(ask: false)
        flushOpen()
        if let route = launchRoute {
            // The site has to have loaded before a route means anything.
            launchRoute = nil
            DispatchQueue.main.asyncAfter(deadline: .now() + 4) {
                // A fresh load, so a screen that reads its address once (sign-in) sees it.
                self.webView?.evaluateJavaScript("location.href = '/?open=' + Date.now() + '#' + \(self.jsString(route))", completionHandler: nil)
            }
        }
        // The web view's own visibility events don't reliably fire when the
        // app comes forward; the page listens for this to check for a new build.
        webView?.evaluateJavaScript("window.dispatchEvent(new Event('cinemaroll-foreground'))", completionHandler: nil)
    }

    // ----- how far down the phone's own status items reach
    // On the iPhone Duo the clock, Wi-Fi ring and the rest sit in a column down
    // the right edge, over the page, and the page stands its rainbow bar under
    // them. They aren't a fixed height: a live activity (a recording, a timer)
    // is added at the top and pushes the rest down over the first button
    // (Matt, 2026-12-10). iOS 27.1 says where they are (reserved regions of
    // the occlusion kind), with no notice when that changes, so it is read
    // once a second while the app is in front and the page is told when it
    // moves: window.__cinemarollStatus = { bottom, regions } and the
    // cinemaroll-status event (src/utils/duo.js).
    var statusTimer: Timer?
    var lastStatus = ""

    func watchStatus() {
        readStatus()
        guard statusTimer == nil else { return }
        statusTimer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { _ in
            guard UIApplication.shared.applicationState == .active else { return }
            self.readStatus()
        }
    }

    func readStatus() {
        guard #available(iOS 27.1, *), let web = webView else { return }
        let width = web.bounds.width
        var bottom: CGFloat = 0
        var parts: [String] = []
        for region in web.reservedRegions(kind: .occlusion) where region.isActive {
            let f = region.frame
            parts.append("[\(Int(f.minX)),\(Int(f.minY)),\(Int(f.width)),\(Int(f.height))]")
            // Only what sits in the strip down the right edge, from the top.
            if f.midX > width - 120, f.minY < 300 { bottom = max(bottom, f.maxY) }
        }
        let js = "window.__cinemarollStatus = { bottom: \(Int(bottom.rounded())), regions: [\(parts.joined(separator: ","))] }; window.dispatchEvent(new Event('cinemaroll-status'));"
        guard js != lastStatus else { return }
        lastStatus = js
        NSLog("Cinema Roll status regions: \(parts.joined(separator: " ")) bottom \(Int(bottom))")
        web.evaluateJavaScript(js, completionHandler: nil)
    }

    // ----- messages from the page
    var hooksAdded = false
    func addHooks() {
        guard !hooksAdded, let web = webView else { return }
        for name in ["cinemarollAuth", "cinemarollPush", "cinemarollBadge", "cinemarollClear", "cinemarollDelivered"] {
            web.configuration.userContentController.add(self, name: name)
        }
        hooksAdded = true
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        // Only our own site may ask.
        guard let host = message.frameInfo.request.url?.host, host == "cinemaroll.org" || host == "www.cinemaroll.org" || host == "localhost" else { return }
        if message.name == "cinemarollAuth" {
            let account = (message.body as? [String: Any])?["account"] as? String ?? "cinemaroll"
            signIn(account: account == "hat" ? "hat" : "cinemaroll")
        } else if message.name == "cinemarollPush" {
            refreshDevice(ask: true)
        } else if message.name == "cinemarollBadge" {
            if let n = (message.body as? NSNumber)?.intValue, n >= 0 {
                UNUserNotificationCenter.current().setBadgeCount(n, withCompletionHandler: nil)
            }
        } else if message.name == "cinemarollClear" {
            let body = message.body as? [String: Any]
            let center = UNUserNotificationCenter.current()
            if body?["all"] as? Bool == true {
                center.removeAllDeliveredNotifications()
            } else if let ids = body?["ids"] as? [String], !ids.isEmpty {
                center.removeDeliveredNotifications(withIdentifiers: ids)
            }
        } else if message.name == "cinemarollDelivered" {
            UNUserNotificationCenter.current().getDeliveredNotifications { shown in
                let list = shown.map { ["id": $0.request.identifier, "tag": $0.request.content.userInfo["tag"] as? String ?? ""] }
                guard let data = try? JSONSerialization.data(withJSONObject: list), let json = String(data: data, encoding: .utf8) else { return }
                DispatchQueue.main.async {
                    self.webView?.evaluateJavaScript("window.__cinemarollDelivered && window.__cinemarollDelivered(\(json))", completionHandler: nil)
                }
            }
        }
    }

    // ----- notifications
    // The page is told three things, kept current: the device token, whether
    // this is Apple's sandbox (a build installed from the Mac), and the permission.
    var permission = "default"
    var lastDeviceScript = ""

    func refreshDevice(ask: Bool) {
        let center = UNUserNotificationCenter.current()
        center.getNotificationSettings { settings in
            switch settings.authorizationStatus {
            case .authorized, .provisional, .ephemeral:
                self.permission = "granted"
                DispatchQueue.main.async { UIApplication.shared.registerForRemoteNotifications(); self.injectDevice() }
            case .denied:
                self.permission = "denied"
                DispatchQueue.main.async { self.injectDevice() }
            default:
                self.permission = "default"
                guard ask else { DispatchQueue.main.async { self.injectDevice() }; return }
                center.requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
                    self.permission = granted ? "granted" : "denied"
                    DispatchQueue.main.async {
                        if granted { UIApplication.shared.registerForRemoteNotifications() }
                        self.injectDevice()
                    }
                }
            }
        }
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        UserDefaults.standard.set(deviceToken.map { String(format: "%02x", $0) }.joined(), forKey: "apnsToken")
        injectDevice()
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NSLog("Cinema Roll: push registration failed: \(error)")
    }

    /// window.__cinemarollDevice, now and on every later page load.
    func injectDevice() {
        let token = UserDefaults.standard.string(forKey: "apnsToken") ?? ""
        let js = "window.__cinemarollDevice = { token: '\(token)', sandbox: \(AppDelegate.sandbox), permission: '\(permission)' }; window.dispatchEvent(new Event('cinemaroll-device'));"
        guard let web = webView else { return }
        // A new script only when something changed; the latest one added runs
        // last and wins. (Never removeAllUserScripts: Capacitor's own bridge is one.)
        if js != lastDeviceScript {
            web.configuration.userContentController.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
            lastDeviceScript = js
        }
        web.evaluateJavaScript(js, completionHandler: nil)
    }

    // With the app open a notification still shows, as the web app's did.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .list, .sound, .badge])
    }

    // A tap opens the screen the notification names: a Cinema Roll address
    // becomes its route; anything else (a theater's ticket page) opens in Safari.
    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        defer { completionHandler() }
        guard response.actionIdentifier == UNNotificationDefaultActionIdentifier,
              let navigate = response.notification.request.content.userInfo["navigate"] as? String else { return }
        var route: String?
        if navigate.hasPrefix("/") {
            route = navigate
        } else if let url = URL(string: navigate), let host = url.host, host == "cinemaroll.org" || host == "www.cinemaroll.org" {
            route = (url.fragment?.hasPrefix("/") == true) ? url.fragment : "/"
        } else if let url = URL(string: navigate), url.scheme == "https" {
            DispatchQueue.main.async { UIApplication.shared.open(url) }
            return
        }
        guard let route else { return }
        DispatchQueue.main.async {
            // A tap that STARTED the app arrives before the site has loaded:
            // hand it to the launch path, which waits and loads fresh.
            if Date().timeIntervalSince(self.launchedAt) < 4 {
                self.launchRoute = route
                self.becameActive()
            } else {
                self.pendingRoute = route
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { self.flushOpen() }
            }
        }
    }
    let launchedAt = Date()

    // ----- Google sign-in, in the system sheet
    var session: ASWebAuthenticationSession?

    func signIn(account: String) {
        session?.cancel()
        guard let url = URL(string: "\(AppDelegate.site)/#/native-signin?account=\(account)") else { return }
        let session = ASWebAuthenticationSession(url: url, callbackURLScheme: "cinemaroll") { callback, error in
            self.session = nil
            var result: [String: String] = [:]
            if let callback, let fragment = callback.fragment {
                var parts = URLComponents()
                parts.percentEncodedQuery = fragment
                for item in parts.queryItems ?? [] where ["idToken", "accessToken", "error"].contains(item.name) {
                    result[item.name] = item.value ?? ""
                }
            }
            if result.isEmpty {
                let cancelled = (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin
                result["error"] = cancelled ? "cancelled" : (error?.localizedDescription ?? "Sign-in didn't finish.")
            }
            DispatchQueue.main.async { self.tellPage(result) }
        }
        session.presentationContextProvider = self
        // Share Safari's cookies, so an account already signed in to Google there is offered.
        session.prefersEphemeralWebBrowserSession = false
        self.session = session
        session.start()
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        return keyWindow ?? ASPresentationAnchor()
    }

    func tellPage(_ result: [String: String]) {
        guard let data = try? JSONSerialization.data(withJSONObject: result), let json = String(data: data, encoding: .utf8) else { return }
        webView?.evaluateJavaScript("window.__cinemarollAuthResult && window.__cinemarollAuthResult(\(json))", completionHandler: nil)
    }

    // ----- links into the app: cinemaroll://open#/route
    var pendingRoute: String?

    func handle(url: URL) {
        guard url.scheme == "cinemaroll" else {
            _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: url, options: [:])
            return
        }
        if url.host == "open", let route = url.fragment, route.hasPrefix("/") {
            pendingRoute = route
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { self.flushOpen() }
        }
    }

    func flushOpen() {
        guard let route = pendingRoute, let web = webView else { return }
        pendingRoute = nil
        web.evaluateJavaScript("location.hash = \(jsString(route))", completionHandler: nil)
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        if url.scheme == "cinemaroll" { handle(url: url); return true }
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func jsString(_ s: String) -> String {
        let data = try? JSONSerialization.data(withJSONObject: [s])
        let arr = String(data: data ?? Data(), encoding: .utf8) ?? "[\"\"]"
        return String(arr.dropFirst().dropLast())
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }
}
