import UIKit

// iOS 27's SDK won't launch an app without the scene life cycle (it quit
// at once on Matt's phone, 2026-11-07). The window comes from Main.storyboard
// via the scene manifest in Info.plist; links into the app (the sign-in
// hand-back) arrive here and go to AppDelegate.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        if let url = connectionOptions.urlContexts.first?.url {
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { self.app?.handle(url: url) }
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        if let url = URLContexts.first?.url { app?.handle(url: url) }
    }

    func sceneDidBecomeActive(_ scene: UIScene) { app?.becameActive() }
    func sceneWillResignActive(_ scene: UIScene) { app?.resignedActive() }

    var app: AppDelegate? { UIApplication.shared.delegate as? AppDelegate }
}
