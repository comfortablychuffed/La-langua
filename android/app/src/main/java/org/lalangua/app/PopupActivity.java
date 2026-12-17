// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import android.content.Intent;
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
 * The look-up popup over other apps. Started from the text-selection menu ("La Langua") or the
 * share sheet (text, or a screenshot), it shows the same screens as the app in a sheet over the
 * app you were in, and closes back to it.
 */
public class PopupActivity extends BridgeActivity {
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

    /** {kind: "text", text} or {kind: "image", imagePath}, or null. */
    private JSObject captureOf(Intent i) {
        if (i == null || i.getAction() == null) return null;
        JSObject c = new JSObject();
        try {
            if (Intent.ACTION_PROCESS_TEXT.equals(i.getAction())) {
                CharSequence t = i.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT);
                if (t == null) return null;
                c.put("kind", "text");
                c.put("text", t.toString());
                LanguaApp.log(this, "Popup: text selected (" + t.length() + " characters)");
                return c;
            }
            if (Intent.ACTION_SEND.equals(i.getAction())) {
                String type = i.getType() == null ? "" : i.getType();
                if (type.startsWith("image/")) {
                    Uri uri = Build.VERSION.SDK_INT >= 33 ? i.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class) : legacyStream(i);
                    if (uri == null) return null;
                    File f = LanguaPlugin.copyToCache(this, uri, "shared");
                    c.put("kind", "image");
                    c.put("imagePath", f.getAbsolutePath());
                    LanguaApp.log(this, "Popup: picture shared");
                    return c;
                }
                CharSequence t = i.getCharSequenceExtra(Intent.EXTRA_TEXT);
                if (t == null) return null;
                c.put("kind", "text");
                c.put("text", t.toString());
                LanguaApp.log(this, "Popup: text shared (" + t.length() + " characters)");
                return c;
            }
        } catch (IOException | RuntimeException e) {
            LanguaApp.log(this, "Popup: couldn't take what was shared: " + e);
        }
        return null;
    }

    @SuppressWarnings("deprecation")
    private static Uri legacyStream(Intent i) {
        return i.getParcelableExtra(Intent.EXTRA_STREAM);
    }
}
