package com.hikari9.gasdiary;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Keeps the app current with the repo's latest release.
 * check() downloads and verifies, install() hands the file to Android. Nothing about the diary is ever sent.
 * Calls newer than API 23 go by name, because that is the SDK this is built with.
 */
class Updater {
    private static final long EVERY = 6 * 3600 * 1000L, FRESH = 3600 * 1000L;
    private static final int JOB = 1, JOB_SOON = 2, NOTE = 1;
    private static final String CHANNEL = "updates";
    static volatile String state = "idle"; // idle, checking, downloading, installing, current, none, offline, failed
    static volatile Runnable changed;      // set by the open screen, to redraw

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("updates", Context.MODE_PRIVATE); }
    private static File apk(Context c) { return new File(c.getFilesDir(), "update.apk"); }
    static void done(String s) { set(s); }
    private static void set(String s) { state = s; Runnable r = changed; if (r != null) r.run(); }

    static PackageInfo self(Context c) {
        try { return c.getPackageManager().getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNATURES); }
        catch (PackageManager.NameNotFoundException e) { throw new IllegalStateException(e); }
    }

    static boolean allowed(Context c) {
        try { return Boolean.TRUE.equals(PackageManager.class.getMethod("canRequestPackageInstalls").invoke(c.getPackageManager())); }
        catch (Exception e) { return false; }
    }

    static boolean auto(Context c) { return prefs(c).getBoolean("auto", true); }

    /** The verified download that waits to be installed, or null. */
    static Feed ready(Context c) {
        String saved = prefs(c).getString("ready", null);
        if (saved == null || !apk(c).exists()) return null;
        try { Feed f = Feed.parse(saved, c.getString(R.string.releases)); return f.code > self(c).versionCode ? f : null; }
        catch (JSONException e) { return null; }
    }

    static String info(Context c) {
        try {
            Feed f = ready(c);
            JSONObject o = new JSONObject().put("version", self(c).versionName).put("auto", auto(c)).put("allowed", allowed(c)).put("quiet", Build.VERSION.SDK_INT >= 31).put("state", state);
            if (f != null) o.put("ready", f.name).put("notes", f.notes);
            return o.toString();
        } catch (JSONException e) { return "{}"; }
    }

    /** Looks at the latest release and fetches it when it is newer. Runs on a worker thread. */
    static synchronized void check(Context c, boolean force) {
        SharedPreferences p = prefs(c);
        long now = System.currentTimeMillis(), last = p.getLong("checked", 0);
        if (!force && now >= last && now - last < FRESH) return;
        File meta = new File(c.getCacheDir(), "update.json"), part = new File(c.getCacheDir(), "update.part");
        String base = c.getString(R.string.releases);
        try {
            set("checking");
            Feed.fetch(base + "/latest/download/update.json", meta, 64 * 1024);
            String json;
            try (InputStream in = new FileInputStream(meta)) { json = new String(MainActivity.readAll(in), StandardCharsets.UTF_8); }
            Feed f = Feed.parse(json, base), have = ready(c);
            if (f.code <= self(c).versionCode) { drop(c); set("current"); }
            else {
                if (have == null || have.code != f.code || !f.matches(apk(c))) {
                    set("downloading");
                    Feed.fetch(f.url, part, f.size);
                    if (!f.matches(part)) throw new IOException("checksum");
                    verify(c, part, f);
                    drop(c);
                    if (!part.renameTo(apk(c))) throw new IOException("rename");
                    p.edit().putString("ready", json).commit();
                }
                set("idle");
            }
            p.edit().putLong("checked", now).apply();
        } catch (FileNotFoundException e) { set("none"); p.edit().putLong("checked", now).apply(); }
        catch (java.net.UnknownHostException e) { set("offline"); }
        catch (java.net.SocketException e) { set("offline"); }
        catch (java.net.SocketTimeoutException e) { set("offline"); }
        catch (IOException | JSONException | RuntimeException e) { set("failed"); }
        finally { meta.delete(); part.delete(); }
    }

    private static void drop(Context c) { prefs(c).edit().remove("ready").commit(); apk(c).delete(); }

    /** Same app, newer, and signed with the same key as the one on the phone. Android checks the signature again itself. */
    private static void verify(Context c, File f, Feed want) throws IOException {
        PackageInfo mine = self(c), in = c.getPackageManager().getPackageArchiveInfo(f.getPath(), PackageManager.GET_SIGNATURES);
        if (in == null || !mine.packageName.equals(in.packageName) || in.versionCode != want.code || in.versionCode <= mine.versionCode) throw new IOException("not this app");
        if (in.signatures == null || in.signatures.length == 0 || !new HashSet<Signature>(Arrays.asList(in.signatures)).equals(new HashSet<Signature>(Arrays.asList(mine.signatures)))) throw new IOException("signature");
    }

    /** Gives the verified file to Android. On Android 12 and later it may go in with no question; UpdateReceiver hears if one is needed. */
    static synchronized boolean install(Context c) {
        Feed f = ready(c);
        if (f == null) return false;
        PackageInstaller.Session s = null;
        try {
            if (!f.matches(apk(c))) throw new IOException("checksum");
            verify(c, apk(c), f);
            PackageInstaller pi = c.getPackageManager().getPackageInstaller();
            for (PackageInstaller.SessionInfo old : pi.getMySessions()) try { pi.abandonSession(old.getSessionId()); } catch (RuntimeException e) { /* already gone */ }
            PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            sp.setAppPackageName(c.getPackageName());
            sp.setSize(f.size);
            if (Build.VERSION.SDK_INT >= 31) try { sp.getClass().getMethod("setRequireUserAction", int.class).invoke(sp, 2); } catch (Exception e) { /* it will ask */ }
            int id = pi.createSession(sp);
            s = pi.openSession(id);
            try (InputStream in = new FileInputStream(apk(c)); OutputStream out = s.openWrite("app", 0, f.size)) {
                byte[] buf = new byte[65536];
                for (int r; (r = in.read(buf)) > 0; ) out.write(buf, 0, r);
                s.fsync(out);
            }
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? 0x02000000 : 0); // FLAG_MUTABLE: Android adds the result to it
            set("installing");
            s.commit(PendingIntent.getBroadcast(c, id, new Intent(c, UpdateReceiver.class).setAction(UpdateReceiver.RESULT), flags).getIntentSender());
            s.close();
            return true;
        } catch (IOException | RuntimeException e) {
            if (s != null) s.abandon();
            set("failed");
            return false;
        }
    }

    /** The background round: fetch, then install if the app isn't being used, otherwise wait for the next round. */
    static void round(Context c) {
        check(c, true);
        Feed f = ready(c);
        if (f == null || !auto(c) || MainActivity.visible || prefs(c).getInt("told", 0) == f.code) return;
        if (Build.VERSION.SDK_INT >= 31 && allowed(c)) install(c);
        else notify(c, f.name, PendingIntent.getActivity(c, 2, new Intent(c, MainActivity.class).setAction(Intent.ACTION_VIEW).setData(Uri.parse("gasdiary:update")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
    }

    /** Says it once per version, then leaves it to the app's own screen. */
    static void notify(Context c, String version, PendingIntent open) {
        Feed f = ready(c);
        if (f != null) prefs(c).edit().putInt("told", f.code).apply();
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        Notification.Builder b = new Notification.Builder(c).setSmallIcon(R.drawable.w_pump).setContentTitle("Gas diary " + version + " is ready").setContentText("Tap to install the update.").setContentIntent(open).setAutoCancel(true).setColor(0xff1f45c4).setOnlyAlertOnce(true);
        try {
            Class<?> k = Class.forName("android.app.NotificationChannel");
            NotificationManager.class.getMethod("createNotificationChannel", k).invoke(nm, k.getConstructor(String.class, CharSequence.class, int.class).newInstance(CHANNEL, "App updates", 2));
            Notification.Builder.class.getMethod("setChannelId", String.class).invoke(b, CHANNEL);
            nm.notify(NOTE, b.build());
        } catch (Exception e) { /* the app shows the same thing when it is opened */ }
    }

    static void clearNotice(Context c) { ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).cancel(NOTE); }

    static void schedule(Context c) {
        JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        for (JobInfo j : js.getAllPendingJobs()) if (j.getId() == JOB) return;
        js.schedule(new JobInfo.Builder(JOB, new ComponentName(c, UpdateJob.class)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(EVERY).setPersisted(true).build());
    }

    /** After the app is put away with an update in hand, install it shortly rather than at the next round. */
    static void soon(Context c) {
        if (ready(c) == null || !auto(c)) return;
        ((JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE)).schedule(new JobInfo.Builder(JOB_SOON, new ComponentName(c, UpdateJob.class)).setMinimumLatency(5 * 60 * 1000).setOverrideDeadline(30 * 60 * 1000).build());
    }
}
