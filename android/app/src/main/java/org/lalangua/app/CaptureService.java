// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.KeyguardManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Insets;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.hardware.HardwareBuffer;
import android.media.AudioManager;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.view.Display;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.KeyEvent;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.widget.Toast;
import androidx.annotation.NonNull;
import androidx.annotation.RequiresApi;
import androidx.core.content.ContextCompat;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * "Circle to look up": La Langua's accessibility service (Android 11 and later).
 *
 * <p>Tap the floating bubble, or hold the chosen volume button: the screen is captured once and
 * shown frozen. Circle, underline or tap words on it; they are read on the phone (ML Kit, packed
 * into the app) and the look-up popup opens with them in a box you can fix, and Add.
 *
 * <p>What it can and can't do, on purpose: it asks Android for no screen content and no events
 * (it can't read or follow what you do in other apps); it takes a picture of the screen only
 * when you tap the bubble or hold the button; the picture stays in memory, and a small crop of
 * what you circled is kept for the popup and deleted within minutes. Button presses pass through
 * it only while the volume option is on, and it acts on nothing but the volume button you chose.
 * The app has no internet permission, so nothing it sees can leave the phone.
 */
@RequiresApi(30)
public class CaptureService extends AccessibilityService implements Capture.Running {
    /** How long to hold the volume button. */
    private static final long HOLD_MS = 500;
    /** The frozen screen closes by itself after this long without a stroke. */
    private static final long IDLE_MS = 60_000;
    /** AccessibilityService.ERROR_TAKE_SCREENSHOT_SECURE_WINDOW (Android 14). */
    private static final int SECURE_WINDOW = 6;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private WindowManager wm;
    private float dp;
    private TextRecognizer recognizer;

    private Bubble bubble;
    private WindowManager.LayoutParams bubbleLp;
    private boolean bubbleLogged;

    // one capture at a time; session numbers drop callbacks from an earlier one
    private boolean capturing;
    private int session;
    private Bitmap shot;
    private CaptureView view;
    private List<Lasso.Word> words;
    private float[] waitingXy;
    private int waitingN;

    // the volume button
    private boolean volumeOn;
    private int holdKey = KeyEvent.KEYCODE_VOLUME_UP;
    private boolean keyDown;
    private boolean keyFired;
    private final Runnable holdFired = () -> {
        keyFired = true;
        start("volume button");
    };

    private final Runnable idle = () -> {
        LanguaApp.log(this, "Circle to look up: closed after a minute without a stroke");
        cancel();
    };

    private final Runnable bubbleBack = this::showBubble;

    private final BroadcastReceiver screenEvents = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            if (Intent.ACTION_SCREEN_OFF.equals(i.getAction())) {
                main.removeCallbacks(holdFired);
                keyDown = false;
                cancel();
            }
            showBubble();
        }
    };

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        dp = getResources().getDisplayMetrics().density;
        IntentFilter f = new IntentFilter();
        f.addAction(Intent.ACTION_SCREEN_OFF);
        f.addAction(Intent.ACTION_SCREEN_ON);
        f.addAction(Intent.ACTION_USER_PRESENT);
        ContextCompat.registerReceiver(this, screenEvents, f, ContextCompat.RECEIVER_NOT_EXPORTED);
        Capture.running = this;
        LanguaApp.log(this, "Circle to look up: on");
        // pictures of what was circled left from before (the app was stopped meanwhile)
        io.execute(() -> deleteCrops(0));
        apply();
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        // none asked for
    }

    @Override
    public void onInterrupt() {
        // nothing spoken or shown to interrupt
    }

    @Override
    public boolean onUnbind(Intent intent) {
        shutDown();
        return super.onUnbind(intent);
    }

    @Override
    public void onDestroy() {
        shutDown();
        super.onDestroy();
    }

    private boolean shut;

    private void shutDown() {
        if (shut) return;
        shut = true;
        if (Capture.running == this) Capture.running = null;
        LanguaApp.log(this, "Circle to look up: off");
        cancel();
        removeBubble();
        main.removeCallbacksAndMessages(null);
        try {
            unregisterReceiver(screenEvents);
        } catch (RuntimeException ignored) {
            // not registered
        }
        if (recognizer != null) {
            recognizer.close();
            recognizer = null;
        }
        io.shutdown();
    }

    @Override
    public void onConfigurationChanged(@NonNull Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        // turned or folded: the frozen picture no longer fits the screen
        cancel();
        if (bubble != null) {
            removeBubble();
            showBubble();
        }
    }

    // ---- settings ------------------------------------------------------------------------------

    @Override
    public void apply() {
        if (shut) return;
        SharedPreferences p = Capture.prefs(this);
        volumeOn = p.getBoolean(Capture.K_VOLUME, false);
        holdKey = "down".equals(p.getString(Capture.K_KEY, "up")) ? KeyEvent.KEYCODE_VOLUME_DOWN : KeyEvent.KEYCODE_VOLUME_UP;
        // button presses pass through the service only while the volume option is on
        AccessibilityServiceInfo info = getServiceInfo();
        if (info != null) {
            int flags = volumeOn ? info.flags | AccessibilityServiceInfo.FLAG_REQUEST_FILTER_KEY_EVENTS : info.flags & ~AccessibilityServiceInfo.FLAG_REQUEST_FILTER_KEY_EVENTS;
            if (flags != info.flags) {
                info.flags = flags;
                setServiceInfo(info);
            }
        }
        if (!volumeOn) {
            main.removeCallbacks(holdFired);
            keyDown = false;
        }
        removeBubble();
        showBubble();
    }

    @Override
    public void popupChanged() {
        main.removeCallbacks(bubbleBack);
        showBubble();
    }

    // ---- the bubble ----------------------------------------------------------------------------

    private void showBubble() {
        if (shut || wm == null) return;
        boolean want = Capture.prefs(this).getBoolean(Capture.K_BUBBLE, true) && !capturing && !Capture.popupOpen && screenUsable();
        if (want && bubble == null) addBubble();
        else if (!want && bubble != null) removeBubble();
    }

    private void addBubble() {
        bubble = new Bubble(this, new Bubble.Listener() {
            @Override
            public void tapped() {
                start("bubble");
            }

            @Override
            public void dragged(int x, int y, boolean done) {
                moveBubble(x, y, done);
            }

            @Override
            public int[] position() {
                return new int[] { bubbleLp.x, bubbleLp.y };
            }
        });
        int size = Math.round(Bubble.SIZE_DP * dp);
        bubbleLp = new WindowManager.LayoutParams(size, size, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT);
        bubbleLp.gravity = Gravity.TOP | Gravity.START;
        bubbleLp.setFitInsetsTypes(0);
        bubbleLp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
        Rect s = screen();
        SharedPreferences p = Capture.prefs(this);
        boolean right = p.getInt(Capture.K_SIDE, 1) == 1;
        bubbleLp.x = right ? s.width() - size : 0;
        bubbleLp.y = clampY(Math.round(p.getFloat(Capture.K_Y, 0.4f) * s.height()), size);
        try {
            wm.addView(bubble, bubbleLp);
            if (!bubbleLogged) {
                bubbleLogged = true;
                LanguaApp.log(this, "Circle to look up: bubble at " + (bubbleLp.x + size / 2) + "," + (bubbleLp.y + size / 2));
            }
        } catch (RuntimeException e) {
            LanguaApp.log(this, "Circle to look up: couldn't show the bubble: " + e);
            bubble = null;
        }
    }

    private void removeBubble() {
        if (bubble == null) return;
        try {
            wm.removeViewImmediate(bubble);
        } catch (RuntimeException ignored) {
            // already gone
        }
        bubble = null;
    }

    private void moveBubble(int x, int y, boolean done) {
        if (bubble == null) return;
        Rect s = screen();
        int size = bubbleLp.width;
        bubbleLp.x = Math.max(0, Math.min(x, s.width() - size));
        bubbleLp.y = clampY(y, size);
        if (done) {
            boolean right = bubbleLp.x + size / 2 > s.width() / 2;
            bubbleLp.x = right ? s.width() - size : 0;
            Capture.prefs(this).edit().putInt(Capture.K_SIDE, right ? 1 : 0).putFloat(Capture.K_Y, bubbleLp.y / (float) Math.max(1, s.height())).apply();
            LanguaApp.log(this, "Circle to look up: bubble moved to " + (bubbleLp.x + size / 2) + "," + (bubbleLp.y + size / 2));
        }
        try {
            wm.updateViewLayout(bubble, bubbleLp);
        } catch (RuntimeException ignored) {
            // removed meanwhile
        }
    }

    private int clampY(int y, int size) {
        Rect s = screen();
        Insets bars = bars();
        return Math.max(bars.top, Math.min(y, s.height() - bars.bottom - size));
    }

    /** The whole screen, as it's turned now (the same units as touches and the screen picture). */
    private Rect screen() {
        return wm.getMaximumWindowMetrics().getBounds();
    }

    /** Status bar, navigation bar and camera cutout, to keep the bubble and buttons clear of them. */
    private Insets bars() {
        try {
            return wm.getMaximumWindowMetrics().getWindowInsets().getInsetsIgnoringVisibility(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
        } catch (RuntimeException e) {
            return Insets.NONE;
        }
    }

    // ---- the volume button -----------------------------------------------------------------------

    @Override
    protected boolean onKeyEvent(KeyEvent e) {
        if (!volumeOn || e.getKeyCode() != holdKey) return false;
        if (e.getAction() == KeyEvent.ACTION_DOWN) {
            if (e.getRepeatCount() > 0) return keyDown;
            if (capturing || Capture.popupOpen || !screenUsable() || inCall()) return false;
            keyDown = true;
            keyFired = false;
            main.postDelayed(holdFired, HOLD_MS);
            return true;
        }
        if (e.getAction() == KeyEvent.ACTION_UP) {
            if (!keyDown) return false;
            keyDown = false;
            main.removeCallbacks(holdFired);
            // a quick press: what the button does anyway
            if (!keyFired) changeVolume(e.getKeyCode());
            return true;
        }
        return false;
    }

    private void changeVolume(int code) {
        AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
        if (am == null) return;
        try {
            am.adjustSuggestedStreamVolume(code == KeyEvent.KEYCODE_VOLUME_UP ? AudioManager.ADJUST_RAISE : AudioManager.ADJUST_LOWER,
                AudioManager.USE_DEFAULT_STREAM_TYPE, AudioManager.FLAG_SHOW_UI);
        } catch (RuntimeException ignored) {
            // Do Not Disturb can refuse a change to the ringer
        }
    }

    private boolean inCall() {
        AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
        return am != null && am.getMode() != AudioManager.MODE_NORMAL;
    }

    private boolean screenUsable() {
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        KeyguardManager km = (KeyguardManager) getSystemService(KEYGUARD_SERVICE);
        return (pm == null || pm.isInteractive()) && (km == null || !km.isKeyguardLocked());
    }

    // ---- a capture ---------------------------------------------------------------------------------

    /** Capture the screen and freeze it to circle on. */
    void start(String trigger) {
        if (shut || capturing || Capture.popupOpen || !screenUsable()) return;
        capturing = true;
        final int my = ++session;
        words = null;
        waitingXy = null;
        LanguaApp.log(this, "Circle to look up: started (" + trigger + ")");
        boolean hadBubble = bubble != null;
        // the bubble must not be in the picture
        removeBubble();
        main.postDelayed(() -> {
            if (my == session && capturing) shoot(my, 0);
        }, hadBubble ? 160 : 40);
    }

    private void shoot(int my, int attempt) {
        try {
            takeScreenshot(Display.DEFAULT_DISPLAY, getMainExecutor(), new TakeScreenshotCallback() {
                @Override
                public void onSuccess(@NonNull ScreenshotResult r) {
                    Bitmap pic = null;
                    HardwareBuffer hb = r.getHardwareBuffer();
                    try {
                        Bitmap hw = Bitmap.wrapHardwareBuffer(hb, r.getColorSpace());
                        if (hw != null) {
                            pic = hw.copy(Bitmap.Config.ARGB_8888, false);
                            hw.recycle();
                        }
                    } catch (RuntimeException | OutOfMemoryError e) {
                        LanguaApp.log(CaptureService.this, "Circle to look up: couldn't copy the picture: " + e);
                    } finally {
                        hb.close();
                    }
                    if (my != session || !capturing) return;
                    if (pic == null) fail("Couldn't capture the screen");
                    else freeze(my, pic);
                }

                @Override
                public void onFailure(int code) {
                    if (my != session || !capturing) return;
                    if (code == ERROR_TAKE_SCREENSHOT_INTERVAL_TIME_SHORT && attempt < 2) {
                        main.postDelayed(() -> {
                            if (my == session && capturing) shoot(my, attempt + 1);
                        }, 400);
                        return;
                    }
                    LanguaApp.log(CaptureService.this, "Circle to look up: Android didn't give the picture (code " + code + ")");
                    fail(code == SECURE_WINDOW ? "This app doesn't allow screen capture" : "Couldn't capture the screen");
                }
            });
        } catch (RuntimeException e) {
            LanguaApp.log(this, "Circle to look up: capture failed: " + e);
            fail("Couldn't capture the screen");
        }
    }

    private void freeze(int my, Bitmap pic) {
        // all black: probably an app that blocks screen capture (streaming video, banking).
        // Decided once the reading finds no text, so a dark screen with subtitles still works.
        final boolean blank = ScreenText.isBlank(pic);
        shot = pic;
        Rect s = screen();
        Insets bars = bars();
        view = new CaptureView(this, pic, new Rect(0, 0, s.width(), s.height()), bars.top, bars.bottom, new CaptureView.Listener() {
            @Override
            public void stroke(float[] xy, int n) {
                onStroke(my, xy, n);
            }

            @Override
            public void cancel() {
                CaptureService.this.cancel();
            }

            @Override
            public void typeIt() {
                if (my == session && capturing) handOff(null);
            }
        });
        WindowManager.LayoutParams lp = new WindowManager.LayoutParams(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.OPAQUE);
        lp.gravity = Gravity.TOP | Gravity.START;
        lp.setFitInsetsTypes(0);
        lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
        lp.windowAnimations = 0;
        lp.setTitle("La Langua: circle a word");
        try {
            wm.addView(view, lp);
        } catch (RuntimeException e) {
            LanguaApp.log(this, "Circle to look up: couldn't show the frozen screen: " + e);
            view = null;
            fail("Couldn't show the screen to circle on");
            return;
        }
        final CaptureView shown = view;
        shown.post(() -> shown.performHapticFeedback(HapticFeedbackConstants.CONFIRM));
        main.postDelayed(idle, IDLE_MS);
        // read the screen's text while you draw
        final long t0 = SystemClock.uptimeMillis();
        ScreenText.read(recognizer(), pic, (ws, err) -> {
            if (my != session || !capturing) return;
            words = ws;
            LanguaApp.log(this, "Circle to look up: read " + ws.size() + " words in " + (SystemClock.uptimeMillis() - t0) + " ms" + (err == null ? "" : " (" + err.getMessage() + ")"));
            if (ws.isEmpty() && blank) {
                LanguaApp.log(this, "Circle to look up: the picture was black (the app blocks screen capture)");
                fail("This app blocks screen capture. A photo of the screen works: Look up → camera.");
                return;
            }
            if (waitingXy != null) {
                float[] xy = waitingXy;
                waitingXy = null;
                pick(my, xy, waitingN);
            }
        });
    }

    private TextRecognizer recognizer() {
        if (recognizer == null) recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        return recognizer;
    }

    private void onStroke(int my, float[] xy, int n) {
        if (my != session || !capturing || view == null) return;
        main.removeCallbacks(idle);
        main.postDelayed(idle, IDLE_MS);
        if (words == null) {
            // still reading: pick when it's done
            waitingXy = xy;
            waitingN = n;
            view.setHint("Reading the screen…");
            return;
        }
        pick(my, xy, n);
    }

    private void pick(int my, float[] xy, int n) {
        Lasso.Pick p = Lasso.pick(words, xy, n, dp);
        if (!p.isEmpty()) {
            picked(my, p);
            return;
        }
        // nothing in the whole-screen reading there: read that part on its own, closer
        Rect part = strokeBox(xy, n, Math.round(28 * dp));
        view.setHint("Looking closer…");
        ScreenText.readPart(recognizer(), shot, part, (ws, err) -> {
            if (my != session || !capturing || view == null) return;
            Lasso.Pick q = Lasso.pick(ws, xy, n, dp);
            LanguaApp.log(this, "Circle to look up: closer look read " + ws.size() + " words, picked " + q.words.size());
            if (!q.isEmpty()) {
                picked(my, q);
            } else {
                view.clearStroke();
                view.setHint("No text there. Try again, or Type it");
            }
        });
    }

    private void picked(int my, Lasso.Pick p) {
        LanguaApp.log(this, "Circle to look up: picked " + p.words.size() + " word(s) by " + p.kind + (p.context.isEmpty() ? "" : ", with its sentence"));
        view.showPicked(p.words);
        view.setHint("Got it");
        main.postDelayed(() -> {
            if (my == session && capturing) handOff(p);
        }, 260);
    }

    /** Closes the frozen screen and opens the popup with what was picked (or an empty box). */
    private void handOff(Lasso.Pick p) {
        final Bitmap pic = shot;
        final String text = p == null ? "" : p.text;
        final String context = p == null ? "" : p.context;
        final Rect area = p == null || p.isEmpty() || pic == null ? null : cropArea(p, pic);
        close();
        if (area == null) {
            openPopup(text, context, "");
            return;
        }
        try {
            io.execute(() -> {
                String path = saveCrop(pic, area);
                main.post(() -> openPopup(text, context, path));
            });
        } catch (RuntimeException e) {
            // shutting down: no picture
            openPopup(text, context, "");
        }
    }

    private void openPopup(String text, String context, String imagePath) {
        if (shut) return;
        String token = Capture.put(new Capture.Pending(text, context, imagePath));
        try {
            startActivity(new Intent(this, PopupActivity.class)
                .setAction(PopupActivity.ACTION_SCREEN)
                .putExtra(PopupActivity.EXTRA_TOKEN, token)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (RuntimeException e) {
            LanguaApp.log(this, "Circle to look up: couldn't open the popup: " + e);
            toast("Couldn't open La Langua");
        }
        // the bubble comes back when the popup closes; or now, if it never opened
        main.postDelayed(bubbleBack, 5000);
    }

    /** The picked words' area with some room around them, in the picture. */
    private static Rect cropArea(Lasso.Pick p, Bitmap pic) {
        float h = 0;
        for (Lasso.Word w : p.words) h = Math.max(h, w.h());
        int padX = Math.round(Math.max(h * 2f, 24)), padY = Math.round(Math.max(h * 0.9f, 12));
        Rect r = new Rect(Math.round(p.l) - padX, Math.round(p.t) - padY, Math.round(p.r) + padX, Math.round(p.b) + padY);
        if (!r.intersect(0, 0, pic.getWidth(), pic.getHeight()) || r.width() < 2 || r.height() < 2) return null;
        return r;
    }

    /** How long the picture of what was circled is kept (the popup shows it). */
    private static final long CROP_KEEP_MS = 10 * 60_000L;

    /** Deletes pictures of what was circled that are older than ms. Background thread. */
    private void deleteCrops(long ms) {
        File[] old = new File(getCacheDir(), "pictures").listFiles((d, name) -> name.startsWith("capture-"));
        long now = System.currentTimeMillis();
        if (old != null) for (File o : old) if (now - o.lastModified() >= ms && o.exists() && !o.delete()) LanguaApp.log(this, "Couldn't delete an old capture");
    }

    /** Keeps a small picture of what was circled for the popup, deleted after CROP_KEEP_MS. Background thread. */
    private String saveCrop(Bitmap pic, Rect area) {
        File dir = new File(getCacheDir(), "pictures");
        if (!dir.isDirectory() && !dir.mkdirs()) return "";
        deleteCrops(CROP_KEEP_MS);
        long now = System.currentTimeMillis();
        main.postDelayed(() -> {
            try {
                io.execute(() -> deleteCrops(CROP_KEEP_MS));
            } catch (RuntimeException ignored) {
                // shut down: the next start deletes them
            }
        }, CROP_KEEP_MS + 1000);
        try {
            Bitmap crop = Bitmap.createBitmap(pic, area.left, area.top, area.width(), area.height());
            float s = Math.min(1f, 1080f / Math.max(1, area.width()));
            Bitmap out = s < 1f ? Bitmap.createScaledBitmap(crop, Math.max(1, Math.round(area.width() * s)), Math.max(1, Math.round(area.height() * s)), true) : crop;
            File f = new File(dir, "capture-" + now + ".jpg");
            try (FileOutputStream os = new FileOutputStream(f)) {
                out.compress(Bitmap.CompressFormat.JPEG, 82, os);
            }
            return f.getAbsolutePath();
        } catch (IOException | RuntimeException | OutOfMemoryError e) {
            LanguaApp.log(this, "Circle to look up: couldn't keep the picture: " + e);
            return "";
        }
    }

    private static Rect strokeBox(float[] xy, int n, int pad) {
        float l = Float.MAX_VALUE, t = Float.MAX_VALUE, r = -Float.MAX_VALUE, b = -Float.MAX_VALUE;
        for (int i = 0; i < n; i++) {
            l = Math.min(l, xy[2 * i]);
            r = Math.max(r, xy[2 * i]);
            t = Math.min(t, xy[2 * i + 1]);
            b = Math.max(b, xy[2 * i + 1]);
        }
        return new Rect(Math.round(l) - pad, Math.round(t) - pad, Math.round(r) + pad, Math.round(b) + pad);
    }

    /** Ends the capture: the frozen screen goes, the picture is let go. The bubble stays hidden. */
    private void close() {
        main.removeCallbacks(idle);
        session++;
        capturing = false;
        waitingXy = null;
        words = null;
        shot = null;
        if (view != null) {
            try {
                wm.removeViewImmediate(view);
            } catch (RuntimeException ignored) {
                // already gone
            }
            view = null;
        }
    }

    /** Cancel (✕, Back, screen off, a minute idle): back to the app underneath. */
    private void cancel() {
        if (!capturing) return;
        close();
        LanguaApp.log(this, "Circle to look up: cancelled");
        showBubble();
    }

    private void fail(String message) {
        close();
        toast(message);
        showBubble();
    }

    private void toast(String message) {
        try {
            Toast.makeText(this, message, Toast.LENGTH_LONG).show();
        } catch (RuntimeException ignored) {
            // no toast: it's in the log
        }
    }
}
