// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.Paint;
import android.graphics.Rect;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognizer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * The words in a picture of the screen, with their boxes, read on the phone by ML Kit (packed
 * into the app; La Langua has no internet access, so nothing it reads can leave the phone).
 * The whole screen is read while you draw; if the stroke finds nothing there, the part you
 * circled is read again on its own, larger, and turned dark-on-light if it was light-on-dark.
 */
final class ScreenText {
    interface Done {
        /** On the main thread. words is empty (never null) when nothing was read or it failed. */
        void done(List<Lasso.Word> words, Exception error);
    }

    private ScreenText() {}

    /** Reads the whole picture. The picture must stay alive until done is called. */
    static void read(TextRecognizer rec, Bitmap shot, Done done) {
        run(rec, shot, null, 1f, 0, 0, done);
    }

    /** Reads one part of the picture on its own (a closer look). */
    static void readPart(TextRecognizer rec, Bitmap shot, Rect part, Done done) {
        Rect r = new Rect(part);
        if (!r.intersect(0, 0, shot.getWidth(), shot.getHeight()) || r.width() < 8 || r.height() < 8) {
            done.done(Collections.emptyList(), null);
            return;
        }
        Bitmap img;
        float scale = r.width() < 900 ? 1.6f : 1f;
        try {
            Bitmap crop = Bitmap.createBitmap(shot, r.left, r.top, r.width(), r.height());
            img = crop;
            if (scale != 1f) {
                img = Bitmap.createScaledBitmap(crop, Math.round(r.width() * scale), Math.round(r.height() * scale), true);
                if (crop != shot && crop != img) crop.recycle();
            }
            if (isDark(img)) {
                Bitmap inv = inverted(img);
                if (img != shot) img.recycle();
                img = inv;
            }
        } catch (RuntimeException | OutOfMemoryError e) {
            done.done(Collections.emptyList(), e instanceof Exception ? (Exception) e : new RuntimeException(e));
            return;
        }
        run(rec, img, shot, scale, r.left, r.top, done);
    }

    /** owner: the picture img was cut from (img is freed after reading), or null when img is the picture itself. */
    private static void run(TextRecognizer rec, Bitmap img, Bitmap owner, float scale, int ox, int oy, Done done) {
        final Bitmap free = owner != null && img != owner ? img : null;
        try {
            rec.process(InputImage.fromBitmap(img, 0))
                .addOnSuccessListener(text -> {
                    List<Lasso.Word> words;
                    try {
                        words = words(text, scale, ox, oy);
                    } catch (RuntimeException e) {
                        words = Collections.emptyList();
                    }
                    if (free != null) free.recycle();
                    done.done(words, null);
                })
                .addOnFailureListener(e -> {
                    if (free != null) free.recycle();
                    done.done(Collections.emptyList(), e);
                });
        } catch (RuntimeException e) {
            if (free != null) free.recycle();
            done.done(Collections.emptyList(), e);
        }
    }

    static List<Lasso.Word> words(Text text, float scale, int ox, int oy) {
        List<Lasso.Word> out = new ArrayList<>();
        int b = 0, line = 0, idx = 0;
        for (Text.TextBlock block : text.getTextBlocks()) {
            for (Text.Line l : block.getLines()) {
                for (Text.Element el : l.getElements()) {
                    Rect r = el.getBoundingBox();
                    if (r == null || el.getText() == null || el.getText().trim().isEmpty()) continue;
                    out.add(new Lasso.Word(el.getText().trim(), ox + r.left / scale, oy + r.top / scale, ox + r.right / scale, oy + r.bottom / scale, b, line, idx++));
                }
                line++;
            }
            b++;
        }
        return out;
    }

    /** Mostly dark (light text on a dark background), by a grid of samples. */
    static boolean isDark(Bitmap bmp) {
        int w = bmp.getWidth(), h = bmp.getHeight();
        if (w <= 0 || h <= 0) return false;
        double sum = 0;
        int count = 0;
        for (int gy = 0; gy < 24; gy++) {
            for (int gx = 0; gx < 24; gx++) {
                int c = bmp.getPixel(Math.min(w - 1, (int) ((gx + 0.5) * w / 24)), Math.min(h - 1, (int) ((gy + 0.5) * h / 24)));
                sum += (0.299 * ((c >> 16) & 0xff) + 0.587 * ((c >> 8) & 0xff) + 0.114 * (c & 0xff)) / 255.0;
                count++;
            }
        }
        return sum / count < 0.42;
    }

    /** Mostly one flat dark color: the app blocked the capture (Android leaves it black). */
    static boolean isBlank(Bitmap bmp) {
        int w = bmp.getWidth(), h = bmp.getHeight();
        if (w <= 0 || h <= 0) return true;
        int dark = 0, count = 0;
        for (int gy = 0; gy < 16; gy++) {
            for (int gx = 0; gx < 16; gx++) {
                int c = bmp.getPixel(Math.min(w - 1, (int) ((gx + 0.5) * w / 16)), Math.min(h - 1, (int) ((gy + 0.5) * h / 16)));
                if (((c >> 16) & 0xff) < 8 && ((c >> 8) & 0xff) < 8 && (c & 0xff) < 8) dark++;
                count++;
            }
        }
        return dark > count * 0.97;
    }

    private static Bitmap inverted(Bitmap src) {
        Bitmap out = Bitmap.createBitmap(src.getWidth(), src.getHeight(), Bitmap.Config.ARGB_8888);
        Paint p = new Paint();
        p.setColorFilter(new ColorMatrixColorFilter(new ColorMatrix(new float[] {
            -1, 0, 0, 0, 255,
            0, -1, 0, 0, 255,
            0, 0, -1, 0, 255,
            0, 0, 0, 1, 0,
        })));
        new Canvas(out).drawBitmap(src, 0, 0, p);
        return out;
    }
}
