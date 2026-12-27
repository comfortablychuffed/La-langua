// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.PluginHandle;
import com.getcapacitor.WebViewListener;

/** The app. A notification tap can ask it to open something (route: quiz:<question>, practice:<word>, word:<id>). */
public class MainActivity extends BridgeActivity {
    private String route = "";
    private Intent first;
    /** Between onStart and onStop: the screens are visible. */
    private boolean shown;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        first = getIntent();
        // opened again from the recent apps, or after Android ended the app: the tap it was first
        // started with is long done (its question would come up again, already answered)
        boolean again = savedInstanceState != null || (first != null && (first.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0);
        route = again ? "" : routeOf(first);
        registerPlugin(LanguaPlugin.class);
        super.onCreate(savedInstanceState);
        Hardening.webView(bridge);
        // The screens run in WebView's own process. Android may end that process to free memory,
        // most often while the app sits in the background. Left unhandled, that ends the whole
        // app (and listening with it). Handled, only the screens close: the activity finishes, or
        // opens again with new screens if it is on screen.
        if (bridge != null) {
            bridge.addWebViewListener(new WebViewListener() {
                @Override
                public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    boolean crashed = Build.VERSION.SDK_INT >= 26 && detail != null && detail.didCrash();
                    // A crash could happen again at once, so only a page Android ended is opened again.
                    boolean reopen = shown && !crashed && !isFinishing();
                    LanguaApp.log(MainActivity.this, "The screens' process " + (crashed ? "crashed" : "was ended by Android") + (reopen ? "; opening them again" : "; closing them"));
                    if (reopen) recreate();
                    else finish();
                    return true;
                }
            });
        }
    }

    @Override
    public void onStart() {
        super.onStart();
        shown = true;
    }

    @Override
    public void onStop() {
        shown = false;
        super.onStop();
    }

    private static String routeOf(Intent i) {
        if (i == null) return "";
        String r = i.getStringExtra("route");
        return r == null ? "" : r;
    }

    /** The route the app was opened with (once). */
    synchronized String takeRoute() {
        String r = route;
        route = "";
        return r;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        // BridgeActivity also calls this with the intent the app started with
        if (intent == null || intent == first) return;
        String r = routeOf(intent);
        if (r.isEmpty() || bridge == null) return;
        PluginHandle h = bridge.getPlugin("Langua");
        if (h != null && h.getInstance() instanceof LanguaPlugin) ((LanguaPlugin) h.getInstance()).emitRoute(r);
    }
}
