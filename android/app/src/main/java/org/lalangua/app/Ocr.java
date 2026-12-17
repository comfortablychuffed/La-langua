// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.graphics.Rect;
import android.media.ExifInterface;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.io.File;
import java.io.IOException;

/**
 * Text in a picture (a screenshot of subtitles or a post, a photo of a TV or a page), read on
 * the phone by Google's ML Kit through Google Play services. Returns each word with its box, in
 * the picture's own coordinates turned upright, so the screen can outline the words on it.
 */
final class Ocr {
    interface Done {
        void ok(JSObject result);

        void fail(String message);
    }

    /** Pictures larger than this on their long side are read at half size (or less). */
    private static final int MAX_SIDE = 3000;

    private Ocr() {}

    static void read(Context ctx, File file, Done done) {
        Bitmap bmp;
        try {
            bmp = upright(file);
        } catch (IOException | RuntimeException | OutOfMemoryError e) {
            LanguaApp.log(ctx, "Couldn't open the picture: " + e);
            done.fail("Couldn't open the picture");
            return;
        }
        final int w = bmp.getWidth();
        final int h = bmp.getHeight();
        final TextRecognizer rec = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        rec.process(InputImage.fromBitmap(bmp, 0))
            .addOnSuccessListener(text -> {
                try {
                    done.ok(result(text, file, w, h));
                } catch (RuntimeException e) {
                    done.fail("Couldn't read the text: " + e.getMessage());
                } finally {
                    rec.close();
                }
            })
            .addOnFailureListener(e -> {
                rec.close();
                String m = String.valueOf(e.getMessage());
                LanguaApp.log(ctx, "Reading text failed: " + m);
                if (m.toLowerCase(java.util.Locale.ROOT).contains("download")) done.fail("The text reader is still being downloaded by Google Play services. Try again in a minute.");
                else done.fail("Couldn't read the text in that picture");
            });
    }

    /** Decodes the picture (smaller if it's huge) and turns it upright by its EXIF orientation. */
    private static Bitmap upright(File file) throws IOException {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(file.getPath(), bounds);
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw new IOException("Not a picture");
        int sample = 1;
        while (Math.max(bounds.outWidth, bounds.outHeight) / sample > MAX_SIDE) sample *= 2;
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inSampleSize = sample;
        Bitmap bmp = BitmapFactory.decodeFile(file.getPath(), o);
        if (bmp == null) throw new IOException("Not a picture");
        int degrees = 0;
        boolean flip = false;
        try {
            switch (new ExifInterface(file.getPath()).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
                case ExifInterface.ORIENTATION_ROTATE_90:
                    degrees = 90;
                    break;
                case ExifInterface.ORIENTATION_ROTATE_180:
                    degrees = 180;
                    break;
                case ExifInterface.ORIENTATION_ROTATE_270:
                    degrees = 270;
                    break;
                case ExifInterface.ORIENTATION_FLIP_HORIZONTAL:
                    flip = true;
                    break;
                case ExifInterface.ORIENTATION_TRANSPOSE:
                    degrees = 90;
                    flip = true;
                    break;
                case ExifInterface.ORIENTATION_TRANSVERSE:
                    degrees = 270;
                    flip = true;
                    break;
                case ExifInterface.ORIENTATION_FLIP_VERTICAL:
                    degrees = 180;
                    flip = true;
                    break;
                default:
                    break;
            }
        } catch (IOException ignored) {
            // no EXIF (screenshots): as decoded
        }
        if (degrees == 0 && !flip) return bmp;
        Matrix m = new Matrix();
        if (flip) m.postScale(-1, 1);
        m.postRotate(degrees);
        Bitmap turned = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
        if (turned != bmp) bmp.recycle();
        return turned;
    }

    private static JSObject result(Text text, File file, int width, int height) {
        JSArray words = new JSArray();
        int b = 0;
        for (Text.TextBlock block : text.getTextBlocks()) {
            int l = 0;
            for (Text.Line line : block.getLines()) {
                for (Text.Element el : line.getElements()) {
                    Rect r = el.getBoundingBox();
                    JSObject w = new JSObject();
                    w.put("text", el.getText());
                    w.put("block", b);
                    w.put("line", l);
                    if (r != null) {
                        w.put("x", r.left);
                        w.put("y", r.top);
                        w.put("w", r.width());
                        w.put("h", r.height());
                    }
                    words.put(w);
                }
                l++;
            }
            b++;
        }
        JSObject o = new JSObject();
        o.put("path", file.getAbsolutePath());
        o.put("width", width);
        o.put("height", height);
        o.put("words", words);
        o.put("text", text.getText());
        return o;
    }
}
