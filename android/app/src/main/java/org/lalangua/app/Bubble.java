// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.DashPathEffect;
import android.graphics.Paint;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;

/**
 * The floating La Langua button over other apps: tap it to circle a word on the screen; drag it
 * anywhere (it settles at the nearest side). It fades a little when not in use.
 */
@SuppressLint("ViewConstructor")
final class Bubble extends View {
    interface Listener {
        void tapped();

        /** Dragged to (x, y), the window's new top-left corner on the screen; done is true when let go. */
        void dragged(int x, int y, boolean done);

        /** The window's top-left corner now. */
        int[] position();
    }

    static final int SIZE_DP = 52;
    private static final long FADE_AFTER_MS = 2500;

    private final Listener listener;
    private final float dp;
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint mark = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint dot = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final int slop;
    private float downX;
    private float downY;
    private int startX;
    private int startY;
    private boolean dragging;
    private final Runnable fade = () -> animate().alpha(0.55f).setDuration(400).start();

    Bubble(Context ctx, Listener listener) {
        super(ctx);
        this.listener = listener;
        dp = ctx.getResources().getDisplayMetrics().density;
        slop = ViewConfiguration.get(ctx).getScaledTouchSlop();
        fill.setColor(0xF2C2502B);
        ring.setColor(0x66FFFFFF);
        ring.setStyle(Paint.Style.STROKE);
        ring.setStrokeWidth(1.5f * dp);
        mark.setColor(0xFFFFF6E8);
        mark.setStyle(Paint.Style.STROKE);
        mark.setStrokeWidth(2.2f * dp);
        mark.setStrokeCap(Paint.Cap.ROUND);
        mark.setPathEffect(new DashPathEffect(new float[] { 3.2f * dp, 2.6f * dp }, 0));
        dot.setColor(0xFFFFF6E8);
        setContentDescription("La Langua: circle a word on the screen");
        setFocusable(false);
        setClickable(true);
        rest();
    }

    @Override
    protected void onMeasure(int widthMeasureSpec, int heightMeasureSpec) {
        int s = Math.round(SIZE_DP * dp);
        setMeasuredDimension(s, s);
    }

    @Override
    protected void onDraw(Canvas c) {
        float cx = getWidth() / 2f, cy = getHeight() / 2f;
        float r = 21 * dp;
        c.drawCircle(cx, cy, r, fill);
        c.drawCircle(cx, cy, r - 0.75f * dp, ring);
        c.drawCircle(cx, cy - 0.5f * dp, 8.5f * dp, mark);
        c.drawCircle(cx + 6.5f * dp, cy + 7f * dp, 2f * dp, dot);
    }

    /** Full strength now, faded again after a moment. */
    void wake() {
        removeCallbacks(fade);
        animate().cancel();
        setAlpha(1f);
        rest();
    }

    private void rest() {
        removeCallbacks(fade);
        postDelayed(fade, FADE_AFTER_MS);
    }

    @SuppressLint("ClickableViewAccessibility")
    @Override
    public boolean onTouchEvent(MotionEvent e) {
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN: {
                wake();
                downX = e.getRawX();
                downY = e.getRawY();
                int[] p = listener.position();
                startX = p[0];
                startY = p[1];
                dragging = false;
                return true;
            }
            case MotionEvent.ACTION_MOVE: {
                float dx = e.getRawX() - downX, dy = e.getRawY() - downY;
                if (!dragging && dx * dx + dy * dy > slop * slop) dragging = true;
                if (dragging) listener.dragged(Math.round(startX + dx), Math.round(startY + dy), false);
                return true;
            }
            case MotionEvent.ACTION_UP: {
                if (dragging) {
                    listener.dragged(Math.round(startX + e.getRawX() - downX), Math.round(startY + e.getRawY() - downY), true);
                } else {
                    performClick();
                }
                dragging = false;
                rest();
                return true;
            }
            case MotionEvent.ACTION_CANCEL:
                if (dragging) listener.dragged(Math.round(startX + e.getRawX() - downX), Math.round(startY + e.getRawY() - downY), true);
                dragging = false;
                rest();
                return true;
            default:
                return super.onTouchEvent(e);
        }
    }

    @Override
    public boolean performClick() {
        super.performClick();
        listener.tapped();
        return true;
    }
}
