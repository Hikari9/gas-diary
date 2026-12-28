package com.hikari9.gasdiary;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import org.json.JSONException;
import org.json.JSONObject;

/** The update.json that comes with every release, and the plain file work around it. No Android calls, so it can be tested on its own. */
class Feed {
    static final long MAX = 50L * 1024 * 1024;
    int code;
    String name, url, sha256, notes;
    long size;

    /** base is the repo's releases address. Refuses anything that points elsewhere or looks malformed. */
    static Feed parse(String json, String base) throws JSONException {
        JSONObject o = new JSONObject(json);
        Feed f = new Feed();
        f.code = o.getInt("versionCode");
        f.name = o.getString("versionName");
        f.url = o.getString("url");
        f.sha256 = o.getString("sha256").toLowerCase(Locale.US);
        f.size = o.getLong("size");
        f.notes = o.optString("notes", "");
        if (f.notes.length() > 2000) f.notes = f.notes.substring(0, 2000);
        if (f.code < 1 || !f.name.matches("\\d+(\\.\\d+){1,2}")) throw new JSONException("bad version");
        if (!f.url.startsWith(base + "/download/") || f.url.contains("..") || !f.url.matches("[\\w:/.\\-]+\\.apk")) throw new JSONException("bad address");
        if (!f.sha256.matches("[0-9a-f]{64}") || f.size < 1 || f.size > MAX) throw new JSONException("bad checksum");
        return f;
    }

    /** Downloads to a file, refusing more than max bytes, a non-200 answer, or a redirect that leaves the first address's protocol. */
    static void fetch(String from, File to, long max) throws IOException {
        URL url = new URL(from);
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setUseCaches(false);
        c.setRequestProperty("User-Agent", "GasDiary");
        try {
            int status = c.getResponseCode();
            if (status == 404) throw new java.io.FileNotFoundException("404");
            if (status != 200) throw new IOException("HTTP " + status);
            if (!c.getURL().getProtocol().equals(url.getProtocol())) throw new IOException("unsafe redirect");
            long n = 0;
            byte[] buf = new byte[16384];
            try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(to)) {
                for (int r; (r = in.read(buf)) > 0; ) {
                    if ((n += r) > max) throw new IOException("too big");
                    out.write(buf, 0, r);
                }
                out.getFD().sync();
            }
        } finally { c.disconnect(); }
    }

    /** True when the file is exactly the one the release described. */
    boolean matches(File f) throws IOException {
        if (f.length() != size) return false;
        try (InputStream in = new FileInputStream(f)) {
            MessageDigest d = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[16384];
            for (int r; (r = in.read(buf)) > 0; ) d.update(buf, 0, r);
            StringBuilder hex = new StringBuilder();
            for (byte b : d.digest()) hex.append(String.format(Locale.US, "%02x", b & 0xff));
            return hex.toString().equals(sha256);
        } catch (java.security.NoSuchAlgorithmException e) { throw new IOException(e); }
    }
}
