package io.github.luckicla.vesperal.launcher;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

/** Puente JS <-> Android expuesto como window.VesperalAndroid. */
public class NativeBridge {
    private static final int MAX_REDIRECTS = 8;

    private final Activity activity;
    private final WebView webView;
    private final SharedPreferences prefs;
    private final Map<String, AtomicBoolean> jobs = new ConcurrentHashMap<>();
    private volatile boolean destroyed = false;

    public NativeBridge(Activity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
        this.prefs = activity.getSharedPreferences("vesperal", Context.MODE_PRIVATE);
    }

    void destroy() {
        destroyed = true;
        for (AtomicBoolean c : jobs.values()) c.set(true);
    }

    /** Envía un evento a window.vesperalNative en el hilo UI. */
    void emit(JSONObject json) {
        final String js = "window.vesperalNative && window.vesperalNative(" + JSONObject.quote(json.toString()) + ")";
        activity.runOnUiThread(() -> {
            if (destroyed) return;
            webView.evaluateJavascript(js, null);
        });
    }

    private PackageInfo pkgInfo(String pkg) {
        try {
            return activity.getPackageManager().getPackageInfo(pkg, 0);
        } catch (Exception e) {
            return null;
        }
    }

    @JavascriptInterface
    public String info() {
        try {
            PackageInfo pi = pkgInfo(activity.getPackageName());
            JSONObject o = new JSONObject();
            o.put("appVersion", pi != null && pi.versionName != null ? pi.versionName : "");
            o.put("sdk", Build.VERSION.SDK_INT);
            o.put("abi", Build.SUPPORTED_ABIS.length > 0 ? Build.SUPPORTED_ABIS[0] : "");
            return o.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    @JavascriptInterface
    public String packageVersion(String pkg) {
        if (pkg == null) return "";
        PackageInfo pi = pkgInfo(pkg);
        return pi != null && pi.versionName != null ? pi.versionName : "";
    }

    @JavascriptInterface
    public String launch(String pkg) {
        try {
            Intent i = activity.getPackageManager().getLaunchIntentForPackage(pkg);
            if (i == null) return "missing";
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(i);
            return "ok";
        } catch (Exception e) {
            return "missing";
        }
    }

    @JavascriptInterface
    public String openUrl(String url) {
        try {
            Uri u = Uri.parse(url);
            String sch = u.getScheme();
            if (!"http".equalsIgnoreCase(sch) && !"https".equalsIgnoreCase(sch)) return "error";
            Intent i = new Intent(Intent.ACTION_VIEW, u);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(i);
            return "ok";
        } catch (Exception e) {
            return "error";
        }
    }

    // ---- Descargas ----

    private static boolean hostAllowed(URL u) {
        if (!"https".equalsIgnoreCase(u.getProtocol())) return false;
        String h = u.getHost().toLowerCase();
        return h.equals("github.com") || h.equals("objects.githubusercontent.com")
                || h.equals("release-assets.githubusercontent.com");
    }

    private File apkDir() {
        File d = new File(activity.getCacheDir(), "apks");
        d.mkdirs();
        return d;
    }

    @JavascriptInterface
    public String download(final String jobId, final String url, final String fileName) {
        if (jobId == null || url == null || fileName == null) return "error";
        final String safeName = new File(fileName).getName();
        if (safeName.isEmpty() || safeName.startsWith(".")) return "error";
        final AtomicBoolean cancel = new AtomicBoolean(false);
        jobs.put(jobId, cancel);
        new Thread(() -> runDownload(jobId, url, safeName, cancel), "vesperal-dl-" + jobId).start();
        return "ok";
    }

    private void fail(String jobId, String code) {
        try {
            emit(new JSONObject().put("type", "dl-error").put("jobId", jobId).put("code", code));
        } catch (Exception ignored) {
        }
    }

    private void runDownload(String jobId, String url, String fileName, AtomicBoolean cancel) {
        File dest = new File(apkDir(), fileName);
        File part = new File(apkDir(), fileName + ".part");
        HttpURLConnection conn = null;
        try {
            URL cur = new URL(url);
            for (int hop = 0; ; hop++) {
                if (hop > MAX_REDIRECTS || !hostAllowed(cur)) {
                    fail(jobId, "network");
                    return;
                }
                conn = (HttpURLConnection) cur.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(30000);
                conn.setRequestProperty("User-Agent", "VesperalLauncher-Android");
                int code = conn.getResponseCode();
                if (code >= 300 && code < 400) {
                    String loc = conn.getHeaderField("Location");
                    conn.disconnect();
                    conn = null;
                    if (loc == null) {
                        fail(jobId, "network");
                        return;
                    }
                    cur = new URL(cur, loc);
                    continue;
                }
                if (code != 200) {
                    fail(jobId, "network");
                    return;
                }
                break;
            }
            long total = conn.getContentLengthLong();
            long received = 0;
            long lastEmit = 0;
            try (InputStream in = conn.getInputStream(); FileOutputStream out = new FileOutputStream(part)) {
                byte[] buf = new byte[32 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) {
                    if (cancel.get()) {
                        part.delete();
                        fail(jobId, "cancelled");
                        return;
                    }
                    out.write(buf, 0, n);
                    received += n;
                    long now = System.currentTimeMillis();
                    if (now - lastEmit >= 250) {
                        lastEmit = now;
                        emit(new JSONObject().put("type", "dl-progress").put("jobId", jobId)
                                .put("received", received).put("total", total));
                    }
                }
            } catch (java.io.IOException e) {
                part.delete();
                fail(jobId, cancel.get() ? "cancelled" : "network");
                return;
            }
            if (cancel.get()) {
                part.delete();
                fail(jobId, "cancelled");
                return;
            }
            if (dest.exists()) dest.delete();
            if (!part.renameTo(dest)) {
                part.delete();
                fail(jobId, "io");
                return;
            }
            emit(new JSONObject().put("type", "dl-progress").put("jobId", jobId)
                    .put("received", received).put("total", total));
            emit(new JSONObject().put("type", "dl-done").put("jobId", jobId).put("path", dest.getAbsolutePath()));
        } catch (java.net.SocketTimeoutException | java.net.UnknownHostException | java.net.ConnectException e) {
            part.delete();
            fail(jobId, "network");
        } catch (Exception e) {
            part.delete();
            fail(jobId, "io");
        } finally {
            if (conn != null) conn.disconnect();
            jobs.remove(jobId);
        }
    }

    @JavascriptInterface
    public String cancelDownload(String jobId) {
        AtomicBoolean c = jobId == null ? null : jobs.get(jobId);
        if (c != null) c.set(true);
        return "ok";
    }

    // ---- Instalación ----

    @JavascriptInterface
    public String canInstall() {
        if (Build.VERSION.SDK_INT < 26) return "true";
        return activity.getPackageManager().canRequestPackageInstalls() ? "true" : "false";
    }

    @JavascriptInterface
    public String openInstallPermission() {
        try {
            Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + activity.getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(i);
        } catch (Exception ignored) {
        }
        return "ok";
    }

    @JavascriptInterface
    public String installApk(String path) {
        try {
            if (path == null) return "error";
            File f = new File(path).getCanonicalFile();
            File dir = apkDir().getCanonicalFile();
            if (!f.getPath().startsWith(dir.getPath() + File.separator) || !f.isFile()) return "error";
            if (canInstall().equals("false")) return "needs-permission";
            Uri uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".files", f);
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(i);
            return "ok";
        } catch (Exception e) {
            return "error";
        }
    }

    @JavascriptInterface
    public String uninstall(String pkg) {
        try {
            Intent i = new Intent(Intent.ACTION_DELETE, Uri.parse("package:" + pkg));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(i);
        } catch (Exception ignored) {
        }
        return "ok";
    }

    // ---- Preferencias ----

    @JavascriptInterface
    public String prefGet(String key) {
        String v = prefs.getString(key, "");
        return v == null ? "" : v;
    }

    @JavascriptInterface
    public String prefSet(String key, String value) {
        prefs.edit().putString(key, value).apply();
        return "ok";
    }

    @JavascriptInterface
    public String prefRemove(String key) {
        prefs.edit().remove(key).apply();
        return "ok";
    }
}
