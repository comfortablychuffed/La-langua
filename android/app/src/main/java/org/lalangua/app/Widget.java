// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.view.View;
import android.widget.RemoteViews;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The home-screen widget: a practice card to flip and mark without opening the app. It asks from
 * the same queue as notification practice (Quiz.java), by the same rules, skipping text-style
 * messages and "by ear" questions (they need typing or sound), and questions already answered
 * since the app last looked. Got it / Missed go to the same journal, so the app grades them when
 * it opens.
 * Not exported: only Android (adding or updating the widget) and the widget's own buttons can
 * reach it.
 */
public class Widget extends AppWidgetProvider {
    static final String ACTION_REVEAL = "org.lalangua.app.WIDGET_REVEAL";
    static final String ACTION_OK = "org.lalangua.app.WIDGET_OK";
    static final String ACTION_MISS = "org.lalangua.app.WIDGET_MISS";
    static final String ACTION_NEXT = "org.lalangua.app.WIDGET_NEXT";
    private static final String P_KEY = "widgetKey";
    private static final String P_SHOWN = "widgetShown";

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        render(context.getApplicationContext(), manager, ids);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (intent == null || intent.getAction() == null) return;
        Context ctx = context.getApplicationContext();
        try {
            switch (intent.getAction()) {
                case ACTION_REVEAL:
                    LanguaApp.prefs(ctx).edit().putBoolean(P_SHOWN, true).apply();
                    refresh(ctx);
                    break;
                case ACTION_OK:
                case ACTION_MISS:
                    answer(ctx, ACTION_OK.equals(intent.getAction()));
                    break;
                case ACTION_NEXT:
                    synchronized (Quiz.class) {
                        moveOn(ctx, current(ctx));
                    }
                    refresh(ctx);
                    break;
                default:
                    break;
            }
        } catch (RuntimeException e) {
            LanguaApp.log(ctx, "Widget problem: " + LanguaApp.stack(e));
        }
    }

    /** Redraws every La Langua widget on the home screen (after the queue or an answer changed). */
    static void refresh(Context ctx) {
        try {
            AppWidgetManager m = AppWidgetManager.getInstance(ctx);
            if (m == null) return;
            int[] ids = m.getAppWidgetIds(new ComponentName(ctx, Widget.class));
            if (ids != null && ids.length > 0) render(ctx, m, ids);
        } catch (RuntimeException e) {
            LanguaApp.log(ctx, "Widget didn't update: " + e);
        }
    }

    static int count(Context ctx) {
        AppWidgetManager m = AppWidgetManager.getInstance(ctx);
        int[] ids = m == null ? null : m.getAppWidgetIds(new ComponentName(ctx, Widget.class));
        return ids == null ? 0 : ids.length;
    }

    private static boolean usable(JSONObject it) {
        if (it == null) return false;
        String style = it.optString("style", "flip");
        String kind = it.optString("kind");
        return ("flip".equals(style) || "type".equals(style)) && !"msg".equals(kind) && !"ear".equals(kind);
    }

    /**
     * The question showing: the one picked before if it's still waiting (and a notification hasn't
     * just asked about the same word, unless its answer is out already), else the next.
     */
    static JSONObject current(Context ctx) {
        synchronized (Quiz.class) {
            List<JSONObject> q = Quiz.items(ctx);
            if (q.isEmpty()) return null;
            SharedPreferences p = LanguaApp.prefs(ctx);
            Set<String> answered = new HashSet<>();
            for (Journal.Entry e : Quiz.journal(ctx).read()) answered.add(e.key);
            Set<String> away = Quiz.away(ctx);
            String key = p.getString(P_KEY, "");
            if (!key.isEmpty() && !answered.contains(key)) {
                for (JSONObject it : q) {
                    if (key.equals(it.optString("key")) && !away.contains(it.optString("word")) && (p.getBoolean(P_SHOWN, false) || !Quiz.justAsked(ctx, it))) return it;
                }
            }
            int at = Quiz.choose(ctx, q, (it) -> usable(it) && !answered.contains(it.optString("key")), QuizQueue.CARD);
            if (at < 0) return null;
            JSONObject it = q.get(at);
            p.edit().putString(P_KEY, it.optString("key")).putBoolean(P_SHOWN, false).apply();
            return it;
        }
    }

    /** This one had its turn (answered, or skipped): the next one shows. */
    private static void moveOn(Context ctx, JSONObject item) {
        List<JSONObject> q = Quiz.items(ctx);
        for (int i = 0; item != null && i < q.size(); i++) {
            if (!item.optString("key").equals(q.get(i).optString("key"))) continue;
            Quiz.asked(ctx, q, i);
            break;
        }
        LanguaApp.prefs(ctx).edit().putString(P_KEY, "").putBoolean(P_SHOWN, false).apply();
    }

    private static void answer(Context ctx, boolean ok) {
        synchronized (Quiz.class) {
            JSONObject item = current(ctx);
            if (item == null) return;
            Quiz.journal(ctx).add(System.currentTimeMillis(), ok, item.optString("kind"), item.optString("card"), item.optString("key"));
            moveOn(ctx, item);
            Quiz.askAgain(ctx, item, ok);
            LanguaApp.log(ctx, "Answered on the widget: " + item.optString("key") + (ok ? " got it" : " missed"));
        }
        refresh(ctx);
    }

    private static PendingIntent action(Context ctx, String action, int req) {
        Intent i = new Intent(ctx, Widget.class).setAction(action);
        return PendingIntent.getBroadcast(ctx, req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static String kindLabel(JSONObject it) {
        switch (it.optString("kind")) {
            case "say":
                return "Say it";
            case "conj":
                return "Conjugation";
            case "meaning":
                return "Meaning";
            default:
                return "";
        }
    }

    static void render(Context ctx, AppWidgetManager m, int[] ids) {
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget);
        JSONObject item = current(ctx);
        boolean shown = item != null && LanguaApp.prefs(ctx).getBoolean(P_SHOWN, false);
        v.setOnClickPendingIntent(R.id.w_head, Notifier.openApp(ctx, "", 60));
        if (item == null) {
            v.setTextViewText(R.id.w_kind, "");
            v.setTextViewText(R.id.w_q, "Nothing to ask right now");
            v.setTextViewText(R.id.w_sub, "Open La Langua to add words or practice. New questions come when it opens.");
            v.setViewVisibility(R.id.w_a, View.GONE);
            v.setViewVisibility(R.id.w_reveal, View.GONE);
            v.setViewVisibility(R.id.w_next, View.GONE);
            v.setViewVisibility(R.id.w_miss, View.GONE);
            v.setViewVisibility(R.id.w_ok, View.GONE);
            v.setOnClickPendingIntent(R.id.w_q, Notifier.openApp(ctx, "", 60));
        } else {
            String sub = item.optString("qSub").replace("type it, or Reveal", "say it, then Reveal");
            v.setTextViewText(R.id.w_kind, kindLabel(item));
            v.setTextViewText(R.id.w_q, item.optString("q"));
            v.setTextViewText(R.id.w_sub, sub);
            StringBuilder a = new StringBuilder(item.optString("a"));
            String aSub = item.optString("aSub");
            if (!aSub.isEmpty() && !"conj".equals(item.optString("kind"))) a.append('\n').append(aSub);
            JSONArray lines = item.optJSONArray("lines");
            if (lines != null && lines.length() > 0 && !lines.optString(0).isEmpty()) a.append('\n').append(lines.optString(0));
            v.setTextViewText(R.id.w_a, a.toString());
            v.setViewVisibility(R.id.w_a, shown ? View.VISIBLE : View.GONE);
            v.setViewVisibility(R.id.w_reveal, shown ? View.GONE : View.VISIBLE);
            v.setViewVisibility(R.id.w_next, shown ? View.GONE : View.VISIBLE);
            v.setViewVisibility(R.id.w_miss, shown ? View.VISIBLE : View.GONE);
            v.setViewVisibility(R.id.w_ok, shown ? View.VISIBLE : View.GONE);
            v.setOnClickPendingIntent(R.id.w_q, action(ctx, ACTION_REVEAL, 61));
            v.setOnClickPendingIntent(R.id.w_reveal, action(ctx, ACTION_REVEAL, 61));
            v.setOnClickPendingIntent(R.id.w_next, action(ctx, ACTION_NEXT, 62));
            v.setOnClickPendingIntent(R.id.w_miss, action(ctx, ACTION_MISS, 63));
            v.setOnClickPendingIntent(R.id.w_ok, action(ctx, ACTION_OK, 64));
        }
        for (int id : ids) m.updateAppWidget(id, v);
    }
}
