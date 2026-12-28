package com.hikari9.gasdiary;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

/** Hears how an install went, and tidies up after a new version has replaced the old one. */
public class UpdateReceiver extends BroadcastReceiver {
    static final String RESULT = "com.hikari9.gasdiary.UPDATE_RESULT";

    @Override public void onReceive(Context c, Intent i) {
        if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(i.getAction())) {
            Updater.clearNotice(c);
            Updater.schedule(c);
            WideWidget.refresh(c);
            ButtonWidget.refresh(c);
            return;
        }
        if (!RESULT.equals(i.getAction())) return;
        int status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (ask == null) return;
            Feed f = Updater.ready(c);
            if (MainActivity.visible) c.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            else Updater.notify(c, f == null ? "" : f.name, PendingIntent.getActivity(c, 3, ask, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
            Updater.done("idle");
        } else if (status == PackageInstaller.STATUS_SUCCESS) Updater.done("current");
        else Updater.done(status == PackageInstaller.STATUS_FAILURE_ABORTED ? "idle" : "failed");
    }
}
