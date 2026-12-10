import UIKit
import WebKit
import AuthenticationServices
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
//   - cinemaroll://open#/some/route opens that screen (notification taps later).
//
// The page knows it is in here by "CinemaRollNative/<n>" in the user agent
// (capacitor.config.json appendUserAgent; src/utils/nativeShell.js). Raise the
// number when the page needs to know the shell can do something new.
@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate, WKScriptMessageHandler, ASWebAuthenticationPresentationContextProviding {

    var window: UIWindow?
    static let site = "https://cinemaroll.org"

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // For looking at a screen in the simulator: `simctl launch … --open /insights`.
        let args = ProcessInfo.processInfo.arguments
        if let at = args.firstIndex(of: "--open"), at + 1 < args.count, args[at + 1].hasPrefix("/") {
            launchRoute = args[at + 1]
        }
        return true
    }
    var launchRoute: String?

    var keyWindow: UIWindow? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.flatMap { $0.windows }.first { $0.isKeyWindow } ?? scenes.first?.windows.first
    }

    var webView: WKWebView? {
        return (keyWindow?.rootViewController as? CAPBridgeViewController)?.webView
    }

    func becameActive() {
        addHooks()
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

    // ----- messages from the page
    var hooksAdded = false
    func addHooks() {
        guard !hooksAdded, let web = webView else { return }
        web.configuration.userContentController.add(self, name: "cinemarollAuth")
        hooksAdded = true
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        // Only our own site may ask.
        guard let host = message.frameInfo.request.url?.host, host == "cinemaroll.org" || host == "www.cinemaroll.org" || host == "localhost" else { return }
        if message.name == "cinemarollAuth" {
            let account = (message.body as? [String: Any])?["account"] as? String ?? "cinemaroll"
            signIn(account: account == "hat" ? "hat" : "cinemaroll")
        }
    }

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
