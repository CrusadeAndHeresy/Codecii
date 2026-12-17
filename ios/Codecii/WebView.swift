//
//  WebView.swift
//  Codecii
//

import SwiftUI
import UniformTypeIdentifiers
import WebKit

let siteURL = URL(string: "https://codecii.crusadeandheresy.com/")!
let siteHost = "codecii.crusadeandheresy.com"

/// Owns the one web view and hands shared files to the web app.
@MainActor
final class WebModel: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate {
    let webView: WKWebView
    private var pending: [[String: String]] = []
    private var pageReady = false

    override init() {
        let config = WKWebViewConfiguration()
        // App-bound domain (Info.plist WKAppBoundDomains): lets the site's service worker run, so Codecii works offline.
        config.limitsNavigationsToAppBoundDomains = true
        config.websiteDataStore = .default()          // library, armies and sign-in are kept between launches
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        webView = WKWebView(frame: .zero, configuration: config)
        super.init()
        webView.navigationDelegate = self
        webView.uiDelegate = self
        let bg = UIColor(red: 0x11 / 255, green: 0x13 / 255, blue: 0x17 / 255, alpha: 1)
        webView.isOpaque = false
        webView.backgroundColor = bg
        webView.scrollView.backgroundColor = bg
        webView.scrollView.contentInsetAdjustmentBehavior = .never   // the site pads itself with env(safe-area-inset-*)
        webView.scrollView.bounces = false
        webView.allowsLinkPreview = false
        #if DEBUG
        if #available(iOS 16.4, *) { webView.isInspectable = true }   // Safari > Develop on the Mac
        #endif
        webView.load(URLRequest(url: siteURL))
    }

    // MARK: Shared and opened files

    /// A file opened in Codecii from the Share menu, Files or "Open in".
    func receive(_ url: URL) {
        guard url.isFileURL else { return }
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard let data = try? Data(contentsOf: url) else { return }
        let type = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        pending.append(["name": url.lastPathComponent, "type": type, "data": data.base64EncodedString()])
        if url.path.contains("/Inbox/") { try? FileManager.default.removeItem(at: url) }   // our own copy
        deliver()
    }

    /// Hand waiting files to the web app once it is loaded (src/shared.ts defines window.codeciiReceiveFiles).
    private func deliver(attempt: Int = 0) {
        guard pageReady, !pending.isEmpty,
              let json = try? JSONSerialization.data(withJSONObject: pending),
              let raw = String(data: json, encoding: .utf8) else { return }
        // JSON allows U+2028/U+2029 inside strings; older JavaScript does not, so escape them (file names only).
        let list = raw.replacingOccurrences(of: "\u{2028}", with: "\\u2028").replacingOccurrences(of: "\u{2029}", with: "\\u2029")
        let js = "window.codeciiReceiveFiles ? (window.codeciiReceiveFiles(\(list)), true) : false"
        webView.evaluateJavaScript(js) { [weak self] result, _ in
            guard let self else { return }
            if (result as? Bool) == true {
                self.pending.removeAll()
            } else if attempt < 60 {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.deliver(attempt: attempt + 1) }
            }
        }
    }

    // MARK: Navigation: Codecii stays in the app, every other link opens in Safari

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        pageReady = true
        deliver()
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if url.host == siteHost || ["about", "blob", "data"].contains(url.scheme ?? "") {
            return decisionHandler(.allow)
        }
        UIApplication.shared.open(url)
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { UIApplication.shared.open(url) }   // target=_blank and window.open
        return nil
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        showOffline()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { showOffline() }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    /// Only when the site has never loaded on this device (afterwards the service worker serves it offline).
    private func showOffline() {
        let html = """
        <html><head><meta name="viewport" content="width=device-width, initial-scale=1">
        <style>body{background:#111317;color:#e9e6df;font:17px -apple-system,sans-serif;display:flex;flex-direction:column;
        align-items:center;justify-content:center;height:100vh;margin:0;padding:24px;text-align:center}
        a{margin-top:20px;padding:12px 22px;border-radius:10px;background:#d8b25a;color:#111;font-weight:700;text-decoration:none}</style></head>
        <body><p>Codecii needs the internet the first time it opens.<br>After that it works offline.</p>
        <a href="\(siteURL.absoluteString)">Try again</a></body></html>
        """
        webView.loadHTMLString(html, baseURL: siteURL)
    }

    // MARK: alert(), confirm() and prompt() from the site (e.g. "Delete this army?")

    private func present(_ alert: UIAlertController) {
        var top = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first?.rootViewController
        while let next = top?.presentedViewController { top = next }
        top?.present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(a)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(a)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let a = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        a.addTextField { $0.text = defaultText }
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(a.textFields?.first?.text) })
        present(a)
    }
}

/// Puts the model's web view on screen.
struct WebContainer: UIViewRepresentable {
    let model: WebModel
    func makeUIView(context: Context) -> WKWebView { model.webView }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
}
