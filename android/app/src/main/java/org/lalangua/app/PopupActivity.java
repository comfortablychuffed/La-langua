// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import android.content.Intent;
import android.content.pm.ProviderInfo;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginHandle;
import com.getcapacitor.WebViewListener;
import java.io.File;
import java.io.IOException;

/**
 * The look-up popup over other apps. Started from the text-selection menu ("La Langua"), the
 * share sheet (text, or a screenshot), or "Circle to look up" (CaptureService), it shows the same
 * screens as the app in a sheet over the app you were in, and closes back to it.
 */
public class PopupActivity extends BridgeActivity {
    /** From CaptureService only: what was circled waits in Capture under this key. */
    static final String ACTION_SCREEN = "org.lalangua.app.action.CIRCLED";
    static final String EXTRA_TOKEN = "token";
    /** Longer selections or shared text are cut to this. */
    private static final int MAX_TEXT = 2000;

    JSObject capture;
    private Intent first;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        first = getIntent();
        capture = captureOf(first);
        registerPlugin(LanguaPlugin.class);
        super.onCreate(savedInstanceState);
        // the screens draw their own sheet and shade; everything else shows the app underneath
        getWindow().setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        if (bridge != null && bridge.getWebView() != null) bridge.getWebView().setBackgroundColor(Color.TRANSPARENT);
        Hardening.webView(bridge);
        if (bridge != null) {
            bridge.addWebViewListener(new WebViewListener() {
                @Override
                public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    LanguaApp.log(PopupActivity.this, "The popup's screens ended; closing it");
                    finish();
                    return true;
                }
            });
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        // the Circle to look up bubble hides while the popup is open
        Capture.popupShown(true);
    }

    @Override
    public void onPause() {
        Capture.popupShown(false);
        super.onPause();
    }

    /** Capacitor switches every activity to the app's plain theme; the popup keeps its see-through one. */
    @Override
    public void setTheme(int resid) {
        super.setTheme(R.style.AppTheme_Popup);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent == null || intent == first) return;
        setIntent(intent);
        capture = captureOf(intent);
        if (capture == null || bridge == null) return;
        PluginHandle h = bridge.getPlugin("Langua");
        if (h != null && h.getInstance() instanceof LanguaPlugin) ((LanguaPlugin) h.getInstance()).emitCapture(capture);
    }

    /**
     * {kind: "text", text}, {kind: "image", imagePath}, {kind: "screen", text, context,
     * imagePath} (circled on the screen), or null. Other apps start this activity, so what they
     * send is checked: text is cut to a sensible length, and a shared picture must be a content://
     * link from another app (not a file path, and not one of La Langua's own files).
     */
    private JSObject captureOf(Intent i) {
        if (i == null || i.getAction() == null) return null;
        JSObject c = new JSObject();
        try {
            if (ACTION_SCREEN.equals(i.getAction())) {
                Capture.Pending p = Capture.take(i.getStringExtra(EXTRA_TOKEN));
                if (p == null) return null;
                c.put("kind", "screen");
                c.put("text", cut(p.text));
                c.put("context", cut(p.context));
                c.put("imagePath", p.imagePath);
                LanguaApp.log(this, "Popup: circled on the screen (" + p.text.length() + " characters)");
                return c;
            }
            if (Intent.ACTION_PROCESS_TEXT.equals(i.getAction())) {
                CharSequence t = i.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT);
                if (t == null) return null;
                c.put("kind", "text");
                c.put("text", cut(t.toString()));
                LanguaApp.log(this, "Popup: text selected (" + t.length() + " characters)");
                return c;
            }
            if (Intent.ACTION_SEND.equals(i.getAction())) {
                String type = i.getType() == null ? "" : i.getType();
                if (type.startsWith("image/")) {
                    Uri uri = Build.VERSION.SDK_INT >= 33 ? i.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class) : legacyStream(i);
                    if (uri == null) return null;
                    if (!fromOtherApp(uri)) {
                        LanguaApp.log(this, "Popup: refused a shared picture that isn't from another app");
                        return null;
                    }
                    File f = LanguaPlugin.copyToCache(this, uri, "shared");
                    c.put("kind", "image");
                    c.put("imagePath", f.getAbsolutePath());
                    LanguaApp.log(this, "Popup: picture shared");
                    return c;
                }
                CharSequence t = i.getCharSequenceExtra(Intent.EXTRA_TEXT);
                if (t == null) return null;
                c.put("kind", "text");
                c.put("text", cut(t.toString()));
                LanguaApp.log(this, "Popup: text shared (" + t.length() + " characters)");
                return c;
            }
        } catch (IOException | RuntimeException e) {
            LanguaApp.log(this, "Popup: couldn't take what was shared: " + e);
        }
        return null;
    }

    private static String cut(String s) {
        return s.length() > MAX_TEXT ? s.substring(0, MAX_TEXT) : s;
    }

    /** A content:// link that another app's provider serves (not a file:// path, not La Langua's own provider). */
    private boolean fromOtherApp(Uri uri) {
        if (!"content".equalsIgnoreCase(uri.getScheme())) return false;
        String authority = uri.getAuthority();
        if (authority == null) return false;
        try {
            ProviderInfo pi = getPackageManager().resolveContentProvider(authority, 0);
            return pi == null || !getPackageName().equals(pi.packageName);
        } catch (RuntimeException e) {
            return !authority.startsWith(getPackageName());
        }
    }

    @SuppressWarnings("deprecation")
    private static Uri legacyStream(Intent i) {
        return i.getParcelableExtra(Intent.EXTRA_STREAM);
    }
}
