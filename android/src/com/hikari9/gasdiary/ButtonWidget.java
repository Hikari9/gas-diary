package com.hikari9.gasdiary;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.widget.RemoteViews;

/** One button that opens the Log screen. Shows no amounts. */
public class ButtonWidget extends AppWidgetProvider {
    static void refresh(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        if (m != null) new ButtonWidget().onUpdate(c, m, m.getAppWidgetIds(new ComponentName(c, ButtonWidget.class)));
    }

    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.w_button);
            v.setOnClickPendingIntent(android.R.id.background, WideWidget.open(c, "log"));
            m.updateAppWidget(id, v);
        }
    }
}
