package com.hikari9.gasdiary;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import org.json.JSONException;
import org.json.JSONObject;

/** What the widget shows, worked out from the saved diary. No Android calls, so it can be tested on its own. */
class Summary {
    static final String[] MON = {"Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"};
    double month;
    int fills;
    String last = "No fill-ups yet";
    int[] amounts = {1500, 2000, 2500};

    static String day(String iso) { return MON[Integer.parseInt(iso.substring(5, 7)) - 1] + " " + Integer.parseInt(iso.substring(8, 10)); }

    /** today is yyyy-MM-dd in the phone's time zone. */
    static Summary of(String json, String today) throws JSONException {
        Summary s = new Summary();
        JSONObject all = new JSONObject(json);
        List<JSONObject> rows = new ArrayList<JSONObject>();
        for (Iterator<String> it = all.keys(); it.hasNext(); ) {
            String key = it.next();
            JSONObject f = key.startsWith("fills/") ? all.optJSONObject(key) : null;
            if (f != null && !"price".equals(f.optString("kind"))) rows.add(f);
        }
        Collections.sort(rows, new Comparator<JSONObject>() {
            @Override public int compare(JSONObject a, JSONObject b) { return a.optString("k").compareTo(b.optString("k")); }
        });
        for (JSONObject f : rows) if (!f.isNull("date") && f.optString("date").startsWith(today.substring(0, 7))) { s.month += f.optDouble("pesos", 0); s.fills++; }
        if (rows.isEmpty()) return s;
        JSONObject l = rows.get(rows.size() - 1);
        StringBuilder t = new StringBuilder("Last fill: ").append(l.isNull("date") ? "no date" : l.optString("date").equals(today) ? "today" : day(l.optString("date")));
        if (!l.isNull("price")) t.append(String.format(Locale.US, ", \u20b1%.2f/L", l.optDouble("price")));
        if (!l.isNull("station")) t.append(", ").append(l.optString("station"));
        s.last = t.toString();
        // the three round amounts used most in the last 15 fills, smallest first, as on the Log screen
        List<int[]> freq = new ArrayList<int[]>();
        for (int i = Math.max(0, rows.size() - 15); i < rows.size(); i++) {
            double p = rows.get(i).optDouble("pesos", 0);
            if (p % 100 != 0 || p < 500 || p > 5000) continue;
            int[] hit = null;
            for (int[] x : freq) if (x[0] == (int) p) hit = x;
            if (hit == null) freq.add(new int[] {(int) p, 1}); else hit[1]++;
        }
        Collections.sort(freq, new Comparator<int[]>() { @Override public int compare(int[] a, int[] b) { return b[1] != a[1] ? b[1] - a[1] : a[0] - b[0]; } });
        List<Integer> pick = new ArrayList<Integer>();
        for (int[] x : freq) if (pick.size() < 3) pick.add(x[0]);
        for (int d : new int[] {2000, 1500, 2500}) if (pick.size() < 3 && !pick.contains(d)) pick.add(d);
        Collections.sort(pick);
        for (int i = 0; i < 3; i++) s.amounts[i] = pick.get(i);
        return s;
    }
}
