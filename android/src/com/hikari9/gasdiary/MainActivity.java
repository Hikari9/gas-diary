package com.hikari9.gasdiary;

import android.app.Activity;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.AtomicFile;
import android.view.View;
import android.view.WindowInsets;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/** Shows the bundled page and keeps the diary in one file on this phone. Only Updater goes online, and only to fetch releases. */
public class MainActivity extends Activity {
    private static final int PICK = 1, SAVE = 2, NOTICES = 3;
    static volatile boolean visible;
    private WebView web;
    private ValueCallback<Uri[]> picking;
    private String saving, wanted;
    private boolean ready;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int ground = getColor(R.color.ground);
        getWindow().setNavigationBarColor(ground);
        if (!night) getWindow().getDecorView().setSystemUiVisibility(0x10); // dark buttons on the light navigation bar
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        final View top = new View(this), bottom = new View(this);
        top.setBackgroundColor(getColor(R.color.blue));
        bottom.setBackgroundColor(ground);
        web = new WebView(this);
        web.setBackgroundColor(ground);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setTextZoom(100);
        web.addJavascriptInterface(new Bridge(), "Native");
        web.setWebViewClient(new WebViewClient() {
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return !r.getUrl().toString().startsWith("file:///android_asset/"); }
            @Override public void onPageFinished(WebView v, String url) { ready = true; go(); }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> done, FileChooserParams p) {
                if (picking != null) picking.onReceiveValue(null);
                picking = done;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try { startActivityForResult(i, PICK); return true; }
                catch (ActivityNotFoundException e) { picking = null; return false; }
            }
        });
        root.addView(top, new LinearLayout.LayoutParams(-1, 0));
        root.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
        root.addView(bottom, new LinearLayout.LayoutParams(-1, 0));
        // Android 15 and later draw apps behind the system bars and the keyboard, so leave them room
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override public WindowInsets onApplyWindowInsets(View v, WindowInsets in) {
                top.getLayoutParams().height = in.getSystemWindowInsetTop();
                bottom.getLayoutParams().height = in.getSystemWindowInsetBottom();
                v.setPadding(in.getSystemWindowInsetLeft(), 0, in.getSystemWindowInsetRight(), 0);
                top.requestLayout();
                return in.consumeSystemWindowInsets();
            }
        });
        setContentView(root);
        web.loadUrl("file:///android_asset/index.html");
        // a widget tap that started this screen, but not the same tap replayed from Recents or after a rebuild
        if (state == null && (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) want(getIntent());
    }

    @Override protected void onStart() {
        super.onStart();
        visible = true;
        Updater.changed = new Runnable() { @Override public void run() { runOnUiThread(new Runnable() { @Override public void run() { redraw(); } }); } };
        Updater.schedule(this);
        Updater.clearNotice(this);
        look(false);
        redraw(); // the person may be back from the settings screen
    }

    @Override protected void onStop() {
        visible = false;
        Updater.changed = null;
        if (picking == null && saving == null) Updater.soon(this); // a file picker is still this app at work
        super.onStop();
    }

    private void redraw() { if (ready) web.evaluateJavascript("window.gasUpdate&&gasUpdate()", null); }

    private void look(final boolean force) {
        final Context c = getApplicationContext();
        new Thread("check") { @Override public void run() { Updater.check(c, force); } }.start();
    }

    private void install() {
        final Context c = getApplicationContext();
        new Thread("install") { @Override public void run() { Updater.install(c); } }.start();
    }

    private void askSource() {
        try { startActivity(new Intent("android.settings.MANAGE_UNKNOWN_APP_SOURCES", Uri.parse("package:" + getPackageName()))); }
        catch (ActivityNotFoundException e) { startActivity(new Intent(android.provider.Settings.ACTION_SETTINGS)); }
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) { if (code == NOTICES) askSource(); }

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); want(i); }

    /** Takes "gasdiary:log", "gasdiary:log-2000" or "gasdiary:stats" from the widgets, "gasdiary:update" from the notification, and nothing else. */
    private void want(Intent i) {
        String d = i == null || i.getData() == null ? "" : i.getData().toString();
        if (d.matches("gasdiary:(stats|update|log(-\\d{3,5})?)")) { wanted = d.substring(9); go(); }
    }

    private void go() {
        if (!ready || wanted == null) return;
        if (wanted.equals("update")) { wanted = null; install(); return; }
        final boolean typing = wanted.startsWith("log");
        web.requestFocus();
        web.evaluateJavascript("window.gasOpen&&gasOpen('" + wanted + "')", new ValueCallback<String>() {
            @Override public void onReceiveValue(String x) {
                if (typing) ((InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE)).showSoftInput(web, 0);
            }
        });
        wanted = null;
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (code == PICK && picking != null) {
            picking.onReceiveValue(uri == null ? null : new Uri[] {uri});
            picking = null;
        } else if (code == SAVE) {
            String text = saving;
            saving = null;
            if (uri == null || text == null) { say("cancelled"); return; }
            try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
                if (out == null) throw new IOException("no stream");
                out.write(text.getBytes(StandardCharsets.UTF_8));
                out.flush();
                say("saved");
            } catch (IOException | RuntimeException e) { say("failed"); }
        }
    }

    private void say(String how) { web.evaluateJavascript("window.nativeSaved&&nativeSaved('" + how + "')", null); }

    @Override public void onBackPressed() {
        web.evaluateJavascript("!!(window.gasBack&&gasBack())", new ValueCallback<String>() {
            @Override public void onReceiveValue(String handled) { if (!"true".equals(handled)) finish(); }
        });
    }

    @Override protected void onDestroy() { if (web != null) web.destroy(); super.onDestroy(); }

    static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
        return out.toByteArray();
    }

    private class Bridge {
        private AtomicFile file() { return new AtomicFile(new File(getFilesDir(), "diary.json")); }

        /** The saved diary, or "" before the first save. Throws nothing: "!" means it exists but can't be read. */
        @JavascriptInterface public synchronized String load() {
            File f = new File(getFilesDir(), "diary.json"), bak = new File(getFilesDir(), "diary.json.bak");
            if (!f.exists() && !bak.exists()) return "";
            try { return new String(file().readFully(), StandardCharsets.UTF_8); } catch (IOException e) { return "!"; }
        }

        @JavascriptInterface public synchronized boolean save(String json) {
            AtomicFile f = file();
            FileOutputStream out = null;
            try { out = f.startWrite(); out.write(json.getBytes(StandardCharsets.UTF_8)); f.finishWrite(out); }
            catch (IOException e) { if (out != null) f.failWrite(out); return false; }
            try { WideWidget.refresh(MainActivity.this); } catch (RuntimeException e) { /* the diary is saved; the widget catches up later */ }
            return true;
        }

        /** Asks the home screen to add a widget. The person confirms there. Called by name: it is newer than the SDK this is built with. */
        @JavascriptInterface public boolean pin(String which) {
            try {
                AppWidgetManager m = AppWidgetManager.getInstance(MainActivity.this);
                ComponentName n = new ComponentName(MainActivity.this, "button".equals(which) ? ButtonWidget.class : WideWidget.class);
                return Boolean.TRUE.equals(AppWidgetManager.class.getMethod("requestPinAppWidget", ComponentName.class, Bundle.class, PendingIntent.class).invoke(m, n, null, null));
            } catch (Exception e) { return false; }
        }

        @JavascriptInterface public String updateInfo() { return Updater.info(MainActivity.this); }
        @JavascriptInterface public void updateCheck() { look(true); }
        @JavascriptInterface public void updateAuto(boolean on) { Updater.prefs(MainActivity.this).edit().putBoolean("auto", on).apply(); }

        /** Installs, or first opens the one setting Android wants switched on for that. */
        @JavascriptInterface public void updateNow() {
            runOnUiThread(new Runnable() { @Override public void run() {
                if (Updater.allowed(MainActivity.this)) install();
                else if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) requestPermissions(new String[] {"android.permission.POST_NOTIFICATIONS"}, NOTICES);
                else askSource();
            } });
        }

        @JavascriptInterface public void exportFile(final String name, final String text) {
            runOnUiThread(new Runnable() { @Override public void run() {
                saving = text;
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("text/csv").putExtra(Intent.EXTRA_TITLE, name);
                try { startActivityForResult(i, SAVE); } catch (ActivityNotFoundException e) { saving = null; say("failed"); }
            } });
        }

        @JavascriptInterface public void copy(final String text) {
            runOnUiThread(new Runnable() { @Override public void run() { ((ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Gas diary", text)); } });
        }
    }
}
