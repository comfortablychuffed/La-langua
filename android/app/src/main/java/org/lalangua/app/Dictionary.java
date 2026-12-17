// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The offline dictionary for a language (assets/dict/<lang>.db). On the first start, and after
 * an update brings a new dictionary, it is copied out of the app into the phone's storage
 * (SQLite can't read it inside the app file); then the screens query it read-only.
 */
final class Dictionary {
    private static final Map<String, Dictionary> OPEN = new HashMap<>();

    final SQLiteDatabase db;
    final String version;
    final long size;

    static synchronized Dictionary get(Context ctx, String lang) throws IOException {
        if (!lang.matches("[a-z]{2,3}")) throw new IOException("Unknown language " + lang);
        Dictionary d = OPEN.get(lang);
        if (d == null) {
            d = new Dictionary(ctx.getApplicationContext(), lang);
            OPEN.put(lang, d);
        }
        return d;
    }

    private Dictionary(Context ctx, String lang) throws IOException {
        String ver = readAsset(ctx, "dict/" + lang + ".version").trim();
        File dir = new File(ctx.getNoBackupFilesDir(), "dict");
        if (!dir.exists() && !dir.mkdirs()) throw new IOException("Can't make " + dir);
        File file = new File(dir, lang + ".db");
        SharedPreferences p = LanguaApp.prefs(ctx);
        String have = p.getString("dict_" + lang, "");
        if (!file.exists() || ver.isEmpty() || !ver.equals(have)) {
            long t0 = System.currentTimeMillis();
            File tmp = new File(dir, lang + ".db.tmp");
            try (InputStream in = ctx.getAssets().open("dict/" + lang + ".db"); OutputStream out = new FileOutputStream(tmp)) {
                byte[] buf = new byte[1 << 16];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }
            if (file.exists()) file.delete();
            if (!tmp.renameTo(file)) throw new IOException("Can't move the dictionary into place");
            p.edit().putString("dict_" + lang, ver).apply();
            LanguaApp.log(ctx, "Dictionary " + lang + " " + ver + " copied in " + (System.currentTimeMillis() - t0) + " ms");
        }
        db = SQLiteDatabase.openDatabase(file.getPath(), null, SQLiteDatabase.OPEN_READONLY | SQLiteDatabase.NO_LOCALIZED_COLLATORS);
        version = ver;
        size = file.length();
    }

    private static String readAsset(Context ctx, String name) {
        try (BufferedReader r = new BufferedReader(new InputStreamReader(ctx.getAssets().open(name), StandardCharsets.UTF_8))) {
            String s = r.readLine();
            return s == null ? "" : s;
        } catch (IOException e) {
            return "";
        }
    }

    /** {cols: [...], rows: [[...], ...]} for a read-only query. */
    JSObject query(String sql, String[] args) throws JSONException {
        JSArray rows = new JSArray();
        JSArray cols = new JSArray();
        try (Cursor c = db.rawQuery(sql, args)) {
            for (String n : c.getColumnNames()) cols.put(n);
            int count = c.getColumnCount();
            while (c.moveToNext()) {
                JSArray r = new JSArray();
                for (int i = 0; i < count; i++) {
                    switch (c.getType(i)) {
                        case Cursor.FIELD_TYPE_INTEGER:
                            r.put(c.getLong(i));
                            break;
                        case Cursor.FIELD_TYPE_FLOAT:
                            r.put(c.getDouble(i));
                            break;
                        case Cursor.FIELD_TYPE_STRING:
                            r.put(c.getString(i));
                            break;
                        default:
                            r.put(JSONObject.NULL);
                    }
                }
                rows.put(r);
            }
        }
        JSObject o = new JSObject();
        o.put("cols", cols);
        o.put("rows", rows);
        return o;
    }
}
