package ar.fimpo.gimnasio;

import android.content.Context;
import android.content.SharedPreferences;
import android.location.Location;
import android.os.Build;
import android.os.SystemClock;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FileReader;
import java.util.ArrayList;
import java.util.Locale;

/**
 * Estado y calculo de un recorrido con GPS. Vive en memoria (para que el servicio y la pantalla
 * lo lean sin pasar por el WebView) y se guarda en disco punto a punto, asi un recorrido no se
 * pierde si Android cierra la app.
 */
final class RouteTrack {
    static final Object LOCK = new Object();
    static final String PREFS = "gym_route";
    static final String FILE = "route_active.csv";

    static String state = "idle";        // idle | running | paused
    static String mode = "correr";
    static double maxSpeed = 9;          // m/s: por encima se considera un salto del GPS
    static long startedAt = 0, accMs = 0, runSince = 0;
    static double dist = 0, gain = 0, loss = 0, refAlt = Double.NaN;
    static int seg = 0, rejects = 0;
    static double[] last = null;         // ultimo punto aceptado del tramo
    static final ArrayList<double[]> pts = new ArrayList<>();   // lat, lon, t, tramo, alt, precision
    // Ultima senal recibida (aunque no se haya contado)
    static double fixAcc = -1, curLat = 0, curLon = 0;
    static long fixAt = 0;
    // Diagnostico: senales recibidas, aceptadas y descartadas por motivo
    static int nFix = 0, nAcc = 0, rAcc = 0, rSpeed = 0, rStill = 0, rTime = 0, nForced = 0;
    static long lastAcceptAt = 0;
    static double lastMono = -1;           // reloj monotono (ms) del ultimo punto aceptado
    // Fuentes: GPS puro y ubicacion combinada del celular (satelites + wifi + antenas, Android 12+)
    static int nGps = 0, nFused = 0;
    static long gpsGoodAt = 0;             // ultima senal buena del GPS puro: mientras llegue, se ignora la combinada
    // Opciones: pausa automatica al frenar y aviso por voz en cada kilometro
    static boolean autoOn = false, voiceOn = false, autoPaused = false;
    static long lastMoveAt = 0;            // ultima vez que sumo distancia (hora del celular)
    static double[] anchor = null;         // donde quedo en pausa automatica
    static int nAuto = 0;                  // veces que se pauso solo
    // Pasos (sensor del celular)
    static int steps = 0;
    static float stepPrev = -1;
    // Kilometros cumplidos y tiempo en cada uno (para el aviso por voz)
    static int kmDone = 0, kmSpoken = 0;
    static long kmPrevMs = 0, kmLastMs = 0;
    // Intervalos (correr/caminar): fases "a" entrada en calor, "r" correr, "k" caminar, "c" vuelta a la calma
    static String ivSpec = "";
    static char[] ivK = null;
    static int[] ivS = null;
    static int ivSaid = -1, ivHalf = -1;
    static boolean ivEnd = false;
    static long ivOff = 0;                 // tiempo del recorrido en que empezaron los intervalos

    private RouteTrack() {}

    static long elapsedMs() {
        synchronized (LOCK) {
            return accMs + ("running".equals(state) && !autoPaused ? Math.max(0, System.currentTimeMillis() - runSince) : 0);
        }
    }

    static void begin(Context ctx, String m, double maxV, boolean auto, boolean voice, String iv) {
        synchronized (LOCK) {
            state = "running"; mode = m; maxSpeed = maxV; autoOn = auto; voiceOn = voice; autoPaused = false; anchor = null; nAuto = 0;
            steps = 0; stepPrev = -1; kmDone = 0; kmSpoken = 0; kmPrevMs = 0; kmLastMs = 0;
            setIntervals(iv); ivSaid = -1; ivHalf = -1; ivEnd = false; ivOff = 0;
            startedAt = System.currentTimeMillis(); accMs = 0; runSince = startedAt; lastMoveAt = startedAt;
            dist = 0; gain = 0; loss = 0; refAlt = Double.NaN; seg = 0; rejects = 0; last = null;
            pts.clear(); fixAcc = -1; fixAt = 0;
            nFix = nAcc = rAcc = rSpeed = rStill = rTime = nForced = 0; lastAcceptAt = 0; lastMono = -1;
            nGps = nFused = 0; gpsGoodAt = 0;
            try { new File(ctx.getFilesDir(), FILE).delete(); } catch (Exception e) { /* nada */ }
            save(ctx);
        }
    }

    static String diag() {
        synchronized (LOCK) {
            return "senales " + nFix + " (gps " + nGps + ", combinada " + nFused + ") · puntos " + nAcc + " · descartadas: precision " + rAcc + ", saltos " + rSpeed + ", quieto " + rStill + ", hora " + rTime + " · forzados " + nForced
                    + (fixAt > 0 ? " · ultima ±" + Math.round(fixAcc) + " m" : " · sin ninguna senal todavia");
        }
    }

    static void pause(Context ctx) {
        synchronized (LOCK) {
            if (!"running".equals(state)) return;
            if (!autoPaused) accMs += Math.max(0, System.currentTimeMillis() - runSince);
            state = "paused"; last = null; rejects = 0; seg++; autoPaused = false; anchor = null; stepPrev = -1;
            save(ctx);
        }
    }

    static void resume(Context ctx) {
        synchronized (LOCK) {
            if (!"paused".equals(state)) return;
            runSince = System.currentTimeMillis(); lastMoveAt = runSince;
            state = "running"; last = null; autoPaused = false; anchor = null;
            save(ctx);
        }
    }

    /** Termina: devuelve el resultado y deja todo en blanco. */
    static Object[] finish(Context ctx) {
        synchronized (LOCK) {
            if ("running".equals(state) && !autoPaused) accMs += Math.max(0, System.currentTimeMillis() - runSince);
            Object[] r = new Object[] { mode, startedAt, System.currentTimeMillis(), accMs, dist, gain, new ArrayList<>(pts), loss, steps, nAuto };
            clear(ctx);
            return r;
        }
    }

    static void clear(Context ctx) {
        synchronized (LOCK) {
            state = "idle"; accMs = 0; dist = 0; gain = 0; loss = 0; seg = 0; last = null; refAlt = Double.NaN; rejects = 0;
            autoPaused = false; anchor = null; steps = 0; stepPrev = -1; kmDone = 0; kmSpoken = 0;
            setIntervals(""); ivSaid = -1; ivHalf = -1; ivEnd = false; ivOff = 0;
            pts.clear();
            try { new File(ctx.getFilesDir(), FILE).delete(); } catch (Exception e) { /* nada */ }
            ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply();
        }
    }

    static void onLocation(Context ctx, Location l) {
        synchronized (LOCK) {
            boolean fused = "fused".equals(l.getProvider());
            float acc0 = l.hasAccuracy() ? l.getAccuracy() : 99;
            if ("running".equals(state)) { if (fused) nFused++; else nGps++; }
            if (fused) { if (System.currentTimeMillis() - gpsGoodAt < 5000) return; }   // el GPS puro anda: manda el
            else if (acc0 <= 35) gpsGoodAt = System.currentTimeMillis();
            fixAcc = acc0;
            fixAt = System.currentTimeMillis();
            curLat = l.getLatitude(); curLon = l.getLongitude();
            if (!"running".equals(state)) return;
            nFix++;
            if (fixAcc > 35) { rAcc++; return; }           // senal pobre
            // Tiempo con el reloj monotono del celular (la hora que trae el GPS puede saltar o venir corrida)
            long nowWall = System.currentTimeMillis(), nowMono = SystemClock.elapsedRealtime();
            double mono = Build.VERSION.SDK_INT >= 17 && l.getElapsedRealtimeNanos() > 0 ? l.getElapsedRealtimeNanos() / 1e6 : nowMono;
            if (mono > nowMono || nowMono - mono > 60000) mono = nowMono;
            double t = nowWall - (nowMono - mono);         // hora del celular en que se tomo la senal
            double alt = l.hasAltitude() ? l.getAltitude() : Double.NaN;
            if (autoPaused) {
                // En pausa automatica: se sigue solo cuando te alejaste 12 m del lugar donde frenaste
                float[] r0 = new float[1];
                if (anchor != null) Location.distanceBetween(anchor[0], anchor[1], l.getLatitude(), l.getLongitude(), r0);
                if (fixAcc > 25 || (anchor != null && r0[0] < 12)) { rStill++; return; }
                autoPaused = false; runSince = nowWall; lastMoveAt = nowWall; rejects = 0;
                if (last != null && anchor != null && last[3] == seg) addDist(r0[0]);
                last = null;                               // el punto nuevo arranca sin sumar otra vez
            }
            if (last != null) {
                float[] r = new float[1];
                Location.distanceBetween(last[0], last[1], l.getLatitude(), l.getLongitude(), r);
                double d = r[0], dt = (lastMono >= 0 ? mono - lastMono : t - last[2]) / 1000.0;
                if (dt <= 0) { rTime++; return; }
                double v = d / dt;
                // Nunca quedarse trabado: si hace 20 s que no entra un punto, la senal es buena y te moviste, se toma
                boolean stuck = nowWall - lastAcceptAt > 20000 && fixAcc <= 20 && d >= 15;
                if (v > maxSpeed) {                        // salto imposible: se ignora; si se repite, se reengancha
                    if (++rejects < 5 && !stuck) { rSpeed++; return; }
                    if (stuck) nForced++;
                    rejects = 0; seg++; last = null;
                } else {
                    rejects = 0;
                    if ((d < 3 || v < 0.3) && !stuck) { rStill++; return; }   // quieto: ruido del GPS
                    if (stuck && (d < 3 || v < 0.3)) nForced++;
                    addDist(d); lastMoveAt = nowWall;
                }
            }
            if (!Double.isNaN(alt)) {                      // desnivel con histeresis de 4 m
                if (Double.isNaN(refAlt)) refAlt = alt;
                else if (alt - refAlt >= 4) { gain += alt - refAlt; refAlt = alt; }
                else if (refAlt - alt >= 4) { loss += refAlt - alt; refAlt = alt; }
            }
            double[] p = new double[] { l.getLatitude(), l.getLongitude(), t, seg, Double.isNaN(alt) ? 0 : alt, fixAcc };
            pts.add(p); last = p; lastMono = mono; lastAcceptAt = nowWall; nAcc++;
            try {
                FileOutputStream fo = new FileOutputStream(new File(ctx.getFilesDir(), FILE), true);
                fo.write(String.format(Locale.US, "%.6f,%.6f,%d,%d,%.1f,%.1f\n", p[0], p[1], (long) p[2], (int) p[3], p[4], p[5]).getBytes("UTF-8"));
                fo.close();
            } catch (Exception e) { /* se pierde solo la copia de respaldo */ }
            save(ctx);
        }
    }

    /** Suma distancia y anota el tiempo de cada kilometro cumplido. */
    private static void addDist(double d) {
        int before = (int) (dist / 1000);
        dist += d;
        int after = (int) (dist / 1000);
        if (after > before) {
            long now = accMs + ("running".equals(state) && !autoPaused ? Math.max(0, System.currentTimeMillis() - runSince) : 0);
            kmPrevMs = kmLastMs; kmLastMs = now; kmDone = after;
        }
    }

    /** Pausa automatica: con buena senal y sin moverse un rato, el tiempo deja de correr. */
    static boolean autoCheck(Context ctx) {
        synchronized (LOCK) {
            if (!autoOn || autoPaused || !"running".equals(state)) return false;
            long now = System.currentTimeMillis(), lim = "bici".equals(mode) ? 8000 : 10000;
            if (fixAt == 0 || now - fixAt > 6000 || fixAcc > 25) return false;     // sin senal no se sabe si frenaste
            if (now - lastMoveAt < lim) return false;
            accMs += Math.max(0, lastMoveAt - runSince);   // el tiempo quieto no cuenta
            autoPaused = true; nAuto++;
            anchor = new double[] { curLat, curLon };
            save(ctx);
            return true;
        }
    }

    /** Pasos: el sensor da un total desde que se prendio el celular; se suma la diferencia. */
    static void onStep(Context ctx, float v) {
        synchronized (LOCK) {
            if (!"running".equals(state)) { stepPrev = -1; return; }
            if (stepPrev < 0 || v < stepPrev) { stepPrev = v; return; }
            float d = v - stepPrev; stepPrev = v;
            if (d > 0 && d < 5000) steps += (int) d;
        }
    }

    /** Texto para decir en voz alta si hay un kilometro nuevo, o null. */
    static String kmAnnouncement() {
        synchronized (LOCK) {
            if (!voiceOn || kmDone <= kmSpoken) return null;
            kmSpoken = kmDone;
            long lap = kmLastMs - kmPrevMs;
            String t = "Kilómetro " + kmDone + ". Tiempo, " + spoken(kmLastMs) + ".";
            if ("bici".equals(mode)) t += " Último kilómetro a " + Math.round(3600000.0 / Math.max(1, lap)) + " kilómetros por hora.";
            else t += " Último kilómetro, " + spoken(lap) + ".";
            return t;
        }
    }

    static void setIntervals(String spec) {
        ivSpec = spec == null ? "" : spec; ivK = null; ivS = null;
        if (ivSpec.isEmpty()) return;
        try {
            String[] p = ivSpec.split(",");
            char[] k = new char[p.length]; int[] s = new int[p.length];
            for (int i = 0; i < p.length; i++) { k[i] = p[i].charAt(0); s[i] = Integer.parseInt(p[i].substring(1)); }
            ivK = k; ivS = s;
        } catch (Exception e) { ivSpec = ""; ivK = null; ivS = null; }
    }

    /** Fase actual de los intervalos: {indice, segundos que faltan} o null. Indice = largo si termino. */
    static int[] ivPhase() {
        if (ivS == null) return null;
        long e = Math.max(0, elapsedMs() - ivOff) / 1000; int acc = 0;
        for (int i = 0; i < ivS.length; i++) { acc += ivS[i]; if (e < acc) return new int[] { i, (int) (acc - e) }; }
        return new int[] { ivS.length, 0 };
    }

    static String ivDur(int s) {
        int m = s / 60, x = s % 60;
        if (m == 0) return x + " segundos";
        String t = m == 1 ? "1 minuto" : m + " minutos";
        if (x == 30) return t + " y medio";
        if (x > 0) return t + " y " + x + " segundos";
        return t;
    }

    static String ivName(char k) { return k == 'r' ? "Corré" : k == 'a' ? "Entrada en calor" : k == 'c' ? "Vuelta a la calma" : "Caminá"; }

    /** Aviso de cambio de fase: {texto, tipo de vibracion} o null. */
    static String[] intervalCue() {
        synchronized (LOCK) {
            if (ivS == null || !"running".equals(state)) return null;
            int[] ph = ivPhase(); int i = ph[0];
            if (i >= ivS.length) {
                if (ivEnd) return null;
                ivEnd = true; ivSaid = i;
                return new String[] { "Terminaste los intervalos. Muy bien. Podés terminar el recorrido cuando quieras.", "e" };
            }
            if (i != ivSaid) {
                ivSaid = i;
                char k = ivK[i]; int s = ivS[i];
                int nRun = 0, myRun = 0;
                for (int j = 0; j < ivK.length; j++) if (ivK[j] == 'r') { nRun++; if (j <= i) myRun = nRun; }
                String t;
                if (k == 'r') t = "Corré " + ivDur(s) + "." + (nRun > 1 ? (myRun == nRun ? " Es la última." : " Repetición " + myRun + " de " + nRun + ".") : "");
                else if (k == 'a') t = "Entrada en calor: caminá " + ivDur(s) + " a paso vivo.";
                else if (k == 'c') t = "Vuelta a la calma: caminá " + ivDur(s) + " tranquilo.";
                else t = "Caminá " + ivDur(s) + ".";
                return new String[] { t, String.valueOf(k) };
            }
            if (ivK[i] == 'r' && ivS[i] >= 240 && ivHalf != i && ph[1] <= ivS[i] / 2) { ivHalf = i; return new String[] { "Vas por la mitad. Faltan " + ivDur(ph[1]) + ".", "h" }; }
            return null;
        }
    }

    /** Texto corto para la notificacion. */
    static String ivStatus() {
        synchronized (LOCK) {
            if (ivS == null) return null;
            int[] ph = ivPhase();
            if (ph[0] >= ivS.length) return "Intervalos terminados";
            int nRun = 0, myRun = 0;
            for (int j = 0; j < ivK.length; j++) if (ivK[j] == 'r') { nRun++; if (j <= ph[0]) myRun = nRun; }
            return ivName(ivK[ph[0]]) + " · faltan " + clock(ph[1] * 1000L) + (ivK[ph[0]] == 'r' && nRun > 1 ? " · " + myRun + " de " + nRun : "");
        }
    }

    static String spoken(long ms) {
        long s = Math.round(ms / 1000.0), h = s / 3600, m = (s % 3600) / 60, ss = s % 60;
        StringBuilder b = new StringBuilder();
        if (h > 0) b.append(h).append(h == 1 ? " hora " : " horas ");
        if (m > 0 || h > 0) b.append(m).append(m == 1 ? " minuto " : " minutos ");
        b.append(ss).append(ss == 1 ? " segundo" : " segundos");
        return b.toString().trim();
    }

    static void save(Context ctx) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putString("state", state).putString("mode", mode).putFloat("maxSpeed", (float) maxSpeed)
                .putLong("startedAt", startedAt).putLong("accMs", accMs).putLong("runSince", runSince)
                .putFloat("dist", (float) dist).putFloat("gain", (float) gain).putFloat("loss", (float) loss).putInt("seg", seg)
                .putBoolean("autoOn", autoOn).putBoolean("voiceOn", voiceOn).putBoolean("autoPaused", autoPaused).putInt("steps", steps)
                .putInt("kmDone", kmDone).putLong("kmLastMs", kmLastMs).putLong("kmPrevMs", kmPrevMs).putInt("nAuto", nAuto)
                .putString("ivSpec", ivSpec).putInt("ivSaid", ivSaid).putInt("ivHalf", ivHalf).putBoolean("ivEnd", ivEnd).putLong("ivOff", ivOff).apply();
    }

    /** Si la app se cerro con un recorrido en curso, lo recupera (queda en pausa). */
    static boolean restore(Context ctx) {
        synchronized (LOCK) {
            if (!"idle".equals(state)) return true;
            SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            String st = sp.getString("state", "idle");
            if ("idle".equals(st)) return false;
            mode = sp.getString("mode", "correr"); maxSpeed = sp.getFloat("maxSpeed", 9);
            startedAt = sp.getLong("startedAt", 0); accMs = sp.getLong("accMs", 0);
            if ("running".equals(st) && !sp.getBoolean("autoPaused", false)) accMs += Math.max(0, System.currentTimeMillis() - sp.getLong("runSince", System.currentTimeMillis()));
            autoOn = sp.getBoolean("autoOn", false); voiceOn = sp.getBoolean("voiceOn", false); autoPaused = false; anchor = null;
            steps = sp.getInt("steps", 0); stepPrev = -1; nAuto = sp.getInt("nAuto", 0);
            setIntervals(sp.getString("ivSpec", "")); ivSaid = sp.getInt("ivSaid", -1); ivHalf = sp.getInt("ivHalf", -1); ivEnd = sp.getBoolean("ivEnd", false); ivOff = sp.getLong("ivOff", 0);
            kmDone = sp.getInt("kmDone", 0); kmSpoken = kmDone; kmLastMs = sp.getLong("kmLastMs", 0); kmPrevMs = sp.getLong("kmPrevMs", 0);
            dist = sp.getFloat("dist", 0); gain = sp.getFloat("gain", 0); loss = sp.getFloat("loss", 0); seg = sp.getInt("seg", 0) + 1;
            last = null; lastMono = -1; rejects = 0; refAlt = Double.NaN; pts.clear();
            try {
                BufferedReader br = new BufferedReader(new FileReader(new File(ctx.getFilesDir(), FILE)));
                String ln;
                while ((ln = br.readLine()) != null) {
                    String[] a = ln.split(",");
                    if (a.length < 6) continue;
                    pts.add(new double[] { Double.parseDouble(a[0]), Double.parseDouble(a[1]), Double.parseDouble(a[2]), Double.parseDouble(a[3]), Double.parseDouble(a[4]), Double.parseDouble(a[5]) });
                }
                br.close();
            } catch (Exception e) { /* sin puntos guardados */ }
            state = "paused";
            return true;
        }
    }

    /** Velocidad actual (m/s): ultimos ~80 m o 40 s del mismo tramo; 0 si esta quieto o sin senal. */
    static double curSpeed() {
        synchronized (LOCK) {
            int n = pts.size();
            if (!"running".equals(state) || autoPaused || n < 2) return 0;
            double[] e = pts.get(n - 1);
            if (System.currentTimeMillis() - e[2] > 20000) return 0;
            double d = 0; int i = n - 1; float[] r = new float[1];
            while (i > 0 && pts.get(i - 1)[3] == e[3] && d < 80 && e[2] - pts.get(i - 1)[2] < 40000) {
                double[] a = pts.get(i - 1), b = pts.get(i);
                Location.distanceBetween(a[0], a[1], b[0], b[1], r);
                d += r[0]; i--;
            }
            double dt = (e[2] - pts.get(i)[2]) / 1000.0;
            return (d >= 15 && dt > 0) ? d / dt : 0;
        }
    }

    /** "5:52 /km" o "24,3 km/h" a partir de una velocidad en m/s. */
    static String rate(String m, double v) {
        if ("bici".equals(m)) return String.format(Locale.US, "%.1f km/h", v * 3.6).replace('.', ',');
        if (v <= 0.2) return "--:-- /km";
        return clock((long) (1000.0 / v * 1000)) + " /km";
    }

    static String clock(long ms) {
        long s = ms / 1000, h = s / 3600, m = (s % 3600) / 60;
        return h > 0 ? String.format(Locale.US, "%d:%02d:%02d", h, m, s % 60) : String.format(Locale.US, "%d:%02d", m, s % 60);
    }
}
