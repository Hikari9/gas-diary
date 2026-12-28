package com.hikari9.gasdiary;

import java.io.File;
import java.nio.file.Files;
import org.json.JSONException;

public class T {
    static void is(boolean ok, String what) { if (!ok) throw new AssertionError(what); }
    static void refused(String json, String base) { try { Feed.parse(json, base); } catch (JSONException e) { return; } throw new AssertionError("accepted " + json); }

    public static void main(String[] a) throws Exception {
        String diary = new String(Files.readAllBytes(new File(a[0]).toPath()), "UTF-8"), http = a[1], base = "https://github.com/Hikari9/gas-diary/releases";
        Summary s = Summary.of(diary, "2026-02-20");
        is(s.month == 3800 && s.fills == 2, "month " + s.month); is(s.last.equals("Last fill: today, \u20b165.00/L"), s.last); is(s.amounts[0] == 1500 && s.amounts[1] == 1800 && s.amounts[2] == 2000, "amounts");
        is(Summary.of("{}", "2026-02-20").last.equals("No fill-ups yet"), "empty");

        String hash = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"; // "hello"
        String ok = "{\"versionCode\":10300,\"versionName\":\"1.3\",\"url\":\"" + base + "/download/v1.3/GasDiary.apk\",\"sha256\":\"" + hash + "\",\"size\":5,\"notes\":\"x\"}";
        Feed f = Feed.parse(ok, base);
        is(f.code == 10300 && f.name.equals("1.3"), "parse");
        refused(ok.replace("github.com/Hikari9", "github.com/someone"), base); refused(ok.replace("https:", "http:"), base); refused(ok.replace("v1.3/", "../../x/"), base);
        refused(ok.replace(hash, "abc"), base); refused(ok.replace("\"size\":5", "\"size\":99999999999"), base); refused(ok.replace("\"1.3\"", "\"1.3'); x('\""), base); refused("<html>", base); refused("{}", base);

        File t = File.createTempFile("feed", "");
        Feed.fetch(http + "/hello", t, 5); is(f.matches(t), "checksum");
        Files.write(t.toPath(), "hellO".getBytes()); is(!f.matches(t), "changed file passed");
        try { Feed.fetch(http + "/hello", t, 4); is(false, "too big passed"); } catch (java.io.IOException e) { is(e.getMessage().equals("too big"), "" + e); }
        try { Feed.fetch(http + "/nothing", t, 5); is(false, "404 passed"); } catch (java.io.FileNotFoundException e) { }
        Feed.fetch(http + "/moved", t, 5); is(f.matches(t), "redirect");
        System.out.println("java ok");
    }
}
