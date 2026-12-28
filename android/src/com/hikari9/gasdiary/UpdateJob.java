package com.hikari9.gasdiary;

import android.app.job.JobParameters;
import android.app.job.JobService;

public class UpdateJob extends JobService {
    @Override public boolean onStartJob(final JobParameters p) {
        new Thread("update") { @Override public void run() {
            try { Updater.round(getApplicationContext()); } finally { jobFinished(p, false); }
        } }.start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters p) { return true; }
}
