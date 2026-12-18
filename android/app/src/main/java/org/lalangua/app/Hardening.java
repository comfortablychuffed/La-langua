// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.Bridge;

/**
 * The screens' WebView shows only the app's own pages, so the web features those pages don't use
 * are switched off: location, reading files and content:// links straight from the page, and
 * pages opening windows by themselves. (The app has no internet permission, and links that would
 * leave the app are stopped by LanguaPlugin.shouldOverrideLoad.)
 */
final class Hardening {
    private Hardening() {}

    static void webView(Bridge bridge) {
        if (bridge == null) return;
        WebView v = bridge.getWebView();
        if (v == null) return;
        WebSettings s = v.getSettings();
        s.setGeolocationEnabled(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
    }
}
