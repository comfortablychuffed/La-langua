// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.net.Uri;
import android.os.Build;
import android.provider.DocumentsContract;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;

/**
 * The automatic backup's folder: picked once with Android's folder picker, which lets the app
 * into that folder and nothing else on the phone (no storage permission). The screens make the
 * backup when it's time (src/ui/backup.js) and hand it over; here it's written, read back to be
 * sure it's whole, and the oldest copies beyond the number to keep are deleted: only files this
 * app wrote there itself.
 */
final class AutoBackup {
    private static final String P_TREE = "backupTree";
    private static final String P_FILES = "backupFiles";
    private static final String STORAGE = "com.android.externalstorage.documents";
    private static final int ACCESS = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;

    private AutoBackup() {}

    /** Android's folder picker, starting in Documents. */
    static Intent picker() {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(ACCESS | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        if (Build.VERSION.SDK_INT >= 26) i.putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri(STORAGE, "primary:Documents"));
        return i;
    }

    private static Uri tree(Context ctx) {
        String s = LanguaApp.prefs(ctx).getString(P_TREE, "");
        return s.isEmpty() ? null : Uri.parse(s);
    }

    /** Uses this folder from now on. Copies in the one before stay there. */
    static void use(Context ctx, Uri tree) {
        ctx.getContentResolver().takePersistableUriPermission(tree, ACCESS);
        Uri old = tree(ctx);
        if (tree.equals(old)) return;
        if (old != null) release(ctx, old);
        LanguaApp.prefs(ctx).edit().putString(P_TREE, tree.toString()).putString(P_FILES, "[]").apply();
    }

    /** No more automatic backups; the copies stay where they are. */
    static void off(Context ctx) {
        Uri old = tree(ctx);
        if (old != null) release(ctx, old);
        LanguaApp.prefs(ctx).edit().remove(P_TREE).remove(P_FILES).apply();
    }

    private static void release(Context ctx, Uri tree) {
        try {
            ctx.getContentResolver().releasePersistableUriPermission(tree, ACCESS);
        } catch (RuntimeException ignored) {
            // it was gone already
        }
    }

    /** Android still lets the app write there. */
    static boolean allowed(Context ctx) {
        Uri t = tree(ctx);
        if (t == null) return false;
        for (UriPermission p : ctx.getContentResolver().getPersistedUriPermissions()) if (p.isWritePermission() && t.equals(p.getUri())) return true;
        return false;
    }

    /** "Documents/La Langua", or "" when no folder is picked. */
    static String folder(Context ctx) {
        Uri t = tree(ctx);
        return t == null ? "" : name(t);
    }

    static String name(Uri tree) {
        try {
            String id = DocumentsContract.getTreeDocumentId(tree);
            int c = id.indexOf(':');
            if (!STORAGE.equals(tree.getAuthority()) || c < 0) return "the folder you picked";
            String path = id.substring(c + 1);
            return (id.startsWith("primary:") ? "" : id.startsWith("home:") ? "Documents/" : "SD card/") + (path.isEmpty() ? "main folder" : path);
        } catch (RuntimeException e) {
            return "the folder you picked";
        }
    }

    private static List<String> files(Context ctx) {
        List<String> l = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(LanguaApp.prefs(ctx).getString(P_FILES, "[]"));
            for (int i = 0; i < a.length(); i++) l.add(a.optString(i));
        } catch (JSONException e) {
            // none
        }
        return l;
    }

    static int count(Context ctx) {
        return files(ctx).size();
    }

    /** Writes a copy, checks it, and deletes this app's oldest ones beyond keep. */
    static void write(Context ctx, String name, byte[] data, int keep) throws IOException {
        Uri t = tree(ctx);
        if (t == null) throw new IOException("No folder is picked");
        ContentResolver cr = ctx.getContentResolver();
        Uri doc;
        try {
            doc = DocumentsContract.createDocument(cr, DocumentsContract.buildDocumentUriUsingTree(t, DocumentsContract.getTreeDocumentId(t)), "application/json", name);
        } catch (IOException | RuntimeException e) {
            LanguaApp.log(ctx, "Backup folder: " + e);
            doc = null; // deleted, renamed, or on a card that's out
        }
        if (doc == null) throw new IOException("The folder can't be reached any more");
        try (OutputStream out = cr.openOutputStream(doc, "wt")) {
            if (out == null) throw new IOException("no stream");
            out.write(data);
        } catch (IOException | RuntimeException e) {
            LanguaApp.log(ctx, "Backup file: " + e);
            delete(cr, doc);
            throw new IOException(String.valueOf(e.getMessage()).contains("ENOSPC") ? "The phone's storage is full" : "Android wouldn't let it write there");
        }
        if (!same(cr, doc, data)) {
            delete(cr, doc);
            throw new IOException("The copy didn't come out whole");
        }
        List<String> files = files(ctx);
        files.add(doc.toString());
        while (files.size() > Math.max(1, keep)) delete(cr, Uri.parse(files.remove(0)));
        SharedPreferences.Editor e = LanguaApp.prefs(ctx).edit();
        e.putString(P_FILES, new JSONArray(files).toString()).apply();
        LanguaApp.log(ctx, "Backed up (" + data.length + " bytes), " + files.size() + " copies kept");
    }

    /** What's in the file is what was meant to be. */
    private static boolean same(ContentResolver cr, Uri doc, byte[] data) {
        try (InputStream in = cr.openInputStream(doc)) {
            if (in == null) return false;
            byte[] buf = new byte[1 << 16];
            int at = 0;
            int n;
            while ((n = in.read(buf)) > 0) {
                if (at + n > data.length) return false;
                for (int i = 0; i < n; i++) if (buf[i] != data[at + i]) return false;
                at += n;
            }
            return at == data.length;
        } catch (IOException | RuntimeException e) {
            return false;
        }
    }

    private static void delete(ContentResolver cr, Uri doc) {
        try {
            DocumentsContract.deleteDocument(cr, doc);
        } catch (IOException | RuntimeException ignored) {
            // moved or deleted already
        }
    }
}
