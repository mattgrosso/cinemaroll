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
        #if DEBUG
        // `simctl launch … --test-blank`: empty the page after 12 seconds, to watch it heal.
        if args.contains("--test-blank") {
            DispatchQueue.main.asyncAfter(deadline: .now() + 12) {
                self.webView?.evaluateJavaScript("document.body.innerHTML = ''", completionHandler: nil)
                self.watchForBlank()
            }
        }
        // `--test-frozen`: after 12 seconds the page's script never returns.
        if args.contains("--test-frozen") {
            DispatchQueue.main.asyncAfter(deadline: .now() + 12) {
                self.webView?.evaluateJavaScript("setTimeout(function(){for(;;){}},50)", completionHandler: nil)
            }
        }
        // `--test-stuck`: after 12 seconds, a load that never finishes. Needs a
        // local server whose /hang accepts and never answers (docs/ios-shell.md).
        if args.contains("--test-stuck") {
            DispatchQueue.main.asyncAfter(deadline: .now() + 12) {
                guard let home = (self.keyWindow?.rootViewController as? CAPBridgeViewController)?.bridge?.config.serverURL else { return }
                self.webView?.evaluateJavaScript("document.body.innerHTML = ''", completionHandler: nil)
                self.webView?.load(URLRequest(url: home.appendingPathComponent("hang")))
                self.watchForBlank()
            }
        }
        // `--test-outside-link`: after 12 seconds the page goes to a site that
        // isn't Cinema Roll, as a tapped link to a theater does (docs/ios-shell.md).
        if args.contains("--test-outside-link") {
            DispatchQueue.main.asyncAfter(deadline: .now() + 12) {
                self.journal("test: going to an outside site")
                // A link tapped on the page, the way it now goes (nativeShell.js handOffOutsideLinks).
                self.webView?.evaluateJavaScript("var a=document.createElement('a');a.href='https://example.com/';document.body.appendChild(a);a.click();a.remove()", completionHandler: nil)
            }
        }
        // `--test-not-app-bound`: the old way, straight past the page's hand-off.
        if args.contains("--test-not-app-bound") {
            DispatchQueue.main.asyncAfter(deadline: .now() + 12) {
                self.journal("test: going to an outside site past the page")
                self.webView?.evaluateJavaScript("location.href = 'https://example.com/'", completionHandler: nil)
            }
        }
        // `--test-no-frames`: after 12 seconds the page stops getting frames
        // while its script goes on answering, as on 2027-01-01. The journal
        // should say "no frame", then a nudge, then a reload.
        if args.contains("--test-no-frames") {
            DispatchQueue.main.asyncAfter(deadline: .now() + 12) {
                self.journal("test: the page gets no more frames")
                self.webView?.evaluateJavaScript("window.requestAnimationFrame = function () { return 0 }", completionHandler: nil)
            }
        }
        // `--test-process-ended`: the next time the app goes to the background,
        // the page's process is ended, as iOS does to an app left for an hour
        // (Sentry, 2026-12-27). Coming back, the page should be loaded again
        // within a second or two, with no freeze written down.
        testEndProcess = args.contains("--test-process-ended")
        #endif
        UNUserNotificationCenter.current().delegate = self
        return true
    }
    var launchRoute: String?
    var testEndProcess = false
    var testEmptyOnReturn = false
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
        #if DEBUG
        if testEmptyOnReturn {
            testEmptyOnReturn = false
            webView?.evaluateJavaScript("document.getElementById('app').innerHTML = ''", completionHandler: nil)
        }
        #endif
        lastPulse = Date()
        cameForwardAt = Date()
        journal("came forward at \(webView?.url?.fragment?.prefix(50) ?? "") after \(resignedAt.map { "\(Int(Date().timeIntervalSince($0)))s away" } ?? "launch")")
        watchForBlank()
    }

    // ----- a blank screen heals itself
    // Matt, 2026-12-11: "several times I've opened [it] and [been] greeted with
    // just this blank screen... when I force quit it and come back it works."
    // The screenshot was the bare web view (its background colour, nothing
    // drawn). Killing the web view's processes in the simulator did not
    // reproduce it (Capacitor reloads), so the cause is not known. What IS
    // known is what it looks like, so that is what is checked: a few seconds
    // after the app comes forward, look at the web view; if it is one flat
    // colour twice running, load the site again, carrying what the page said
    // about itself so the next page can report it (?healed=, read by
    // utils/nativeShell.js). At most once per coming-forward and twice in ten
    // minutes, so a slow connection can never turn this into a loop.
    //
    // 2026-12-12: it happened again with this installed, and nothing was
    // reported, so the first version could not see it. It had two blind spots,
    // both closed here:
    //   - it stood down whenever a load was under way, so a load that never
    //     finishes (the likeliest cause: the page comes through its service
    //     worker, and a wedged one never answers) was left alone for ever.
    //     Now a screen still blank and still loading at 15 seconds is healed.
    //   - it asked WebKit for a picture of the page, which can be fine while
    //     nothing reaches the glass. Now it also looks at what is on screen.
    // The second heal in ten minutes also removes the service worker's
    // registration before loading (the page registers a fresh one).
    // And every blank look is written down (UserDefaults, so a force quit
    // doesn't lose it) and handed to the next page that draws, which reports
    // it: search Sentry for "saw a blank screen".
    static let lookTimes = [4.0, 7.0, 11.0, 15.0]
    static let stuckAfter = 14.0
    var blankStreak = 0
    var blankRound = 0
    var roundStart = Date()
    var roundNoted = false
    var rounds = 0
    var resignedAt: Date?
    var heals: [Date] = []

    func resignedActive() {
        resignedAt = Date()
        journal("left at \(webView?.url?.fragment?.prefix(50) ?? "")")
        #if DEBUG
        if testEndProcess, let web = webView {
            testEndProcess = false
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
                // In the simulator WebKit brings the page back by itself in a
                // new process before the app comes forward; on the phone it
                // didn't. So on coming back the test also empties the page,
                // standing in for the phone's new process with no page in it.
                let end = NSSelectorFromString("_killWebContentProcessAndResetState")
                self.journal("test: ending the page's process while away")
                if web.responds(to: end) { web.perform(end) }
                self.testEmptyOnReturn = true
            }
        }
        #endif
    }

    func watchForBlank() {
        blankRound += 1
        blankStreak = 0
        roundStart = Date()
        roundNoted = false
        rounds += 1
        let round = blankRound
        for delay in AppDelegate.lookTimes {
            DispatchQueue.main.asyncAfter(deadline: .now() + delay) { self.lookForBlank(round: round) }
        }
    }

    func lookForBlank(round: Int) {
        guard round == blankRound, UIApplication.shared.applicationState == .active, let web = webView else { return }
        let loading = web.isLoading
        let progress = Int(web.estimatedProgress * 100)
        let since = Date().timeIntervalSince(roundStart)
        // What is on the glass. Only believed once it has been seen to work
        // on this phone (it has shown a drawn page), so a phone where this
        // kind of picture always comes out empty never heals on its say-so.
        let screen = AppDelegate.screenPicture(of: web).map { AppDelegate.look($0) }
        if let screen, !screen.flat { UserDefaults.standard.set(true, forKey: "screenLookWorks") }
        let trusted = UserDefaults.standard.bool(forKey: "screenLookWorks")
        // WebKit's own picture of the page, as a second opinion. While a load
        // is stuck it never answers at all (seen in the simulator, 2026-12-12),
        // so it gets a second and then the look goes on without it.
        var decided = false
        let decide: (String, Bool) -> Void = { snap, snapBlank in
            guard !decided else { return }
            decided = true
            guard round == self.blankRound else { return }
            let blank = trusted ? (screen?.flat ?? snapBlank) : snapBlank
            if !blank {
                self.blankStreak = 0
                self.tellTrail()
                return
            }
            self.blankStreak += 1
            let said = "+\(Int(since))s load=\(loading ? 1 : 0) prog=\(progress) snap=\(snap) screen=\(screen.map { $0.flat ? "flat#\($0.hex)" : "drawn" } ?? "none")\(trusted ? "" : "?")"
            self.note(said)
            if self.blankStreak >= 2, !loading || since >= AppDelegate.stuckAfter {
                self.heal(what: said)
            }
        }
        let config = WKSnapshotConfiguration()
        config.snapshotWidth = 64
        web.takeSnapshot(with: config) { image, _ in
            let seen = image.map { AppDelegate.look($0) }
            decide(seen.map { $0.flat ? "flat#\($0.hex)" : "drawn" } ?? "failed", seen?.flat ?? true)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { decide("silent", true) }
    }

    /// A small picture of what the view is showing on screen.
    static func screenPicture(of view: UIView) -> UIImage? {
        guard view.bounds.width > 0, view.bounds.height > 0, view.window != nil else { return nil }
        let size = CGSize(width: 48, height: (48 * view.bounds.height / view.bounds.width).rounded())
        return UIGraphicsImageRenderer(size: size).image { _ in
            view.drawHierarchy(in: CGRect(origin: .zero, size: size), afterScreenUpdates: false)
        }
    }

    /// Whether the picture is one colour all over (nothing drawn), and that colour.
    static func look(_ image: UIImage) -> (flat: Bool, hex: String) {
        let side = 24
        var pixels = [UInt8](repeating: 0, count: side * side * 4)
        guard let cg = image.cgImage,
              let context = CGContext(data: &pixels, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4,
                                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return (false, "") }
        context.draw(cg, in: CGRect(x: 0, y: 0, width: side, height: side))
        let hex = String(format: "%02x%02x%02x", pixels[0], pixels[1], pixels[2])
        for i in stride(from: 0, to: pixels.count, by: 4) {
            for c in 0..<3 where abs(Int(pixels[i + c]) - Int(pixels[c])) > 8 { return (false, hex) }
        }
        return (true, hex)
    }

    // What was seen, kept where a force quit can't lose it.
    static let trailKey = "blankTrail"

    // Only a real phone's notes go to Sentry. The simulator is where the
    // `--test-…` launches blank, freeze and stall the page on purpose, and one
    // of those reached Sentry looking like a real freeze (2027-01-02). Its
    // notes stay in the journal, which has every one of them already.
    #if targetEnvironment(simulator)
    static let tellsSentry = false
    #else
    static let tellsSentry = true
    #endif

    func note(_ line: String) {
        var trail = UserDefaults.standard.stringArray(forKey: AppDelegate.trailKey) ?? []
        if !roundNoted {
            roundNoted = true
            let how = rounds <= 1 ? "cold start" : "back after \(Int(Date().timeIntervalSince(resignedAt ?? launchedAt)))s away"
            trail.append("[\(ISO8601DateFormatter().string(from: roundStart)) \(how), app up \(Int(Date().timeIntervalSince(launchedAt)))s]")
        }
        trail.append(line)
        UserDefaults.standard.set(Array(trail.suffix(30)), forKey: AppDelegate.trailKey)
        NSLog("%@", "Cinema Roll blank look: \(line)")
        journal("blank: \(line)")
    }

    /// A page is drawn: if blank screens were written down, it reports them
    /// (console.error reaches Sentry), and only then are they forgotten.
    func tellTrail() {
        guard let trail = UserDefaults.standard.stringArray(forKey: AppDelegate.trailKey), !trail.isEmpty, let web = webView else { return }
        guard AppDelegate.tellsSentry else {
            UserDefaults.standard.removeObject(forKey: AppDelegate.trailKey)
            journal("simulator: \(trail.count) blank notes kept here, not sent to Sentry")
            return
        }
        let message = "The iOS shell saw a blank screen: " + String(trail.joined(separator: " | ").prefix(1500))
        let js = "(function(){var a=document.getElementById('app');if(!a||!a.childElementCount)return 'wait';console.error(\(jsString(message)));return 'sent'})()"
        web.evaluateJavaScript(js) { result, error in
            NSLog("%@", "Cinema Roll blank trail told: \((result as? String) ?? error?.localizedDescription ?? "nothing")")
            if result as? String == "sent" { UserDefaults.standard.removeObject(forKey: AppDelegate.trailKey) }
        }
    }

    func heal(what: String, frozen: Bool = false, drawing: Bool = false) {
        blankRound += 1 // no more looks this time forward
        let now = Date()
        heals = heals.filter { now.timeIntervalSince($0) < 600 }
        guard heals.count < 2, let web = webView else { note("left alone: healed twice in ten minutes"); return }
        heals.append(now)
        let second = heals.count == 2
        // What the page can say about itself, if it can say anything.
        let ask = "(function(){try{var a=document.getElementById('app');var e=document.elementFromPoint(120,300);return JSON.stringify({rs:document.readyState,kids:a?a.childElementCount:-1,text:(document.body.innerText||'').length,h:document.documentElement.scrollHeight,at:location.hash.slice(0,40),top:e?(e.tagName+'.'+String(e.className).slice(0,60)):'none',cls:document.documentElement.className.slice(0,80),vis:document.visibilityState,age:Math.round(performance.now()/1000),sw:!!(navigator.serviceWorker&&navigator.serviceWorker.controller)})}catch(x){return 'threw '+x}})()"
        var done = false
        let go: (String) -> Void = { said in
            guard !done else { return }
            done = true
            // Sentry, 2026-12-31: a page silent 7s on Home answered this very
            // question (drawn, visible, a day old) and was reloaded anyway. A
            // page that can describe itself is busy, not frozen: no reload, no
            // note, journal only.
            if frozen && !drawing && said.hasPrefix("{") {
                self.heals.removeLast()
                self.lastPulse = Date()
                self.journal("busy, recovered (late answer) at \(web.url?.fragment?.prefix(50) ?? ""): \(what)")
                return
            }
            if frozen { self.note(what) }
            let note = "url=\(web.url?.absoluteString.prefix(60) ?? "nil") \(what) try=\(second ? "2 worker-removed" : "1") page=\(said)\(self.before())"
            self.note("healed: \(note)")
            // Wherever this build loads from (the simulator can point at a local copy).
            let home = (self.keyWindow?.rootViewController as? CAPBridgeViewController)?.bridge?.config.serverURL ?? URL(string: AppDelegate.site)!
            var parts = URLComponents(url: home.appendingPathComponent(""), resolvingAgainstBaseURL: false)!
            parts.path = "/"
            if AppDelegate.tellsSentry { parts.queryItems = [URLQueryItem(name: "healed", value: String(note.prefix(1200)))] }
            self.lastStatus = ""
            let load = {
                web.stopLoading()
                // A page whose script is stuck holds on to its process, and a
                // new load into that process waits for ever (seen in the
                // simulator: the old picture stays up, loading, for good). So
                // the process is ended first. WebKit has no public call for
                // that; this one is private, which is fine for an app only
                // Matt installs, and is skipped if a later iOS drops it.
                let end = NSSelectorFromString("_killWebContentProcessAndResetState")
                if frozen, web.responds(to: end) { web.perform(end) }
                web.load(URLRequest(url: parts.url!, cachePolicy: .reloadIgnoringLocalCacheData))
                // Look once more, so the next page (if it draws) reports straight away.
                let round = self.blankRound
                DispatchQueue.main.asyncAfter(deadline: .now() + 8) {
                    NSLog("%@", "Cinema Roll blank look after healing: url=\(web.url?.absoluteString.prefix(80) ?? "nil") load=\(web.isLoading)")
                    guard round == self.blankRound else { return }
                    self.roundStart = Date()
                    self.lookForBlank(round: round)
                }
            }
            if second {
                web.configuration.websiteDataStore.removeData(ofTypes: [WKWebsiteDataTypeServiceWorkerRegistrations], modifiedSince: .distantPast) { load() }
            } else {
                load()
            }
        }
        web.evaluateJavaScript(ask) { result, error in
            go((result as? String) ?? "no answer: \(error?.localizedDescription ?? "nil")")
        }
        // A dead page never answers.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { go("silent") }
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
            self.feelPulse()
        }
    }

    // ----- a frozen page is loaded again
    // Matt, 2026-12-12: taps on the tiebreak did nothing, and on coming back
    // to the app the screen was blank. A page whose script is stuck does both
    // (it can't hear a tap, and it can't draw itself again), and it never
    // answers the shell either. So the shell asks it a nothing question every
    // second; a page that has said nothing for 12 seconds while the app is in
    // front and nothing is loading is written down and loaded again (the same
    // heal, with the same limits).
    var lastPulse = Date()
    var lastSize = ""
    // What the heal's note carries beyond what the page says afterwards
    // (Sentry, 2026-12-15: the freeze on a film's page came a second after a
    // fold, and only the journal on the phone said so). The last few busy
    // lines from the page and the last change of the screen's shape.
    var recentBusy: [String] = []
    var lastSizeChange = ""
    var lastPid: Int = -1
    var lastProcessChange = ""
    var lastPulseError = ""
    /// The web view's content process id (private, fine for a direct install;
    /// -2 if iOS drops it, 0 when there is no process).
    func webProcessId(_ web: WKWebView) -> Int {
        let key = NSSelectorFromString("_webProcessIdentifier")
        guard web.responds(to: key) else { return -2 }
        return (web.value(forKey: "_webProcessIdentifier") as? NSNumber)?.intValue ?? 0
    }
    func before() -> String {
        var parts: [String] = []
        if let web = webView { parts.append("proc=\(webProcessId(web))\(lastPulseError.isEmpty ? "" : " pulse=\(lastPulseError.prefix(80))")") }
        if !lastProcessChange.isEmpty { parts.append("process: \(lastProcessChange)") }
        if !lastSizeChange.isEmpty { parts.append("last size: \(lastSizeChange)") }
        if !recentBusy.isEmpty { parts.append("busy before: \(recentBusy.suffix(3).joined(separator: " | "))") }
        return parts.isEmpty ? "" : " " + parts.joined(separator: "; ")
    }
    // Five seconds, not twelve (2026-12-13): Matt met the frozen page twice
    // more and each time had left before twelve were up. A healthy page
    // answers in a few milliseconds.
    static let frozenAfter = 5.0
    // A page that has just loaded gets longer (2026-12-13, Sentry): straight
    // after reloading itself for a new version, the page was busy for 7
    // seconds with launch work (library, Home's indexes) and was reloaded
    // again for it, although it was drawn and answered the moment it was
    // asked. Twenty seconds from the last load or change of address.
    static let frozenAfterLoad = 20.0
    static let lastQuestionWait = 4.0
    var lastLoadAt = Date()
    var cameForwardAt = Date()
    var lastURL = ""
    var checkingSilence = false

    func feelPulse() {
        guard let web = webView else { return }
        // The screen's shape, when it changes (a fold, a turn): the page is
        // expected to lay itself out again, and one freeze came right after.
        let size = "\(Int(web.bounds.width))x\(Int(web.bounds.height))"
        if size != lastSize {
            let line = "size \(lastSize.isEmpty ? "-" : lastSize) -> \(size) at \(web.url?.fragment?.prefix(50) ?? "")"
            journal(line)
            lastSizeChange = "\(AppDelegate.journalStamp.string(from: Date())) \(line)"
            lastSize = size
        }
        // A load under way, or a new address without the hash (a reload, the
        // page's own reload for a new version), restarts the grace period.
        let url = web.url.map { "\($0.scheme ?? "")://\($0.host ?? "")\($0.path)?\($0.query ?? "")" } ?? ""
        if web.isLoading || url != lastURL { lastLoadAt = Date(); lastURL = url }
        // The page's process (Sentry, 2026-12-15: a silence on Insights ended
        // in "JavaScript execution targeted a frame that is not in an
        // app-bound domain", which is what a web view says with no page in
        // it, and the phone kept no crash report). WebKit can end its own
        // content process (over its memory limit) without telling anyone but
        // the navigation delegate, which Capacitor owns. So the process id is
        // read each second; an end or a change goes in the journal and the
        // heal's note.
        let pid = webProcessId(web)
        if pid != lastPid {
            if lastPid != -1 {
                let line = "page process \(lastPid) -> \(pid == 0 ? "gone" : String(pid)) at \(web.url?.fragment?.prefix(50) ?? "") load=\(web.isLoading ? 1 : 0)"
                journal(line)
                lastProcessChange = "\(AppDelegate.journalStamp.string(from: Date())) \(line)"
                if !web.isLoading { checkNewProcess(web) }
            }
            lastPid = pid
        }
        let asked = Date()
        web.evaluateJavaScript(AppDelegate.framePulse) { result, error in
            // A failed answer is not an answer: a page with no process says
            // "error" at once, every second, and used to count as alive.
            if let error = error {
                if self.isNotAppBound(error) { self.reloadNotAppBound(web); return }
                let said = error.localizedDescription
                if said != self.lastPulseError { self.lastPulseError = said; self.journal("pulse error: \(said.prefix(120))") }
                return
            }
            self.lastPulseError = ""
            self.lastPulse = Date()
            let took = self.lastPulse.timeIntervalSince(asked)
            if took > 0.7 { self.journal("slow answer \(Int(took * 1000))ms at \(web.url?.fragment?.prefix(50) ?? "")") }
            let parts = ((result as? String) ?? "").split(separator: "|")
            self.watchFrames(web, owedMs: Int(parts.first ?? "0") ?? 0, visible: parts.count > 1 && parts[1] == "visible", prompt: took <= 0.7)
        }
        let quiet = Date().timeIntervalSince(lastPulse)
        let young = Date().timeIntervalSince(lastLoadAt) < AppDelegate.frozenAfterLoad
        let limit = young ? AppDelegate.frozenAfterLoad : AppDelegate.frozenAfter
        guard quiet >= limit, !web.isLoading, !checkingSilence else { return }
        // Busy is not frozen: one last question, a second and a half to
        // answer. A page that answers was only busy and is left alone (written
        // in the journal); a stuck page can't answer and is loaded again.
        checkingSilence = true
        let at = web.url?.fragment?.prefix(50) ?? ""
        var settled = false
        web.evaluateJavaScript("1") { _, error in
            guard !settled, error == nil else { return }
            settled = true
            self.checkingSilence = false
            self.lastPulse = Date()
            self.journal("busy \(Int(quiet + Date().timeIntervalSince(asked)))s, recovered at \(at)")
        }
        // Four seconds, not one and a half (2026-12-31): Home coming forward
        // was held 17 seconds by its own redraws and answered just too late.
        DispatchQueue.main.asyncAfter(deadline: .now() + AppDelegate.lastQuestionWait) {
            guard !settled else { return }
            settled = true
            self.checkingSilence = false
            self.lastPulse = Date() // one heal per silence
            let silent = Int(Date().timeIntervalSince(asked) + quiet)
            let said = "page silent \(silent)s (frozen) at \(at) load=0 prog=\(Int(web.estimatedProgress * 100))"
            // Written down by heal, only once the page has failed its question.
            self.heal(what: said, frozen: true)
        }
    }

    // ----- a page that answers but has stopped drawing
    // Matt, 2027-01-01, a screenshot of Home half drawn (posters, but no
    // search bar, no rainbow, no notice card): "it froze it looking like
    // this", and he had to close the app. The journal for those 19 seconds
    // had nothing in it: the page answered every second. He could scroll the
    // posters (iOS does that without the page) but no more loaded. So the
    // script was alive and WebKit had stopped giving the page frames: nothing
    // new is painted, and nothing that waits for a frame or for an element to
    // come into view ever runs. The pulse only proved the script was alive.
    //
    // So each pulse also asks the page for one frame and says how long the
    // last one asked for has been owed. A frame still owed on four answers
    // in a row, each prompt, with the page visible and nothing over it, is
    // written down and the web view is nudged (hidden and shown, which makes
    // WebKit look at its visibility again); four more and the page is loaded
    // again. A busy page never counts: it doesn't answer promptly.
    static let framePulse = "(function(){var f=window.__crFrames||(window.__crFrames={n:0,owed:0,at:0});if(!f.owed){f.owed=1;f.at=Date.now();requestAnimationFrame(function(){f.owed=0;f.n++;});}return (f.owed?Date.now()-f.at:0)+'|'+document.visibilityState+'|'+f.n;})()"
    static let stallNudgeAfter = 4
    static let stallReloadAfter = 8
    var frameStall = 0

    func watchFrames(_ web: WKWebView, owedMs: Int, visible: Bool, prompt: Bool) {
        let at = web.url?.fragment?.prefix(50) ?? ""
        let covered = keyWindow?.rootViewController?.presentedViewController != nil
        let stalled = owedMs >= 900 && visible && !web.isLoading && !covered && web.window != nil && !web.isHidden
            && UIApplication.shared.applicationState == .active
        guard stalled else {
            if frameStall >= AppDelegate.stallNudgeAfter {
                journal("frames back at \(at) after \(frameStall)s without one\(owedMs < 900 && visible ? " (after the nudge)" : "")")
            }
            frameStall = 0
            return
        }
        // A slow answer is a busy page, which owes frames for a good reason;
        // it neither counts nor clears the count.
        guard prompt else { return }
        frameStall += 1
        if frameStall == AppDelegate.stallNudgeAfter {
            journal("no frame for \(owedMs / 1000)s though the page answers, at \(at): nudged\(before())")
            web.isHidden = true
            DispatchQueue.main.async {
                web.isHidden = false
                web.setNeedsLayout()
                web.layoutIfNeeded()
            }
        } else if frameStall == AppDelegate.stallReloadAfter {
            frameStall = 0
            heal(what: "page answers but drew nothing for \(owedMs / 1000)s (drawing stopped) at \(at) load=0 prog=\(Int(web.estimatedProgress * 100))", frozen: true, drawing: true)
        }
    }

    // ----- a page WebKit thinks has left the site
    // Sentry, 2026-12-15 (Showtimes, and Insights the night before): a tapped
    // link to another site is turned away by the web view (Capacitor opens it
    // in Safari or its app), but WebKit is left believing the page is outside
    // the app-bound domains and refuses every question from then on. The page
    // itself is fine. Reproduced in the simulator with --test-not-app-bound.
    // The page now hands such links to the shell (cinemarollOpen), so this
    // should be rare; when it happens anyway, it is not a freeze: the page is
    // loaded again where it was, written in the journal only.
    var notAppBoundAt: Date?
    func isNotAppBound(_ error: Error) -> Bool {
        let e = error as NSError
        return e.domain == WKErrorDomain && e.code == WKError.javaScriptAppBoundDomain.rawValue
    }
    func reloadNotAppBound(_ web: WKWebView) {
        lastPulse = Date()
        guard UIApplication.shared.applicationState == .active, !web.isLoading else { return }
        if let at = notAppBoundAt, Date().timeIntervalSince(at) < 30 { return }
        notAppBoundAt = Date()
        journal("page not app-bound at \(web.url?.fragment?.prefix(50) ?? ""), loaded again")
        lastStatus = ""
        lastLoadAt = Date()
        web.reload()
    }

    // ----- a page whose process iOS ended
    // Sentry, 2026-12-27: back after an hour away, the journal said "page
    // process 83072 -> 83327 at / load=0" the second the app came forward, and
    // the page never answered: iOS had ended its process in the background
    // (it does, for memory) and the new process had no page in it. The shell
    // waited out the five-second rule and reloaded it as frozen, a blank
    // screen for six seconds and a Sentry note for something ordinary. Now a
    // changed or ended process with nothing loading is asked one question; a
    // page that answers drawn (WebKit can swap processes on a load of its
    // own) is left alone, anything else is loaded again where it was at once.
    // Journal only, at most once in 30 seconds.
    var processReloadAt: Date?
    func checkNewProcess(_ web: WKWebView) {
        var settled = false
        let reload = { (why: String) in
            guard !settled else { return }
            settled = true
            self.lastPulse = Date() // not a silence
            guard UIApplication.shared.applicationState == .active, !web.isLoading else { return }
            if let at = self.processReloadAt, Date().timeIntervalSince(at) < 30 { return }
            self.processReloadAt = Date()
            self.journal("page process ended (\(why)) at \(web.url?.fragment?.prefix(50) ?? ""), loaded again")
            self.lastStatus = ""
            self.lastLoadAt = Date()
            if web.url != nil {
                web.reload()
            } else {
                let home = (self.keyWindow?.rootViewController as? CAPBridgeViewController)?.bridge?.config.serverURL ?? URL(string: AppDelegate.site)!
                web.load(URLRequest(url: home))
            }
        }
        web.evaluateJavaScript("(function(){var a=document.getElementById('app');return a?a.childElementCount:0})()") { result, error in
            if error == nil, let kids = (result as? NSNumber)?.intValue, kids > 0 {
                guard !settled else { return }
                settled = true
                self.journal("page process changed, page still drawn")
                return
            }
            reload(error == nil ? "empty page" : "no answer")
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { reload("silent") }
    }

    /// A link the page hands over (nativeShell.js openOutside): Safari, or the app it names.
    func openOutside(_ body: Any) {
        guard let text = (body as? [String: Any])?["url"] as? String, let url = URL(string: text),
              let scheme = url.scheme?.lowercased(), !["javascript", "file", "data", "blob", "about"].contains(scheme) else { return }
        journal("opened outside: \(scheme)://\(url.host ?? "")")
        DispatchQueue.main.async { UIApplication.shared.open(url) }
    }

    // A plain file on the phone, the last few hundred lines, never cleared by
    // the app: Library/Caches would be purged, so Documents. Claude reads it
    // off the phone (docs/ios-shell.md). The page being frozen, or Sentry not
    // hearing the shell, cannot lose it.
    static let journalURL = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("shell-journal.txt")
    var journalLines: [String] = (try? String(contentsOf: AppDelegate.journalURL, encoding: .utf8))?.split(separator: "\n").map(String.init) ?? []
    static let journalStamp: DateFormatter = { let f = DateFormatter(); f.dateFormat = "MM-dd HH:mm:ss"; return f }()

    func journal(_ line: String) {
        journalLines.append("\(AppDelegate.journalStamp.string(from: Date())) \(line)")
        if journalLines.count > 400 { journalLines.removeFirst(journalLines.count - 400) }
        try? journalLines.joined(separator: "\n").write(to: AppDelegate.journalURL, atomically: true, encoding: .utf8)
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
        // Sent every second, and the page only acts when it differs from what
        // it holds: a page that reloaded itself (a new version) has forgotten
        // what it was told, and used to fall back to its fixed heights.
        let b = Int(bottom.rounded())
        let js = "(function(){var s=window.__cinemarollStatus;if(s&&s.bottom===\(b)&&s.n===\(parts.count))return;window.__cinemarollStatus={bottom:\(b),n:\(parts.count),regions:[\(parts.joined(separator: ","))]};window.dispatchEvent(new Event('cinemaroll-status'));})()"
        if js != lastStatus {
            lastStatus = js
            NSLog("%@", "Cinema Roll status regions: \(parts.joined(separator: " ")) bottom \(Int(bottom))")
        }
        web.evaluateJavaScript(js, completionHandler: nil)
    }

    // ----- messages from the page
    var hooksAdded = false
    func addHooks() {
        guard !hooksAdded, let web = webView else { return }
        for name in ["cinemarollAuth", "cinemarollPush", "cinemarollBadge", "cinemarollClear", "cinemarollDelivered", "cinemarollCrumb", "cinemarollOpen"] {
            web.configuration.userContentController.add(self, name: name)
        }
        hooksAdded = true
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        // Only our own site may ask.
        guard let host = message.frameInfo.request.url?.host, host == "cinemaroll.org" || host == "www.cinemaroll.org" || host == "localhost" else { return }
        if message.name == "cinemarollCrumb" {
            // What the page says it is busy with (nativeShell.js watchRedraws).
            if let body = message.body as? [String: Any] {
                let storm = (body["storm"] as? Bool) == true ? "STORM " : ""
                let late = (body["late"] as? NSNumber)?.doubleValue ?? 0
                // Lateness longer than the app has been in front is time away
                // (iOS holds a background page's timers; Sentry, 2026-12-27:
                // "0 redraws, 2009552ms late" after an hour away read like a
                // freeze). Journaled as such, never carried in a heal's note.
                let away = late > (Date().timeIntervalSince(cameForwardAt) + 2) * 1000
                let line = "\(storm)busy at \(body["at"] ?? "?") \(body["size"] ?? ""): \(body["redraws"] ?? 0) redraws, \(body["late"] ?? 0)ms late\(away ? " (time away)" : ""); \(body["busiest"] ?? "")"
                journal(line)
                if away { return }
                recentBusy.append(line)
                if recentBusy.count > 3 { recentBusy.removeFirst(recentBusy.count - 3) }
            }
            return
        }
        if message.name == "cinemarollOpen" {
            openOutside(message.body)
            return
        }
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
        NSLog("%@", "Cinema Roll: push registration failed: \(error)")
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
