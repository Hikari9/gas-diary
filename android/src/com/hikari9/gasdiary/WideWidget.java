package com.hikari9.gasdiary;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.util.AtomicFile;
import android.view.View;
import android.widget.RemoteViews;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Month so far, last fill, and one tap per usual amount. */
public class WideWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { for (int id : ids) draw(c, m, id); }

    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { draw(c, m, id); }

    /** Called after every save, so the widget never lags behind the app. */
    static void refresh(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        if (m == null) return;
        for (int id : m.getAppWidgetIds(new ComponentName(c, WideWidget.class))) draw(c, m, id);
    }

    static PendingIntent open(Context c, String what) {
        Intent i = new Intent(c, MainActivity.class).setAction(Intent.ACTION_VIEW).setData(Uri.parse("gasdiary:" + what)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void draw(Context c, AppWidgetManager m, int id) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.w_wide);
        Summary s = null;
        Date now = new Date();
        try {
            byte[] b = new AtomicFile(new File(c.getFilesDir(), "diary.json")).readFully();
            s = Summary.of(new String(b, StandardCharsets.UTF_8), new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(now));
        } catch (Exception e) { /* not opened yet: the layout's own words stay */ }
        if (s != null) {
            String month = Summary.MON[Integer.parseInt(new SimpleDateFormat("MM", Locale.US).format(now)) - 1];
            long spent = Math.round(s.month);
            v.setTextViewText(R.id.label, month + " \u20b1");
            v.setImageViewBitmap(R.id.digits, digits(c, String.valueOf(spent)));
            v.setContentDescription(R.id.digits, String.format(Locale.US, "%,d pesos on gas so far in %s", spent, month));
            v.setTextViewText(R.id.last, s.last);
        }
        int[] a = s != null ? s.amounts : new int[] {1500, 2000, 2500}, at = {R.id.a1, R.id.a2, R.id.a3};
        for (int i = 0; i < 3; i++) {
            v.setTextViewText(at[i], String.format(Locale.US, "%,d", a[i]));
            v.setContentDescription(at[i], String.format(Locale.US, "Log a fill-up of %,d pesos", a[i]));
            v.setOnClickPendingIntent(at[i], open(c, "log-" + a[i]));
        }
        v.setOnClickPendingIntent(R.id.log, open(c, "log"));
        v.setOnClickPendingIntent(R.id.lcd, open(c, "stats"));
        v.setOnClickPendingIntent(R.id.last, open(c, "stats"));
        int h = m.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        v.setViewVisibility(R.id.last, h > 0 && h < 135 ? View.GONE : View.VISIBLE);
        m.updateAppWidget(id, v);
    }

    /** The amount in the pump's own digits. Widgets can't load a font, so it goes in as a picture. */
    private static Bitmap digits(Context c, String text) {
        float d = c.getResources().getDisplayMetrics().density;
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        try { p.setTypeface(Typeface.createFromAsset(c.getAssets(), "pump.ttf")); } catch (RuntimeException e) { p.setTypeface(Typeface.MONOSPACE); }
        p.setTextSize(26 * d);
        p.setColor(0xff161d10);
        int w = Math.max(1, (int) Math.ceil(p.measureText(text))), h = Math.max(1, (int) Math.ceil(27 * d));
        Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        new Canvas(b).drawText(text, 0, h - d / 2, p);
        return b;
    }
}
