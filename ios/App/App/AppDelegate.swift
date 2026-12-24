import UIKit
import WebKit
import Capacitor
import Sentry

// How the app starts.
//
// UIScene: iOS 27 does not launch an app built with its SDK (Xcode 27) without the scene life cycle — it closes right
// away. The window with GameViewController (Main.storyboard) belongs to SceneDelegate, by
// UIApplicationSceneManifest in Info.plist; links go from the scene to Capacitor.
//
// Sentry: the native SDK starts here, before the web view, to catch the crashes of the start too. The DSN, the version
// and the build come from capacitor.config.json (plugins.ShineShopNative, written by `cap sync` — capacitor.config.ts).
// No DSN — no Sentry. Later the game (src/monitoring) starts it again with the full settings and the same DSN.

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    // The window belongs to the scene; SceneDelegate puts it here too, for the plugins that look for it
    // in UIApplication.shared.delegate?.window.
    var window: UIWindow?

    func application(_ application: UIApplication, willFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        NativeSentry.start()
        return true
    }

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        return true
    }

    // MARK: UIScene

    func application(_ application: UIApplication, configurationForConnecting connectingSceneSession: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration", sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        config.storyboard = UIStoryboard(name: "Main", bundle: nil)
        return config
    }

    // Without scenes (the old way to start) links come here.
    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }
}

class SceneDelegate: UIResponder, UIWindowSceneDelegate {

    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        // UIKit makes the window from Main.storyboard itself (UISceneStoryboardFile); if it did not — by hand.
        if window == nil {
            let w = UIWindow(windowScene: windowScene)
            w.rootViewController = UIStoryboard(name: "Main", bundle: nil).instantiateInitialViewController()
            window = w
        }
        window?.makeKeyAndVisible()
        (UIApplication.shared.delegate as? AppDelegate)?.window = window

        // Opened by a link: passed to Capacitor (App.getLaunchUrl, appUrlOpen) on the next turn of the main loop,
        // when the window is shown and the bridge with its plugins exists.
        let urls = connectionOptions.urlContexts
        let activities = connectionOptions.userActivities.filter { $0.activityType == NSUserActivityTypeBrowsingWeb }
        if !urls.isEmpty || !activities.isEmpty {
            DispatchQueue.main.async { [weak self] in
                urls.forEach { self?.open($0) }
                activities.forEach { _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, continue: $0) { _ in } }
            }
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        URLContexts.forEach(open)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, continue: userActivity) { _ in }
    }

    private func open(_ context: UIOpenURLContext) {
        var options: [UIApplication.OpenURLOptionsKey: Any] = [:]
        options[.sourceApplication] = context.options.sourceApplication
        options[.annotation] = context.options.annotation
        options[.openInPlace] = context.options.openInPlace
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: context.url, options: options)
    }
}

/// The game's web view (Main.storyboard).
///
/// While the page loads, Capacitor's bridge asks with a synchronous `prompt()` whether CapacitorCookies and CapacitorHttp
/// are on. On iOS 27.2 the answer sometimes never comes: the page stands still before its first line and the splash
/// screen stays for good. The game uses neither, so the page answers itself; this script goes in before the bridge.
class GameViewController: CAPBridgeViewController {

    private static let answers = """
    (function () {
      var ask = window.prompt;
      window.prompt = function (text, value) {
        try {
          var type = JSON.parse(text).type;
          if (type === 'CapacitorCookies.isEnabled' || type === 'CapacitorHttp') return 'false';
        } catch (e) {}
        return ask.call(window, text, value);
      };
    })();
    """

    override func webView(with frame: CGRect, configuration: WKWebViewConfiguration) -> WKWebView {
        configuration.userContentController.addUserScript(WKUserScript(source: Self.answers, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        return super.webView(with: frame, configuration: configuration)
    }
}

/// The early start of the native Sentry (capacitor.config.json → plugins.ShineShopNative).
enum NativeSentry {
    static func start() {
        guard let cfg = config(), let dsn = cfg["sentryDsn"] as? String, dsn.hasPrefix("https://") else { return }
        SentrySDK.start { options in
            options.dsn = dsn
            if let release = cfg["release"] as? String, !release.isEmpty { options.releaseName = release }
            if let dist = cfg["dist"] as? String, !dist.isEmpty { options.dist = dist }
            options.environment = environment(cfg["environment"] as? String)
            // As in src/monitoring: errors and crashes only, nothing personal.
            options.sendDefaultPii = false
            options.tracesSampleRate = 0
            options.maxBreadcrumbs = 50
            options.enableCrashHandler = true
            options.enableWatchdogTerminationTracking = true
        }
    }

    /// Like sentryEnvironment in src/monitoring/rules.ts: Debug — development, no value — testflight.
    static func environment(_ value: String?) -> String {
        #if DEBUG
        return "development"
        #else
        switch value ?? "" {
        case "development", "testflight", "closed-test", "production": return value!
        default: return "testflight"
        }
        #endif
    }

    private static func config() -> [String: Any]? {
        guard let url = Bundle.main.url(forResource: "capacitor.config", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let plugins = json["plugins"] as? [String: Any] else { return nil }
        return plugins["ShineShopNative"] as? [String: Any]
    }
}
