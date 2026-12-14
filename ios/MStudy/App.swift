import UIKit
import WebKit

// The iPhone app is the website in a full-screen web view. It loads the live site, so every push
// updates it, and falls back to the copy built into the app when there's no connection.

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        window = UIWindow(frame: UIScreen.main.bounds)
        window?.rootViewController = SiteViewController()
        window?.makeKeyAndVisible()
        return true
    }
}

final class SiteViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    static let site = URL(string: "https://sity06.github.io/mstudy/")!

    private var webView: WKWebView!
    private var showingCopy = false

    override func loadView() {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()  // Keeps favorites and settings between launches.
        webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.scrollView.contentInsetAdjustmentBehavior = .never  // The page handles the notch and home bar.
        webView.isOpaque = false
        webView.backgroundColor = UIColor(named: "LaunchBackground")
        view = webView
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        loadSite()
        NotificationCenter.default.addObserver(self, selector: #selector(cameBack),
                                               name: UIApplication.willEnterForegroundNotification, object: nil)
    }

    private func loadSite() {
        showingCopy = false
        webView.load(URLRequest(url: Self.site, cachePolicy: .reloadRevalidatingCacheData, timeoutInterval: 10))
    }

    // Try the live site again once the app comes back, in case the connection has too.
    @objc private func cameBack() {
        if showingCopy { loadSite() }
    }

    // The saved copy uses the site's address as its base, so favorites and settings are shared with it.
    private func showSavedCopy() {
        guard let file = Bundle.main.url(forResource: "index", withExtension: "html"),
              let html = try? String(contentsOf: file, encoding: .utf8) else { return }
        showingCopy = true
        webView.loadHTMLString(html, baseURL: Self.site)
    }

    private func isOurs(_ url: URL) -> Bool {
        url.host == Self.site.host && url.path.hasPrefix(Self.site.path)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let error = error as NSError
        if error.domain == NSURLErrorDomain, error.code != NSURLErrorCancelled { showSavedCopy() }
    }

    // MStudy's own pages stay in the app. Maps, the bus app and source links open in their own apps.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.allow) }
        if isOurs(url) || ["about", "data", "blob"].contains(url.scheme ?? "") || action.targetFrame?.isMainFrame == false {
            decisionHandler(.allow)
        } else {
            UIApplication.shared.open(url)
            decisionHandler(.cancel)
        }
    }

    // Links that open a new tab.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url {
            if isOurs(url) { webView.load(action.request) } else { UIApplication.shared.open(url) }
        }
        return nil
    }
}
