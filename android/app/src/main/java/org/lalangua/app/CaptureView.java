// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.widget.FrameLayout;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * The frozen screen: the picture of the screen as it was, a little dimmed, to circle, underline
 * or tap words on. The stroke is drawn as you go; the words it picks light up before the popup
 * opens. ✕ (or Back) cancels; "Type it" opens the popup with an empty box.
 */
@SuppressLint("ViewConstructor")
final class CaptureView extends FrameLayout {
    interface Listener {
        /** A finished stroke: n points (x0, y0, ...) in the picture's pixels. */
        void stroke(float[] xy, int n);

        void cancel();

        void typeIt();
    }

    static final String HINT = "Circle, underline or tap a word";

    private final Bitmap shot;
    /** The screen's size, in the same units as touches (getRawX/Y). */
    private final Rect screen;
    private final float toPicX;
    private final float toPicY;
    private final Listener listener;
    private final float dp;
    private final Paint picPaint = new Paint(Paint.FILTER_BITMAP_FLAG);
    private final Paint edge = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint ink = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint lit = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint litEdge = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path = new Path();
    private final TextView hint;
    private float[] pts = new float[512];
    private int n;
    private final List<RectF> picked = new ArrayList<>();
    private final int[] loc = new int[2];

    CaptureView(Context ctx, Bitmap shot, Rect screen, int topInset, int bottomInset, Listener listener) {
        super(ctx);
        this.shot = shot;
        this.screen = screen;
        this.listener = listener;
        toPicX = shot.getWidth() / (float) Math.max(1, screen.width());
        toPicY = shot.getHeight() / (float) Math.max(1, screen.height());
        dp = ctx.getResources().getDisplayMetrics().density;
        setWillNotDraw(false);
        setFocusable(true);
        setFocusableInTouchMode(true);

        edge.setColor(0xE6FFFFFF);
        edge.setStyle(Paint.Style.STROKE);
        edge.setStrokeWidth(8 * dp);
        edge.setStrokeCap(Paint.Cap.ROUND);
        edge.setStrokeJoin(Paint.Join.ROUND);
        ink.setColor(0xFFC2502B);
        ink.setStyle(Paint.Style.STROKE);
        ink.setStrokeWidth(4.5f * dp);
        ink.setStrokeCap(Paint.Cap.ROUND);
        ink.setStrokeJoin(Paint.Join.ROUND);
        lit.setColor(0x52C2502B);
        litEdge.setColor(0xFFC2502B);
        litEdge.setStyle(Paint.Style.STROKE);
        litEdge.setStrokeWidth(2 * dp);

        hint = pill(ctx, HINT, 0xD9222222, Color.WHITE);
        LayoutParams hp = new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        hp.topMargin = topInset + Math.round(14 * dp);
        addView(hint, hp);

        TextView close = pill(ctx, "✕", 0xD9222222, Color.WHITE);
        close.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        close.setContentDescription("Cancel");
        int s = Math.round(46 * dp);
        close.setMinWidth(s);
        close.setMinHeight(s);
        close.setPadding(0, 0, 0, 0);
        close.setOnClickListener(v -> listener.cancel());
        LayoutParams cp = new LayoutParams(s, s, Gravity.TOP | Gravity.END);
        cp.topMargin = topInset + Math.round(64 * dp);
        cp.rightMargin = Math.round(14 * dp);
        addView(close, cp);

        TextView type = pill(ctx, "Type it", 0xF2FFF6E8, 0xFF7A2E16);
        type.setTypeface(Typeface.DEFAULT_BOLD);
        type.setOnClickListener(v -> listener.typeIt());
        LayoutParams tp = new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        tp.bottomMargin = bottomInset + Math.round(22 * dp);
        addView(type, tp);
    }

    private TextView pill(Context ctx, String text, int bg, int fg) {
        TextView t = new TextView(ctx);
        t.setText(text);
        t.setTextColor(fg);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        t.setGravity(Gravity.CENTER);
        int px = Math.round(16 * dp), py = Math.round(10 * dp);
        t.setPadding(px, py, px, py);
        GradientDrawable d = new GradientDrawable();
        d.setColor(bg);
        d.setCornerRadius(100 * dp);
        t.setBackground(d);
        return t;
    }

    void setHint(String text) {
        hint.setText(text);
    }

    /** Light up the picked words (their boxes in picture pixels). */
    void showPicked(List<Lasso.Word> words) {
        picked.clear();
        for (Lasso.Word w : words) {
            float pad = 3 * dp;
            picked.add(new RectF(w.l / toPicX - pad, w.t / toPicY - pad, w.r / toPicX + pad, w.b / toPicY + pad));
        }
        invalidate();
    }

    /** Ready for another try. */
    void clearStroke() {
        path.reset();
        n = 0;
        picked.clear();
        invalidate();
    }

    @Override
    protected void onDraw(Canvas c) {
        getLocationOnScreen(loc);
        c.save();
        c.translate(screen.left - loc[0], screen.top - loc[1]);
        c.drawBitmap(shot, null, new Rect(0, 0, screen.width(), screen.height()), picPaint);
        c.drawColor(0x26000000);
        float r = 6 * dp;
        for (RectF f : picked) {
            c.drawRoundRect(f, r, r, lit);
            c.drawRoundRect(f, r, r, litEdge);
        }
        c.restore();
        c.drawPath(path, edge);
        c.drawPath(path, ink);
    }

    @SuppressLint("ClickableViewAccessibility")
    @Override
    public boolean onTouchEvent(MotionEvent e) {
        if (e.getPointerCount() > 1 && e.getActionMasked() != MotionEvent.ACTION_UP) return true;
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                clearStroke();
                setHint(HINT);
                add(e.getRawX(), e.getRawY(), e.getX(), e.getY(), true);
                return true;
            case MotionEvent.ACTION_MOVE: {
                float offX = e.getRawX() - e.getX(), offY = e.getRawY() - e.getY();
                for (int h = 0; h < e.getHistorySize(); h++) {
                    float x = e.getHistoricalX(h), y = e.getHistoricalY(h);
                    add(x + offX, y + offY, x, y, false);
                }
                add(e.getRawX(), e.getRawY(), e.getX(), e.getY(), false);
                invalidate();
                return true;
            }
            case MotionEvent.ACTION_UP:
                add(e.getRawX(), e.getRawY(), e.getX(), e.getY(), false);
                invalidate();
                if (n > 0) listener.stroke(Arrays.copyOf(pts, 2 * n), n);
                return true;
            case MotionEvent.ACTION_CANCEL:
                clearStroke();
                return true;
            default:
                return true;
        }
    }

    /** One point: raw (screen) for picking words, local for drawing the line. */
    private void add(float rawX, float rawY, float x, float y, boolean first) {
        float px = (rawX - screen.left) * toPicX, py = (rawY - screen.top) * toPicY;
        if (n > 0) {
            float dx = px - pts[2 * n - 2], dy = py - pts[2 * n - 1];
            if (dx * dx + dy * dy < 4) return;
        }
        if (2 * n + 2 > pts.length) {
            if (pts.length >= 16384) return;
            pts = Arrays.copyOf(pts, pts.length * 2);
        }
        pts[2 * n] = px;
        pts[2 * n + 1] = py;
        n++;
        if (first) path.moveTo(x, y);
        else path.lineTo(x, y);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        if (e.getKeyCode() == KeyEvent.KEYCODE_BACK || e.getKeyCode() == KeyEvent.KEYCODE_ESCAPE) {
            if (e.getAction() == KeyEvent.ACTION_UP) listener.cancel();
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    @Override
    protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        requestFocus();
        BackHook.attach(this, listener::cancel);
    }

    @Override
    protected void onDetachedFromWindow() {
        BackHook.detach(this);
        super.onDetachedFromWindow();
    }
}
