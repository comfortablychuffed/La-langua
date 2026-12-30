// SPDX-License-Identifier: GPL-3.0-only
package org.lalangua.app;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The bridge between the screens (JavaScript, src/platform/native.js) and Android: the
 * dictionary, the voice, notification practice, listening, text in pictures, photos of QR codes,
 * files, the automatic backup, the popup over other apps, Offline Translator, battery settings and the log. Each
 * method's name matches native.js.
 */
@CapacitorPlugin(name = "Langua", permissions = { @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications") })
public class LanguaPlugin extends Plugin {
    private static final long MAX_FILE = 25L * 1024 * 1024;
    private final ExecutorService work = Executors.newSingleThreadExecutor();
    private File cameraFile;

    private final ListenService.Listener listenListener = (state) -> notifyListeners("listen", toJS(state));

    @Override
    public void load() {
        // the app's screens hear listening progress; the popup doesn't need it
        if (getActivity() instanceof MainActivity) ListenService.listener = listenListener;
    }

    @Override
    protected void handleOnDestroy() {
        if (ListenService.listener == listenListener) ListenService.listener = null;
    }

    private static JSObject toJS(JSONObject o) {
        try {
            return JSObject.fromJSONObject(o);
        } catch (JSONException e) {
            return new JSObject();
        }
    }

    private void log(String text) {
        LanguaApp.log(getContext(), text);
    }

    // ---- links -------------------------------------------------------------------------------------

    /**
     * The screens are the app's own pages (https://localhost). A link to anywhere else would hand
     * the address to another app (the browser), so only the project's own page (About → source
     * code) may open; anything else is stopped and noted in the log (without the address's path).
     */
    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        String scheme = url.getScheme() == null ? "" : url.getScheme().toLowerCase(java.util.Locale.ROOT);
        String host = url.getHost() == null ? "" : url.getHost().toLowerCase(java.util.Locale.ROOT);
        if ("https".equals(scheme) && "localhost".equals(host)) return null;
        String path = url.getPath() == null ? "" : url.getPath().toLowerCase(java.util.Locale.ROOT);
        if ("https".equals(scheme) && "github.com".equals(host) && (path.equals("/comfortablychuffed/la-langua") || path.startsWith("/comfortablychuffed/la-langua/"))) return null;
        log("Stopped a link to " + scheme + "://" + host);
        return true;
    }

    // ---- dictionary ------------------------------------------------------------------------------

    @PluginMethod
    public void dictOpen(PluginCall call) {
        String lang = call.getString("lang", "es");
        work.execute(() -> {
            try {
                Dictionary d = Dictionary.get(getContext(), lang);
                JSObject r = new JSObject();
                r.put("ready", true);
                r.put("version", d.version);
                r.put("size", d.size);
                call.resolve(r);
            } catch (IOException | RuntimeException e) {
                log("Dictionary didn't open: " + e);
                call.reject("The dictionary couldn't be opened: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void dictQuery(PluginCall call) {
        String lang = call.getString("lang", "es");
        String sql = call.getString("sql", "");
        JSArray a = call.getArray("args", new JSArray());
        work.execute(() -> {
            try {
                String[] args = new String[a.length()];
                for (int i = 0; i < args.length; i++) args[i] = a.isNull(i) ? "" : a.getString(i);
                if (!sql.trim().toLowerCase().startsWith("select")) throw new IllegalArgumentException("Only reading is allowed");
                call.resolve(Dictionary.get(getContext(), lang).query(sql, args));
            } catch (IOException | JSONException | RuntimeException e) {
                log("Dictionary query failed: " + e.getMessage());
                call.reject(String.valueOf(e.getMessage()));
            }
        });
    }

    // ---- voice -------------------------------------------------------------------------------------

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        String lang = call.getString("lang", "es");
        float rate = call.getFloat("rate", 1f);
        boolean flush = call.getBoolean("flush", true);
        Speech.get(getContext()).speak(text, lang, rate, flush, () -> call.resolve());
    }

    @PluginMethod
    public void stopSpeaking(PluginCall call) {
        Speech.get(getContext()).stop();
        call.resolve();
    }

    @PluginMethod
    public void ttsInfo(PluginCall call) {
        Speech.get(getContext()).info(call.getString("lang", "es"), (ok, voice, offline, engine) -> {
            JSObject r = new JSObject();
            r.put("ok", ok);
            r.put("voice", voice);
            r.put("offline", offline);
            r.put("engine", engine);
            call.resolve(r);
        });
    }

    @PluginMethod
    public void ttsInstall(PluginCall call) {
        if (!start(new Intent("com.android.settings.TTS_SETTINGS"))) start(new Intent(Settings.ACTION_SETTINGS));
        call.resolve();
    }

    // ---- notification practice -------------------------------------------------------------------

    @PluginMethod
    public void quizSync(PluginCall call) {
        JSArray items = call.getArray("items", new JSArray());
        JSObject sched = call.getObject("schedule", new JSObject());
        work.execute(() -> {
            long next = Quiz.sync(getContext(), items, sched);
            JSObject r = new JSObject();
            r.put("nextAt", next);
            call.resolve(r);
        });
    }

    @PluginMethod
    public void quizJournal(PluginCall call) {
        call.resolve(entries(Quiz.journal(getContext())));
    }

    private static JSObject entries(Journal journal) {
        JSArray out = new JSArray();
        for (Journal.Entry e : journal.read()) {
            JSObject o = new JSObject();
            o.put("seq", e.seq);
            o.put("at", e.time);
            o.put("ok", e.ok == null ? JSONObject.NULL : e.ok);
            o.put("kind", e.kind);
            o.put("card", e.card);
            o.put("key", e.key);
            out.put(o);
        }
        JSObject r = new JSObject();
        r.put("entries", out);
        return r;
    }

    @PluginMethod
    public void quizAck(PluginCall call) {
        Quiz.journal(getContext()).ack(call.getLong("upTo", 0L));
        call.resolve();
    }

    /** What was typed into notifications: replies to text-style messages, and typed answers. */
    @PluginMethod
    public void quizTexts(PluginCall call) {
        JSArray out = new JSArray();
        for (TextLog.Entry e : Quiz.texts(getContext()).read()) {
            JSObject o = new JSObject();
            o.put("seq", e.seq);
            o.put("at", e.time);
            o.put("style", e.style);
            o.put("ok", e.ok == null ? JSONObject.NULL : e.ok);
            o.put("word", e.word);
            o.put("target", e.target);
            o.put("key", e.key);
            o.put("prompt", e.prompt);
            o.put("msg", e.msg);
            o.put("text", e.text);
            out.put(o);
        }
        JSObject r = new JSObject();
        r.put("entries", out);
        call.resolve(r);
    }

    @PluginMethod
    public void quizTextsAck(PluginCall call) {
        Quiz.texts(getContext()).ack(call.getLong("upTo", 0L));
        call.resolve();
    }

    /** Which word each notification question was about: [{seq, at, kind, card: the word}]. */
    @PluginMethod
    public void quizAsked(PluginCall call) {
        call.resolve(entries(Quiz.askedLog(getContext())));
    }

    @PluginMethod
    public void quizAskedAck(PluginCall call) {
        Quiz.askedLog(getContext()).ack(call.getLong("upTo", 0L));
        call.resolve();
    }

    /** A word was put to rest or removed in the app: its questions leave the notifications. */
    @PluginMethod
    public void quizForget(PluginCall call) {
        Quiz.forget(getContext(), call.getString("word", ""));
        call.resolve();
    }

    @PluginMethod
    public void quizStatus(PluginCall call) {
        JSObject r = toJS(Quiz.status(getContext()));
        r.put("permission", Notifier.allowed(getContext()) ? "granted" : "denied");
        // 3 and up: with sound (Android may have moved the channel to silent)
        r.put("importance", Notifier.quizImportance(getContext()));
        r.put("widgets", Widget.count(getContext()));
        call.resolve(r);
    }

    /** The question a tapped notification asks: {item} as the screens made it, {} when it's gone. */
    @PluginMethod
    public void quizItem(PluginCall call) {
        JSObject r = new JSObject();
        r.put("item", toJS(Quiz.item(getContext(), call.getString("key"))));
        call.resolve(r);
    }

    /** That question was answered in the app: its notification goes. */
    @PluginMethod
    public void quizDone(PluginCall call) {
        Quiz.done(getContext(), call.getString("key"));
        call.resolve();
    }

    /** Posts one question now ("Try it" in Settings): {item} built by the screens. */
    @PluginMethod
    public void quizTry(PluginCall call) {
        JSObject item = call.getObject("item", new JSObject());
        work.execute(() -> {
            boolean posted = Quiz.postItem(getContext(), item);
            JSObject r = new JSObject();
            r.put("posted", posted);
            call.resolve(r);
        });
    }

    /** Android's settings for the practice-question channel (sound, pop on screen). */
    @PluginMethod
    public void openQuizChannelSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 26) {
            Intent i = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName())
                .putExtra(Settings.EXTRA_CHANNEL_ID, Notifier.CH_QUIZ);
            if (start(i)) {
                call.resolve();
                return;
            }
        }
        openNotificationSettings(call);
    }

    @PluginMethod
    public void quizTest(PluginCall call) {
        work.execute(() -> {
            boolean posted = Quiz.post(getContext());
            JSObject r = new JSObject();
            r.put("posted", posted);
            call.resolve(r);
        });
    }

    @PluginMethod
    public void requestNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) {
            notificationsResult(call);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsResult");
    }

    @PermissionCallback
    private void notificationsResult(PluginCall call) {
        JSObject r = new JSObject();
        r.put("granted", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
        call.resolve(r);
    }

    // ---- listening ---------------------------------------------------------------------------------

    @PluginMethod
    public void listenStart(PluginCall call) {
        try {
            ListenService.start(getContext(), call.getArray("items", new JSArray()), call.getFloat("rate", 1f), call.getBoolean("loop", false), call.getString("title", ""));
            call.resolve();
        } catch (RuntimeException e) {
            log("Listening didn't start: " + e);
            call.reject("Listening couldn't start: " + e.getMessage());
        }
    }

    @PluginMethod
    public void listenControl(PluginCall call) {
        ListenService.sendControl(getContext(), call.getString("action", "pause"));
        call.resolve();
    }

    @PluginMethod
    public void listenState(PluginCall call) {
        call.resolve(toJS(ListenService.state()));
    }

    // ---- Offline Translator ------------------------------------------------------------------------

    /** {version: "" when it isn't installed, genuine: signed by its makers}. */
    @PluginMethod
    public void translatorStatus(PluginCall call) {
        JSObject r = new JSObject();
        String v = Translator.version(getContext());
        r.put("version", v);
        r.put("genuine", !v.isEmpty() && Translator.genuine(getContext()));
        call.resolve(r);
    }

    /** {text} or {error: missing | fake | language | silent | failed}. */
    @PluginMethod
    public void translate(PluginCall call) {
        Translator.get(getContext()).translate(call.getString("text", ""), call.getString("from", "es"), call.getString("to", "en"), (text, error) -> {
            JSObject r = new JSObject();
            if (text != null) r.put("text", text);
            else r.put("error", error);
            call.resolve(r);
        });
    }

    /** Opens Offline Translator (to download a language), or its F-Droid page when it isn't installed. */
    @PluginMethod
    public void translatorOpen(PluginCall call) {
        Intent i = Translator.version(getContext()).isEmpty() ? null : getContext().getPackageManager().getLaunchIntentForPackage(Translator.PKG);
        JSObject r = new JSObject();
        r.put("opened", start(i != null ? i : new Intent(Intent.ACTION_VIEW, Uri.parse(Translator.PAGE))));
        call.resolve(r);
    }

    // ---- text in pictures, and photos of QR codes --------------------------------------------------

    /** source: camera | gallery | uri. raw: just the picture ({path}), without reading its text. */
    @PluginMethod
    public void ocr(PluginCall call) {
        String source = call.getString("source", "gallery");
        if ("uri".equals(source)) {
            String path = call.getString("uri", "");
            File f = new File(path);
            if (path.isEmpty() || !f.exists()) {
                call.reject("The picture is gone");
                return;
            }
            // only pictures the app keeps itself (shared or circled ones), nothing else on the phone
            if (!inPictures(f)) {
                call.reject("Not one of the app's pictures");
                return;
            }
            readText(call, f);
            return;
        }
        if ("camera".equals(source)) {
            try {
                File dir = new File(getContext().getCacheDir(), "pictures");
                dir.mkdirs();
                cameraFile = new File(dir, "photo-" + System.currentTimeMillis() + ".jpg");
                Uri out = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", cameraFile);
                Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, out)
                    .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivityForResult(call, i, "cameraResult");
            } catch (RuntimeException e) {
                call.reject("The camera couldn't open: " + e.getMessage());
            }
            return;
        }
        Intent pick;
        if (Build.VERSION.SDK_INT >= 33) pick = new Intent(MediaStore.ACTION_PICK_IMAGES);
        else pick = new Intent(Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE);
        startActivityForResult(call, pick, "pictureResult");
    }

    @ActivityCallback
    private void pictureResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject r = new JSObject();
            r.put("cancelled", true);
            call.resolve(r);
            return;
        }
        Uri uri = result.getData().getData();
        work.execute(() -> {
            try {
                pictureReady(call, copyToCache(getContext(), uri, "picture"));
            } catch (IOException e) {
                call.reject("Couldn't open the picture");
            }
        });
    }

    @ActivityCallback
    private void cameraResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || cameraFile == null || !cameraFile.exists() || cameraFile.length() == 0) {
            JSObject r = new JSObject();
            r.put("cancelled", true);
            call.resolve(r);
            return;
        }
        pictureReady(call, cameraFile);
    }

    private void pictureReady(PluginCall call, File f) {
        if (!call.getBoolean("raw", false)) {
            readText(call, f);
            return;
        }
        JSObject r = new JSObject();
        r.put("path", f.getAbsolutePath());
        call.resolve(r);
    }

    /** Deletes one of the app's own pictures (a photo of a QR code, once it's read). */
    @PluginMethod
    public void pictureDelete(PluginCall call) {
        File f = new File(call.getString("path", ""));
        if (inPictures(f)) f.delete();
        call.resolve();
    }

    private void readText(PluginCall call, File f) {
        Ocr.read(getContext(), f, new Ocr.Done() {
            @Override
            public void ok(JSObject r) {
                call.resolve(r);
            }

            @Override
            public void fail(String message) {
                call.reject(message);
            }
        });
    }

    private boolean inPictures(File f) {
        try {
            String dir = new File(getContext().getCacheDir(), "pictures").getCanonicalPath() + File.separator;
            return f.getCanonicalPath().startsWith(dir);
        } catch (IOException e) {
            return false;
        }
    }

    /** Copies a picture or file someone shared or picked into the app's cache (it may be gone later). */
    static File copyToCache(Context ctx, Uri uri, String kind) throws IOException {
        File dir = new File(ctx.getCacheDir(), "pictures");
        dir.mkdirs();
        // keep the folder small
        File[] old = dir.listFiles();
        if (old != null && old.length > 12) for (File o : old) if (System.currentTimeMillis() - o.lastModified() > 86400000L) o.delete();
        String ext = null;
        try {
            String type = ctx.getContentResolver().getType(uri);
            if (type != null) ext = android.webkit.MimeTypeMap.getSingleton().getExtensionFromMimeType(type);
        } catch (RuntimeException ignored) {
            // no type: a neutral name
        }
        File f = new File(dir, kind + "-" + System.currentTimeMillis() + "." + (ext == null || ext.isEmpty() ? "img" : ext));
        try (InputStream in = ctx.getContentResolver().openInputStream(uri); OutputStream out = new FileOutputStream(f)) {
            if (in == null) throw new IOException("No data");
            byte[] buf = new byte[1 << 16];
            int n;
            long total = 0;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > MAX_FILE) throw new IOException("Too big");
                out.write(buf, 0, n);
            }
        }
        return f;
    }

    // ---- files ----------------------------------------------------------------------------------------

    @PluginMethod
    public void pickFiles(PluginCall call) {
        JSArray mimes = call.getArray("mimes", new JSArray());
        String[] types;
        try {
            List<String> l = mimes.toList();
            types = l.toArray(new String[0]);
        } catch (JSONException e) {
            types = new String[] { "*/*" };
        }
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
        if (types.length > 0) i.putExtra(Intent.EXTRA_MIME_TYPES, types);
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, call.getBoolean("multiple", true));
        startActivityForResult(call, i, "filesResult");
    }

    @ActivityCallback
    private void filesResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        JSArray files = new JSArray();
        if (result.getResultCode() != Activity.RESULT_OK || data == null) {
            JSObject r = new JSObject();
            r.put("files", files);
            call.resolve(r);
            return;
        }
        work.execute(() -> {
            try {
                ContentResolver cr = getContext().getContentResolver();
                if (data.getClipData() != null) {
                    ClipData clip = data.getClipData();
                    for (int k = 0; k < clip.getItemCount(); k++) files.put(readFile(cr, clip.getItemAt(k).getUri()));
                } else if (data.getData() != null) files.put(readFile(cr, data.getData()));
                JSObject r = new JSObject();
                r.put("files", files);
                call.resolve(r);
            } catch (IOException e) {
                call.reject("Couldn't read the file: " + e.getMessage());
            }
        });
    }

    private JSObject readFile(ContentResolver cr, Uri uri) throws IOException {
        String name = "file";
        try (Cursor c = cr.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst() && !c.isNull(0)) name = c.getString(0);
        } catch (RuntimeException ignored) {
            // no name: "file"
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (InputStream in = cr.openInputStream(uri)) {
            if (in == null) throw new IOException("No data");
            byte[] buf = new byte[1 << 16];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                if (out.size() > MAX_FILE) throw new IOException("The file is too big");
            }
        }
        JSObject f = new JSObject();
        f.put("name", name);
        f.put("base64", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
        return f;
    }

    private String pendingSaveText;

    @PluginMethod
    public void saveFile(PluginCall call) {
        pendingSaveText = call.getString("text", "");
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(call.getString("mime", "text/plain"))
            .putExtra(Intent.EXTRA_TITLE, call.getString("name", "la-langua.txt"));
        startActivityForResult(call, i, "saveResult");
    }

    @ActivityCallback
    private void saveResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject r = new JSObject();
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            r.put("saved", false);
            call.resolve(r);
            return;
        }
        Uri uri = result.getData().getData();
        String text = pendingSaveText == null ? "" : pendingSaveText;
        pendingSaveText = null;
        work.execute(() -> {
            try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
                if (out == null) throw new IOException("Can't write there");
                out.write(text.getBytes(StandardCharsets.UTF_8));
                r.put("saved", true);
                log("Saved a file (" + text.length() + " characters)");
                call.resolve(r);
            } catch (IOException e) {
                call.reject("Couldn't save the file: " + e.getMessage());
            }
        });
    }

    // ---- the automatic backup (AutoBackup) -----------------------------------------------------------

    /** {folder: "" when none is picked, ok: Android still allows it, files: copies kept there}. */
    @PluginMethod
    public void backupInfo(PluginCall call) {
        JSObject r = new JSObject();
        r.put("folder", AutoBackup.folder(getContext()));
        r.put("ok", AutoBackup.allowed(getContext()));
        r.put("files", AutoBackup.count(getContext()));
        call.resolve(r);
    }

    /** Asks for the folder: {folder}, or {} when none was picked. */
    @PluginMethod
    public void backupFolder(PluginCall call) {
        try {
            startActivityForResult(call, AutoBackup.picker(), "backupFolderResult");
        } catch (RuntimeException e) {
            call.reject("This phone has no folder picker");
        }
    }

    @ActivityCallback
    private void backupFolderResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject r = new JSObject();
        Uri tree = result.getResultCode() == Activity.RESULT_OK && result.getData() != null ? result.getData().getData() : null;
        if (tree != null) {
            try {
                AutoBackup.use(getContext(), tree);
                r.put("folder", AutoBackup.folder(getContext()));
                log("A folder for the automatic backup was picked");
            } catch (RuntimeException e) {
                call.reject("Android didn't allow that folder: pick another");
                return;
            }
        }
        call.resolve(r);
    }

    /** Writes a copy: {ok}, or {error: what to show}. */
    @PluginMethod
    public void backupWrite(PluginCall call) {
        String name = call.getString("name", "la-langua-backup.json");
        String text = call.getString("text", "");
        int keep = call.getInt("keep", 5);
        work.execute(() -> {
            JSObject r = new JSObject();
            try {
                AutoBackup.write(getContext(), name, text.getBytes(StandardCharsets.UTF_8), keep);
                r.put("ok", true);
            } catch (IOException e) {
                log("The automatic backup failed: " + e.getMessage());
                r.put("error", e.getMessage());
            }
            call.resolve(r);
        });
    }

    @PluginMethod
    public void backupOff(PluginCall call) {
        AutoBackup.off(getContext());
        call.resolve();
    }

    @PluginMethod
    public void shareFile(PluginCall call) {
        try {
            File dir = new File(getContext().getCacheDir(), "share");
            dir.mkdirs();
            String name = call.getString("name", "la-langua.txt").replaceAll("[^A-Za-z0-9._ -]", "_");
            File f = new File(dir, name);
            try (OutputStream out = new FileOutputStream(f)) {
                out.write(call.getString("text", "").getBytes(StandardCharsets.UTF_8));
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
            Intent send = new Intent(Intent.ACTION_SEND)
                .setType(call.getString("mime", "text/plain"))
                .putExtra(Intent.EXTRA_STREAM, uri)
                .putExtra(Intent.EXTRA_SUBJECT, name)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, "Share").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(chooser);
            call.resolve();
        } catch (IOException | RuntimeException e) {
            call.reject("Couldn't share: " + e.getMessage());
        }
    }

    @PluginMethod
    public void clipboard(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            JSObject r = new JSObject();
            try {
                ClipboardManager cm = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
                ClipData c = cm == null ? null : cm.getPrimaryClip();
                CharSequence t = c != null && c.getItemCount() > 0 ? c.getItemAt(0).coerceToText(getContext()) : "";
                r.put("text", t == null ? "" : t.toString());
            } catch (RuntimeException e) {
                r.put("text", "");
            }
            call.resolve(r);
        });
    }

    // ---- the popup over other apps -------------------------------------------------------------------

    @PluginMethod
    public void launchInfo(PluginCall call) {
        Activity a = getActivity();
        JSObject r = new JSObject();
        r.put("popup", a instanceof PopupActivity);
        if (a instanceof PopupActivity) {
            JSObject c = ((PopupActivity) a).capture;
            r.put("capture", c == null ? JSONObject.NULL : c);
        } else if (a instanceof MainActivity) {
            r.put("route", ((MainActivity) a).takeRoute());
        }
        call.resolve(r);
    }

    /** From PopupActivity: a new selection while the popup is open. */
    void emitCapture(JSObject capture) {
        notifyListeners("capture", capture);
    }

    /** From MainActivity: a notification was tapped while the app was open. */
    void emitRoute(String route) {
        JSObject o = new JSObject();
        o.put("route", route);
        notifyListeners("openWord", o);
    }

    @PluginMethod
    public void closePopup(PluginCall call) {
        call.resolve();
        getActivity().runOnUiThread(() -> {
            Activity a = getActivity();
            if (a != null && !a.isFinishing()) {
                a.finish();
                a.overridePendingTransition(0, android.R.anim.fade_out);
            }
        });
    }

    @PluginMethod
    public void openApp(PluginCall call) {
        Intent i = new Intent(getContext(), MainActivity.class)
            .setAction(Intent.ACTION_VIEW)
            .putExtra("route", call.getString("route", ""))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        getContext().startActivity(i);
        call.resolve();
    }

    // ---- Circle to look up (CaptureService) -------------------------------------------------------------

    @PluginMethod
    public void captureStatus(PluginCall call) {
        Context ctx = getContext();
        android.content.SharedPreferences p = Capture.prefs(ctx);
        JSObject o = new JSObject();
        o.put("supported", Capture.supported());
        o.put("on", Capture.isEnabled(ctx));
        o.put("running", Capture.running != null);
        o.put("bubble", p.getBoolean(Capture.K_BUBBLE, true));
        o.put("volume", p.getBoolean(Capture.K_VOLUME, false));
        o.put("volumeKey", p.getString(Capture.K_KEY, "up"));
        o.put("sdk", Build.VERSION.SDK_INT);
        call.resolve(o);
    }

    @PluginMethod
    public void captureSet(PluginCall call) {
        android.content.SharedPreferences.Editor e = Capture.prefs(getContext()).edit();
        if (call.hasOption("bubble")) e.putBoolean(Capture.K_BUBBLE, Boolean.TRUE.equals(call.getBoolean("bubble", true)));
        if (call.hasOption("volume")) e.putBoolean(Capture.K_VOLUME, Boolean.TRUE.equals(call.getBoolean("volume", false)));
        if (call.hasOption("volumeKey")) e.putString(Capture.K_KEY, "down".equals(call.getString("volumeKey")) ? "down" : "up");
        e.apply();
        Capture.settingsChanged();
        call.resolve();
    }

    /** Android's accessibility settings: the service's own page where Android allows it, else the list. */
    @PluginMethod
    public void captureOpenSettings(PluginCall call) {
        Activity a = getActivity();
        boolean opened = false;
        if (Build.VERSION.SDK_INT >= 31 && a != null) {
            try {
                Intent i = new Intent("android.settings.ACCESSIBILITY_DETAILS_SETTINGS")
                    .putExtra(Intent.EXTRA_COMPONENT_NAME, new android.content.ComponentName(getContext().getPackageName(), Capture.SERVICE).flattenToString());
                a.startActivityForResult(i, 7301);
                opened = true;
            } catch (RuntimeException ignored) {
                // no such page here: the list
            }
        }
        if (!opened && !start(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))) appSettings();
        log("Opened Android's accessibility settings for Circle to look up");
        call.resolve();
    }

    // ---- staying on: battery, notifications, why the app was stopped --------------------------------

    @PluginMethod
    public void background(PluginCall call) {
        Context ctx = getContext();
        JSObject o = new JSObject();
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        o.put("unrestricted", pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName()));
        boolean pause = false;
        if (Build.VERSION.SDK_INT >= 30) {
            try {
                pause = !ctx.getPackageManager().isAutoRevokeWhitelisted();
            } catch (RuntimeException ignored) {
                // unknown: say nothing
            }
        }
        o.put("unusedPause", pause);
        o.put("canFixUnused", Build.VERSION.SDK_INT >= 30);
        o.put("notifications", Notifier.allowed(ctx));
        try {
            o.put("exits", new JSArray(LanguaApp.exits(ctx).toString()));
        } catch (JSONException e) {
            o.put("exits", new JSArray());
        }
        o.put("missedSince", Quiz.missedSince(ctx));
        call.resolve(o);
    }

    @PluginMethod
    public void allowBackground(PluginCall call) {
        Context ctx = getContext();
        log("Asking Android to let the app run in the background");
        if (!start(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + ctx.getPackageName())))) {
            if (!start(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))) appSettings();
        }
        call.resolve();
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
        if (!start(i)) appSettings();
        call.resolve();
    }

    @PluginMethod
    public void openUnusedSettings(PluginCall call) {
        Uri pkg = Uri.parse("package:" + getContext().getPackageName());
        if (Build.VERSION.SDK_INT < 30 || !start(new Intent(Intent.ACTION_AUTO_REVOKE_PERMISSIONS, pkg))) appSettings();
        call.resolve();
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        appSettings();
        call.resolve();
    }

    private void appSettings() {
        start(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName())));
    }

    private boolean start(Intent i) {
        try {
            getContext().startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        } catch (RuntimeException e) {
            return false;
        }
    }

    // ---- log --------------------------------------------------------------------------------------------

    @PluginMethod
    public void logWrite(PluginCall call) {
        String level = call.getString("level", "info");
        String area = call.getString("area", "js");
        String prefix = "error".equals(level) ? "ERROR " : "warn".equals(level) ? "WARN " : "";
        log(prefix + "[" + area + "] " + call.getString("text", ""));
        call.resolve();
    }

    @PluginMethod
    public void logRead(PluginCall call) {
        JSArray out = new JSArray();
        for (AppLog.Line l : LanguaApp.log(getContext()).all()) {
            JSObject o = new JSObject();
            o.put("n", l.n);
            o.put("t", l.time);
            o.put("text", l.text);
            out.put(o);
        }
        JSObject r = new JSObject();
        r.put("lines", out);
        call.resolve(r);
    }

    @PluginMethod
    public void logClear(PluginCall call) {
        LanguaApp.log(getContext()).clear();
        log("Log cleared");
        call.resolve();
    }

    @PluginMethod
    public void deviceInfo(PluginCall call) {
        JSObject o = new JSObject();
        o.put("manufacturer", Build.MANUFACTURER);
        o.put("model", Build.MODEL);
        o.put("android", Build.VERSION.RELEASE);
        o.put("sdk", Build.VERSION.SDK_INT);
        o.put("app", LanguaApp.version(getContext()));
        String webview = "";
        if (Build.VERSION.SDK_INT >= 26) {
            try {
                android.content.pm.PackageInfo wv = android.webkit.WebView.getCurrentWebViewPackage();
                if (wv != null) webview = wv.packageName + " " + wv.versionName;
            } catch (RuntimeException ignored) {
                // unknown
            }
        }
        o.put("webview", webview);
        call.resolve(o);
    }
}
