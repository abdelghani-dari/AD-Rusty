package com.adrusty.lite;

import android.content.ClipData;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.TextUtils;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.core.content.FileProvider;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.GZIPInputStream;

/**
 * Lightweight standalone MainActivity for AD Lite (Koora Live & Sports).
 * Contains zero companion/accessibility/screen-capture/biometric hooks so the APK
 * stays compact, fast, hardened, and clean under Google Play Protect.
 */
public class MainActivity extends BridgeActivity {
    private LocalKooraProxyServer localKooraProxyServer = null;
    private View fullscreenCustomView = null;
    private WebChromeClient.CustomViewCallback fullscreenCustomCallback = null;
    private FrameLayout fullscreenContainer = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        try {
            localKooraProxyServer = new LocalKooraProxyServer();
            localKooraProxyServer.start();
        } catch (Throwable ignored) {
            localKooraProxyServer = null;
        }

        try {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                WebSettings settings = webView.getSettings();
                settings.setMediaPlaybackRequiresUserGesture(false);
                settings.setDomStorageEnabled(true);
                settings.setJavaScriptEnabled(true);
                // Hardened WebView surface: block file/content/geo access not needed for IPTV streaming
                settings.setAllowFileAccess(false);
                settings.setAllowContentAccess(false);
                settings.setGeolocationEnabled(false);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN) {
                    settings.setAllowFileAccessFromFileURLs(false);
                    settings.setAllowUniversalAccessFromFileURLs(false);
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
                }
                webView.addJavascriptInterface(new LiteNativeBridge(), "AdRustyAndroid");
                webView.setWebChromeClient(new BridgeWebChromeClient(getBridge()));
            }
        } catch (Throwable ignored) {}
    }

    private void showNativeFullscreenView(View view, WebChromeClient.CustomViewCallback callback) {
        try {
            if (fullscreenCustomView != null) {
                hideNativeFullscreenView();
            }
            fullscreenCustomView = view;
            fullscreenCustomCallback = callback;
            ViewGroup decor = (ViewGroup) getWindow().getDecorView();
            fullscreenContainer = new FrameLayout(this);
            fullscreenContainer.setBackgroundColor(Color.BLACK);
            fullscreenContainer.setFitsSystemWindows(false);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT_WATCH) {
                fullscreenContainer.setOnApplyWindowInsetsListener((v, insets) -> {
                    v.setPadding(0, 0, 0, 0);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        return android.view.WindowInsets.CONSUMED;
                    }
                    return insets.consumeSystemWindowInsets();
                });
            }
            fullscreenContainer.addView(
                    view,
                    new FrameLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.MATCH_PARENT
                    )
            );
            decor.addView(
                    fullscreenContainer,
                    new ViewGroup.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.MATCH_PARENT
                    )
            );
            fullscreenContainer.requestApplyInsets();
            applyImmersiveFullscreen(true);
        } catch (Throwable ignored) {}
    }

    private void hideNativeFullscreenView() {
        try {
            if (fullscreenContainer != null) {
                ViewGroup decor = (ViewGroup) getWindow().getDecorView();
                decor.removeView(fullscreenContainer);
                fullscreenContainer.removeAllViews();
                fullscreenContainer = null;
            }
            fullscreenCustomView = null;
            if (fullscreenCustomCallback != null) {
                try { fullscreenCustomCallback.onCustomViewHidden(); } catch (Throwable ignored) {}
                fullscreenCustomCallback = null;
            }
            applyImmersiveFullscreen(false);
        } catch (Throwable ignored) {}
    }

    private void applyImmersiveFullscreen(boolean enabled) {
        try {
            if (enabled) {
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    WindowManager.LayoutParams lp = getWindow().getAttributes();
                    lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                    getWindow().setAttributes(lp);
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    getWindow().setDecorFitsSystemWindows(false);
                    WindowInsetsController ctrl = getWindow().getInsetsController();
                    if (ctrl != null) {
                        ctrl.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                        ctrl.setSystemBarsBehavior(
                                WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                        );
                    }
                } else {
                    View decor = getWindow().getDecorView();
                    if (decor != null) {
                        decor.setSystemUiVisibility(
                                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        );
                    }
                }
            } else {
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    getWindow().setDecorFitsSystemWindows(true);
                    WindowInsetsController ctrl = getWindow().getInsetsController();
                    if (ctrl != null) {
                        ctrl.show(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                    }
                } else {
                    View decor = getWindow().getDecorView();
                    if (decor != null) {
                        decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
                    }
                }
            }
        } catch (Throwable ignored) {}
    }

    @Override
    public void onDestroy() {
        hideNativeFullscreenView();
        if (localKooraProxyServer != null) {
            try {
                localKooraProxyServer.stop();
            } catch (Throwable ignored) {}
            localKooraProxyServer = null;
        }
        super.onDestroy();
    }

    private final class LiteNativeBridge {
        @JavascriptInterface
        public String getAppVersion() {
            try {
                PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
                return info != null && info.versionName != null ? info.versionName : "1.2.0";
            } catch (Throwable ignored) {
                return "1.2.0";
            }
        }

        @JavascriptInterface
        public String getLocalStreamProxyOrigin() {
            if (localKooraProxyServer != null) {
                return localKooraProxyServer.getOrigin();
            }
            return "";
        }

        @JavascriptInterface
        public void setVideoFullscreenMode(final boolean enabled) {
            runOnUiThread(() -> applyImmersiveFullscreen(enabled));
        }

        @JavascriptInterface
        public boolean canRequestPackageInstalls() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                return getPackageManager().canRequestPackageInstalls();
            }
            return true;
        }

        @JavascriptInterface
        public void openInstallUnknownAppsSettings() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                runOnUiThread(() -> {
                    try {
                        Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                        intent.setData(Uri.parse("package:" + getPackageName()));
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                    } catch (Exception e) {
                        notifyWebUpdateProgress("error", 0, "Could not open install settings", e.getMessage());
                    }
                });
            }
        }

        @JavascriptInterface
        public void downloadAndInstallUpdate(final String apkUrl) {
            if (apkUrl == null || !(apkUrl.startsWith("https://github.com/abdelghani-dari/AD-Rusty/")
                    || apkUrl.startsWith("https://objects.githubusercontent.com/")
                    || apkUrl.startsWith("https://release-assets.githubusercontent.com/"))) {
                notifyWebUpdateProgress("error", 0, "Invalid update link", "Untrusted APK update URL");
                return;
            }
            String lowerUrl = apkUrl.toLowerCase(Locale.ROOT);
            if (!lowerUrl.contains("lite") || !lowerUrl.contains(".apk")) {
                notifyWebUpdateProgress("error", 0, "Invalid AD Lite package", "Updater strictly allows AD Lite APK releases only");
                return;
            }

            if (!canRequestPackageInstalls()) {
                notifyWebUpdateProgress("permission_required", 0, "Allow install permission to update in place", null);
                openInstallUnknownAppsSettings();
                return;
            }

            new Thread(() -> {
                HttpURLConnection conn = null;
                File updatesDir = new File(getCacheDir(), "updates");
                File apkFile = new File(updatesDir, "AD-Lite-Update.apk");
                try {
                    notifyWebUpdateProgress("downloading", 2, "Connecting to release server...", null);
                    String currentUrl = apkUrl;
                    int finalCode = -1;
                    for (int hop = 0; hop < 8; hop++) {
                        URL url = new URL(currentUrl);
                        conn = (HttpURLConnection) url.openConnection();
                        conn.setInstanceFollowRedirects(false);
                        conn.setConnectTimeout(12000);
                        conn.setReadTimeout(20000);
                        conn.setRequestProperty("User-Agent", "AD-Lite-Android/1.2");
                        conn.setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream, */*");
                        finalCode = conn.getResponseCode();
                        if (finalCode == HttpURLConnection.HTTP_MOVED_PERM
                                || finalCode == HttpURLConnection.HTTP_MOVED_TEMP
                                || finalCode == HttpURLConnection.HTTP_SEE_OTHER
                                || finalCode == 307 || finalCode == 308) {
                            String nextLoc = conn.getHeaderField("Location");
                            conn.disconnect();
                            conn = null;
                            if (nextLoc == null || nextLoc.isEmpty()) break;
                            String resolvedNext = new URL(url, nextLoc).toString();
                            if (!resolvedNext.startsWith("https://")) {
                                notifyWebUpdateProgress("error", 0, "Blocked insecure redirect", "Update server redirected to non-HTTPS URL");
                                return;
                            }
                            currentUrl = resolvedNext;
                            continue;
                        }
                        break;
                    }

                    if (conn == null || finalCode < 200 || finalCode >= 300) {
                        notifyWebUpdateProgress("error", 0, "Download failed", "Release file could not be downloaded (HTTP " + finalCode + ")");
                        return;
                    }

                    String ct = conn.getContentType() != null ? conn.getContentType().toLowerCase(Locale.ROOT) : "";
                    if (ct.contains("text/html") || ct.contains("application/json")) {
                        notifyWebUpdateProgress("error", 0, "Update unavailable", "Release server returned an invalid file");
                        return;
                    }

                    long total = -1L;
                    try {
                        String cl = conn.getHeaderField("Content-Length");
                        if (cl != null && !cl.isEmpty()) {
                            total = Long.parseLong(cl.trim());
                        }
                    } catch (Exception ignored) {
                        total = -1L;
                    }
                    if (!updatesDir.exists()) updatesDir.mkdirs();
                    if (apkFile.exists()) apkFile.delete();

                    long downloaded = 0L;
                    try (InputStream in = conn.getInputStream();
                         FileOutputStream out = new FileOutputStream(apkFile)) {
                        byte[] buf = new byte[16384];
                        long lastNotify = 0;
                        int n;
                        while ((n = in.read(buf)) != -1) {
                            out.write(buf, 0, n);
                            downloaded += n;
                            long nowMs = System.currentTimeMillis();
                            if (nowMs - lastNotify >= 120) {
                                lastNotify = nowMs;
                                int pct = total > 0
                                    ? (int) Math.min(97, (downloaded * 97) / total)
                                    : (int) Math.min(94, downloaded / 65536);
                                notifyWebUpdateProgress("downloading", Math.max(2, pct), "Downloading AD Lite update...", null);
                            }
                        }
                        out.flush();
                    }

                    if (downloaded < 100_000L || (total > 0 && downloaded < total)) {
                        apkFile.delete();
                        notifyWebUpdateProgress("error", 0, "Incomplete download", "Connection dropped before the APK finished downloading");
                        return;
                    }

                    byte[] magic = new byte[4];
                    int magicRead;
                    try (FileInputStream fis = new FileInputStream(apkFile)) {
                        magicRead = fis.read(magic);
                    }
                    if (magicRead < 4
                            || magic[0] != 0x50 || magic[1] != 0x4B
                            || (magic[2] != 0x03 && magic[2] != 0x05)
                            || (magic[3] != 0x04 && magic[3] != 0x06)) {
                        apkFile.delete();
                        notifyWebUpdateProgress("error", 0, "Corrupt update file", "Downloaded package failed verification");
                        return;
                    }

                    // Strictly verify the downloaded APK matches AD Lite's package ID (com.adrusty.lite)
                    try {
                        PackageInfo archiveInfo = getPackageManager().getPackageArchiveInfo(apkFile.getAbsolutePath(), 0);
                        if (archiveInfo == null || archiveInfo.packageName == null || !getPackageName().equals(archiveInfo.packageName)) {
                            apkFile.delete();
                            notifyWebUpdateProgress("error", 0, "Wrong app package", "Downloaded APK does not match AD Lite");
                            return;
                        }
                    } catch (Throwable verifyErr) {
                        apkFile.delete();
                        notifyWebUpdateProgress("error", 0, "Package verification failed", "Could not verify AD Lite APK");
                        return;
                    }

                    Uri apkUri = FileProvider.getUriForFile(
                        MainActivity.this,
                        getPackageName() + ".fileprovider",
                        apkFile
                    );
                    Intent installIntent = new Intent(Intent.ACTION_VIEW);
                    installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                    installIntent.setClipData(ClipData.newUri(getContentResolver(), "AD Lite Update", apkUri));
                    installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    try {
                        List<ResolveInfo> resolvers = getPackageManager().queryIntentActivities(installIntent, PackageManager.MATCH_DEFAULT_ONLY);
                        for (ResolveInfo info : resolvers) {
                            if (info.activityInfo != null && info.activityInfo.packageName != null) {
                                grantUriPermission(info.activityInfo.packageName, apkUri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                            }
                        }
                    } catch (Throwable ignored) {}

                    notifyWebUpdateProgress("installing", 100, "Opening Android installer...", null);
                    runOnUiThread(() -> {
                        try {
                            startActivity(installIntent);
                        } catch (Exception launchErr) {
                            notifyWebUpdateProgress("error", 0, "Could not launch installer", launchErr.getMessage());
                        }
                    });
                } catch (Exception e) {
                    if (apkFile.exists()) apkFile.delete();
                    notifyWebUpdateProgress("error", 0, "Update failed", e.getMessage() != null ? e.getMessage() : "Download error");
                } finally {
                    if (conn != null) conn.disconnect();
                }
            }).start();
        }
    }

    private static String escapeJsString(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\")
                .replace("\"", "\\\"")
                .replace("\n", "\\n")
                .replace("\r", "\\r");
    }

    private void notifyWebUpdateProgress(String status, int percent, String message, String error) {
        final String js = "window.dispatchEvent(new CustomEvent('ad-rusty-update-progress',{detail:{"
            + "\"status\":\"" + escapeJsString(status) + "\","
            + "\"percent\":" + percent + ","
            + "\"message\":\"" + escapeJsString(message) + "\","
            + "\"error\":" + (error == null ? "null" : "\"" + escapeJsString(error) + "\"")
            + "}}));";
        runOnUiThread(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().evaluateJavascript(js, null);
            }
        });
    }

    /**
     * Loopback-only HTTP relay for Koora Live IPTV & HLS streams on Android / Android TV.
     * Enforces strict public-IP SSRF validation on every hop, rewrites HLS manifests,
     * probes MPEG-TS codecs, and manages Stalker/MAC single-slot connections cleanly.
     */
    private static final class LocalKooraProxyServer {
        private volatile boolean running = false;
        private ServerSocket serverSocket = null;
        private int boundPort = 0;
        private Thread acceptThread = null;
        private final ExecutorService workers = Executors.newCachedThreadPool();
        private final ConcurrentHashMap<String, HttpURLConnection> activeMacSlots = new ConcurrentHashMap<>();

        void start() throws Exception {
            if (running) return;
            serverSocket = new ServerSocket(0, 32, InetAddress.getByName("127.0.0.1"));
            boundPort = serverSocket.getLocalPort();
            running = true;
            acceptThread = new Thread(() -> {
                while (running && serverSocket != null && !serverSocket.isClosed()) {
                    try {
                        final Socket client = serverSocket.accept();
                        workers.execute(() -> handleClient(client));
                    } catch (Throwable ignored) {
                        if (!running) break;
                    }
                }
            }, "AdLiteKooraProxyAccept");
            acceptThread.setDaemon(true);
            acceptThread.start();
        }

        void stop() {
            running = false;
            try {
                for (HttpURLConnection conn : activeMacSlots.values()) {
                    try { conn.disconnect(); } catch (Throwable ignored) {}
                }
                activeMacSlots.clear();
            } catch (Throwable ignored) {}
            if (serverSocket != null) {
                try { serverSocket.close(); } catch (Throwable ignored) {}
                serverSocket = null;
            }
            workers.shutdownNow();
        }

        String getOrigin() {
            return (running && boundPort > 0) ? ("http://127.0.0.1:" + boundPort) : "";
        }

        private static String defaultUaForUrl(String urlStr) {
            String lower = urlStr.toLowerCase(Locale.ROOT);
            if (lower.contains("extension=ts")
                    || lower.contains("output=ts")
                    || lower.contains("play/live.php")
                    || lower.endsWith(".ts")) {
                return "VLC/3.0.20 LibVLC/3.0.20";
            }
            return "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
        }

        private static boolean isPublicIp(InetAddress addr) {
            if (addr == null
                    || addr.isAnyLocalAddress()
                    || addr.isLoopbackAddress()
                    || addr.isLinkLocalAddress()
                    || addr.isSiteLocalAddress()
                    || addr.isMulticastAddress()) {
                return false;
            }
            byte[] b = addr.getAddress();
            if (b.length == 4) {
                int b0 = b[0] & 0xff;
                int b1 = b[1] & 0xff;
                if (b0 == 0 || b0 == 10 || b0 == 127) return false;
                if (b0 == 100 && b1 >= 64 && b1 <= 127) return false;
                if (b0 == 169 && b1 == 254) return false;
                if (b0 == 172 && b1 >= 16 && b1 <= 31) return false;
                if (b0 == 192 && b1 == 168) return false;
                if (b0 >= 224) return false;
                return true;
            }
            if (b.length == 16) {
                int b0 = b[0] & 0xff;
                if ((b0 & 0xfe) == 0xfc) return false;
                if (b0 == 0xfe && ((b[1] & 0xc0) == 0x80)) return false;
                return true;
            }
            return false;
        }

        private static URL validatePublicUrl(String raw) {
            if (raw == null) return null;
            String trimmed = raw.trim();
            if (trimmed.isEmpty() || trimmed.length() > 4096) return null;
            try {
                URL parsed = new URL(trimmed);
                String proto = parsed.getProtocol() != null ? parsed.getProtocol().toLowerCase(Locale.ROOT) : "";
                if (!"http".equals(proto) && !"https".equals(proto)) return null;
                String host = parsed.getHost();
                if (host == null || host.isEmpty()) return null;
                String lowerHost = host.toLowerCase(Locale.ROOT);
                if ("localhost".equals(lowerHost) || lowerHost.endsWith(".local") || lowerHost.endsWith(".internal")) {
                    return null;
                }
                InetAddress[] resolved = InetAddress.getAllByName(host);
                if (resolved == null || resolved.length == 0) return null;
                for (InetAddress addr : resolved) {
                    if (!isPublicIp(addr)) return null;
                }
                return parsed;
            } catch (Throwable ignored) {
                return null;
            }
        }

        private static Map<String, String> parseQuery(String query) {
            Map<String, String> out = new HashMap<>();
            if (query == null || query.isEmpty()) return out;
            String[] pairs = query.split("&");
            for (String pair : pairs) {
                int eq = pair.indexOf('=');
                if (eq <= 0) continue;
                try {
                    String k = URLDecoder.decode(pair.substring(0, eq), "UTF-8");
                    String v = URLDecoder.decode(pair.substring(eq + 1), "UTF-8");
                    out.put(k, v);
                } catch (Throwable ignored) {}
            }
            return out;
        }

        private static String cleanHeaderVal(String val, int maxLen) {
            if (val == null) return "";
            String cleaned = val.replace("\r", "").replace("\n", "").trim();
            if (cleaned.length() > maxLen) cleaned = cleaned.substring(0, maxLen);
            return cleaned;
        }

        private static String macSlotKey(URL url) {
            if (url == null) return null;
            String query = url.getQuery();
            if (query == null || query.isEmpty()) return null;
            Map<String, String> q = parseQuery(query);
            String mac = q.get("mac");
            if (mac == null || mac.trim().isEmpty()) return null;
            String host = url.getHost() != null ? url.getHost().toLowerCase(Locale.ROOT) : "";
            return host + "|" + mac.trim().toLowerCase(Locale.ROOT);
        }

        private static HttpURLConnection openHop(URL url, String customUa, String customReferer, int connectMs, int readMs) throws Exception {
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(connectMs);
            conn.setReadTimeout(readMs);
            conn.setRequestMethod("GET");
            String urlStr = url.toString();
            String urlLow = urlStr.toLowerCase(Locale.ROOT);
            String pathLow = url.getPath() != null ? url.getPath().toLowerCase(Locale.ROOT) : "";
            boolean isManifest = pathLow.endsWith(".m3u8") || pathLow.endsWith(".m3u");
            boolean isBinaryMedia = !isManifest && (urlLow.contains("extension=ts")
                    || urlLow.contains("output=ts")
                    || pathLow.endsWith(".ts")
                    || pathLow.endsWith(".m4s")
                    || pathLow.endsWith(".mp4")
                    || pathLow.endsWith(".aac"));
            String ua = !TextUtils.isEmpty(customUa) ? customUa : defaultUaForUrl(urlStr);
            conn.setRequestProperty("User-Agent", ua);
            conn.setRequestProperty("Accept", "*/*");
            if (isBinaryMedia) {
                conn.setRequestProperty("Accept-Encoding", "identity");
            }
            if (!TextUtils.isEmpty(customReferer)) {
                String lowerRef = customReferer.toLowerCase(Locale.ROOT);
                if (lowerRef.startsWith("http://") || lowerRef.startsWith("https://")) {
                    conn.setRequestProperty("Referer", customReferer);
                    try {
                        URL refUrl = new URL(customReferer);
                        int refPort = refUrl.getPort();
                        String origin = refUrl.getProtocol() + "://" + refUrl.getHost() + (refPort > 0 ? ":" + refPort : "");
                        conn.setRequestProperty("Origin", origin);
                    } catch (Throwable ignored) {}
                }
            }
            conn.connect();
            return conn;
        }

        private static InputStream openDecodedStream(HttpURLConnection conn) throws Exception {
            InputStream raw = conn.getInputStream();
            String enc = conn.getContentEncoding();
            if (enc != null && enc.toLowerCase(Locale.ROOT).contains("gzip")) {
                return new GZIPInputStream(raw);
            }
            return raw;
        }

        private static void writeSimpleResponse(OutputStream os, int status, String reason, String contentType, byte[] body) {
            try {
                String headers = "HTTP/1.1 " + status + " " + reason + "\r\n"
                        + "Content-Type: " + contentType + "\r\n"
                        + "Content-Length: " + body.length + "\r\n"
                        + "Access-Control-Allow-Origin: *\r\n"
                        + "Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n"
                        + "Access-Control-Allow-Headers: Content-Type, Accept, Range\r\n"
                        + "Cache-Control: no-store\r\n"
                        + "Connection: close\r\n\r\n";
                os.write(headers.getBytes(StandardCharsets.US_ASCII));
                if (body.length > 0) os.write(body);
                os.flush();
            } catch (Throwable ignored) {}
        }

        private static String trimLiveHlsWindow(String manifest) {
            if (manifest.contains("#EXT-X-ENDLIST") || manifest.contains("#EXT-X-STREAM-INF:")) {
                return manifest;
            }
            String[] lines = manifest.split("\\r?\\n");
            List<String> headers = new ArrayList<>();
            List<List<String>> segments = new ArrayList<>();
            List<String> currentSeg = new ArrayList<>();
            boolean seenSeg = false;
            for (String raw : lines) {
                String t = raw.trim();
                if (t.isEmpty()) continue;
                if (!seenSeg && t.startsWith("#") && !t.startsWith("#EXTINF:") && !t.startsWith("#EXT-X-PROGRAM-DATE-TIME:")) {
                    headers.add(raw);
                    continue;
                }
                seenSeg = true;
                currentSeg.add(raw);
                if (!t.startsWith("#")) {
                    segments.add(currentSeg);
                    currentSeg = new ArrayList<>();
                }
            }
            if (segments.size() <= 32) {
                return manifest;
            }
            int keepCount = 22;
            int dropCount = segments.size() - keepCount;
            String lastKey = null;
            String lastMap = null;
            int droppedDisc = 0;
            for (int i = 0; i < dropCount; i++) {
                for (String sLine : segments.get(i)) {
                    String st = sLine.trim();
                    if (st.startsWith("#EXT-X-KEY:")) lastKey = sLine;
                    else if (st.startsWith("#EXT-X-MAP:")) lastMap = sLine;
                    else if (st.startsWith("#EXT-X-DISCONTINUITY") && !st.startsWith("#EXT-X-DISCONTINUITY-SEQUENCE:")) {
                        droppedDisc++;
                    }
                }
            }
            boolean hasMediaSeq = false;
            boolean hasDiscSeq = false;
            boolean hasKeyInHeader = false;
            boolean hasMapInHeader = false;
            StringBuilder out = new StringBuilder(16384);
            for (String h : headers) {
                String ht = h.trim();
                if (ht.startsWith("#EXT-X-MEDIA-SEQUENCE:")) {
                    hasMediaSeq = true;
                    try {
                        long seq = Long.parseLong(ht.substring("#EXT-X-MEDIA-SEQUENCE:".length()).trim());
                        out.append("#EXT-X-MEDIA-SEQUENCE:").append(seq + dropCount).append("\n");
                    } catch (Throwable ignored) {
                        out.append(h).append("\n");
                    }
                } else if (ht.startsWith("#EXT-X-DISCONTINUITY-SEQUENCE:")) {
                    hasDiscSeq = true;
                    try {
                        long dseq = Long.parseLong(ht.substring("#EXT-X-DISCONTINUITY-SEQUENCE:".length()).trim());
                        out.append("#EXT-X-DISCONTINUITY-SEQUENCE:").append(dseq + droppedDisc).append("\n");
                    } catch (Throwable ignored) {
                        out.append(h).append("\n");
                    }
                } else if (ht.startsWith("#EXT-X-KEY:")) {
                    hasKeyInHeader = true;
                    out.append(lastKey != null ? lastKey : h).append("\n");
                } else if (ht.startsWith("#EXT-X-MAP:")) {
                    hasMapInHeader = true;
                    out.append(lastMap != null ? lastMap : h).append("\n");
                } else {
                    out.append(h).append("\n");
                }
            }
            if (!hasMediaSeq) out.append("#EXT-X-MEDIA-SEQUENCE:").append(dropCount).append("\n");
            if (!hasDiscSeq && droppedDisc > 0) out.append("#EXT-X-DISCONTINUITY-SEQUENCE:").append(droppedDisc).append("\n");
            if (!hasKeyInHeader && lastKey != null) out.append(lastKey).append("\n");
            if (!hasMapInHeader && lastMap != null) out.append(lastMap).append("\n");
            for (int i = dropCount; i < segments.size(); i++) {
                for (String sLine : segments.get(i)) {
                    out.append(sLine).append("\n");
                }
            }
            return out.toString();
        }

        private String rewriteHlsManifest(String rawManifest, URL baseUrl, String ua, String referer) {
            String manifest = trimLiveHlsWindow(rawManifest);
            StringBuilder out = new StringBuilder(manifest.length() + 1024);
            String proxyPrefix = getOrigin() + "/api/koora/proxy?url=";
            String extra = "&hls=1";
            try {
                if (!TextUtils.isEmpty(ua)) extra += "&ua=" + URLEncoder.encode(ua, "UTF-8");
                if (!TextUtils.isEmpty(referer)) extra += "&referer=" + URLEncoder.encode(referer, "UTF-8");
            } catch (Throwable ignored) {}

            String[] lines = manifest.split("\\r?\\n");
            for (String line : lines) {
                String trimmed = line.trim();
                if (trimmed.isEmpty()) {
                    out.append(line).append("\n");
                    continue;
                }
                if (trimmed.startsWith("#")) {
                    StringBuilder lb = new StringBuilder(line.length() + 128);
                    int cursor = 0;
                    while (cursor < line.length()) {
                        int uriPos = line.indexOf("URI=\"", cursor);
                        if (uriPos < 0) {
                            lb.append(line, cursor, line.length());
                            break;
                        }
                        int valStart = uriPos + 5;
                        int valEnd = line.indexOf('"', valStart);
                        if (valEnd <= valStart) {
                            lb.append(line, cursor, line.length());
                            break;
                        }
                        lb.append(line, cursor, valStart);
                        String rawUri = line.substring(valStart, valEnd);
                        try {
                            URL resolved = new URL(baseUrl, rawUri);
                            lb.append(proxyPrefix).append(URLEncoder.encode(resolved.toString(), "UTF-8")).append(extra);
                        } catch (Throwable ignored) {
                            lb.append(rawUri);
                        }
                        cursor = valEnd;
                    }
                    out.append(lb).append("\n");
                    continue;
                }
                try {
                    URL resolved = new URL(baseUrl, trimmed);
                    out.append(proxyPrefix)
                            .append(URLEncoder.encode(resolved.toString(), "UTF-8"))
                            .append(extra)
                            .append("\n");
                } catch (Throwable ignored) {
                    out.append(line).append("\n");
                }
            }
            return out.toString();
        }

        private static String[] inspectMpegTsCodecs(byte[] buf, int len) {
            int sync = -1;
            int limit = Math.min(len - 377, 4096);
            for (int i = 0; i <= limit; i++) {
                if ((buf[i] & 0xff) == 0x47
                        && (buf[i + 188] & 0xff) == 0x47
                        && (buf[i + 376] & 0xff) == 0x47) {
                    sync = i;
                    break;
                }
            }
            if (sync < 0) return new String[]{"0", "unknown", "unknown"};

            int pmtPid = -1;
            String videoCodec = "unknown";
            String audioCodec = "unknown";

            for (int i = sync; i + 188 <= len; i += 188) {
                if ((buf[i] & 0xff) != 0x47) continue;
                boolean pusi = ((buf[i + 1] & 0x40) != 0);
                int pid = ((buf[i + 1] & 0x1f) << 8) | (buf[i + 2] & 0xff);
                int afc = (buf[i + 3] >> 4) & 0x03;
                if ((afc & 0x01) == 0 || !pusi) continue;
                int off = i + 4;
                if ((afc & 0x02) != 0) {
                    if (off >= i + 188) continue;
                    off += 1 + (buf[off] & 0xff);
                }
                if (off >= i + 188) continue;
                int pointer = buf[off] & 0xff;
                off += 1 + pointer;
                if (off + 8 >= i + 188) continue;

                int tableId = buf[off] & 0xff;
                int secLen = ((buf[off + 1] & 0x0f) << 8) | (buf[off + 2] & 0xff);
                if (pid == 0 && tableId == 0x00 && pmtPid < 0) {
                    int p = off + 8;
                    int end = Math.min(off + 3 + secLen - 4, i + 188);
                    while (p + 4 <= end) {
                        int progNum = ((buf[p] & 0xff) << 8) | (buf[p + 1] & 0xff);
                        int candidate = ((buf[p + 2] & 0x1f) << 8) | (buf[p + 3] & 0xff);
                        if (progNum != 0) {
                            pmtPid = candidate;
                            break;
                        }
                        p += 4;
                    }
                } else if (pmtPid >= 0 && pid == pmtPid && tableId == 0x02) {
                    if (off + 12 >= i + 188) continue;
                    int progInfoLen = ((buf[off + 10] & 0x0f) << 8) | (buf[off + 11] & 0xff);
                    int p = off + 12 + progInfoLen;
                    int end = Math.min(off + 3 + secLen - 4, i + 188);
                    while (p + 5 <= end) {
                        int st = buf[p] & 0xff;
                        int esLen = ((buf[p + 3] & 0x0f) << 8) | (buf[p + 4] & 0xff);
                        if (st == 0x1b) videoCodec = "h264";
                        else if (st == 0x24) videoCodec = "hevc";
                        else if ((st == 0x01 || st == 0x02) && "unknown".equals(videoCodec)) videoCodec = "mpeg2";
                        else if (st == 0x0f || st == 0x11) audioCodec = "aac";
                        else if ((st == 0x03 || st == 0x04) && "unknown".equals(audioCodec)) audioCodec = "mp2";
                        else if ((st == 0x81 || st == 0x87 || st == 0x06) && "unknown".equals(audioCodec)) audioCodec = "ac3";
                        p += 5 + esLen;
                    }
                    if (!"unknown".equals(videoCodec)) break;
                }
            }
            return new String[]{"1", videoCodec, audioCodec};
        }

        private void handleClient(Socket client) {
            try (Socket sock = client) {
                sock.setSoTimeout(15000);
                sock.setTcpNoDelay(true);
                BufferedReader reader = new BufferedReader(new InputStreamReader(sock.getInputStream(), StandardCharsets.US_ASCII));
                OutputStream os = sock.getOutputStream();

                String reqLine = reader.readLine();
                if (reqLine == null || reqLine.isEmpty() || reqLine.length() > 8192) return;
                String hostHeader = "";
                String line;
                int headerCount = 0;
                while ((line = reader.readLine()) != null && !line.isEmpty()) {
                    if (++headerCount > 64 || line.length() > 4096) {
                        writeSimpleResponse(os, 431, "Request Header Fields Too Large", "application/json", "{\"ok\":false}".getBytes(StandardCharsets.UTF_8));
                        return;
                    }
                    int colon = line.indexOf(':');
                    if (colon > 0) {
                        String hk = line.substring(0, colon).trim().toLowerCase(Locale.ROOT);
                        if ("host".equals(hk)) {
                            hostHeader = line.substring(colon + 1).trim().toLowerCase(Locale.ROOT);
                        }
                    }
                }
                sock.setSoTimeout(0);

                // Defeat DNS-rebinding attacks: only accept loopback Host headers
                if (!hostHeader.isEmpty()) {
                    String hostOnly = hostHeader;
                    int portColon = hostHeader.lastIndexOf(':');
                    if (portColon > 0) hostOnly = hostHeader.substring(0, portColon);
                    if (!"127.0.0.1".equals(hostOnly) && !"localhost".equals(hostOnly)) {
                        writeSimpleResponse(os, 403, "Forbidden", "application/json", "{\"ok\":false}".getBytes(StandardCharsets.UTF_8));
                        return;
                    }
                }

                String[] parts = reqLine.split(" ");
                if (parts.length < 2) {
                    writeSimpleResponse(os, 400, "Bad Request", "application/json", "{\"ok\":false}".getBytes(StandardCharsets.UTF_8));
                    return;
                }
                String method = parts[0].toUpperCase(Locale.ROOT);
                String target = parts[1];

                if ("OPTIONS".equals(method)) {
                    writeSimpleResponse(os, 204, "No Content", "text/plain", new byte[0]);
                    return;
                }
                if (!"GET".equals(method) && !"HEAD".equals(method)) {
                    writeSimpleResponse(os, 405, "Method Not Allowed", "application/json", "{\"ok\":false}".getBytes(StandardCharsets.UTF_8));
                    return;
                }

                String path = target;
                String query = "";
                int qIdx = target.indexOf('?');
                if (qIdx >= 0) {
                    path = target.substring(0, qIdx);
                    query = target.substring(qIdx + 1);
                }

                Map<String, String> params = parseQuery(query);
                if ("/api/koora/probe".equals(path)) {
                    handleProbe(params, os);
                } else if ("/api/koora/proxy".equals(path)) {
                    handleProxy(params, os);
                } else {
                    writeSimpleResponse(os, 404, "Not Found", "application/json", "{\"ok\":false}".getBytes(StandardCharsets.UTF_8));
                }
            } catch (Throwable ignored) {}
        }

        private void handleProbe(Map<String, String> params, OutputStream os) {
            URL current = validatePublicUrl(params.get("url"));
            if (current == null) {
                writeSimpleResponse(os, 400, "Bad Request", "application/json", "{\"ok\":false,\"status\":400}".getBytes(StandardCharsets.UTF_8));
                return;
            }
            String ua = cleanHeaderVal(params.get("ua"), 240);
            String ref = cleanHeaderVal(params.get("referer"), 512);
            boolean ok = false;
            boolean busy = false;
            int status = 0;
            String videoCodec = "unknown";
            String audioCodec = "unknown";

            for (int hop = 0; hop < 4; hop++) {
                HttpURLConnection conn = null;
                try {
                    conn = openHop(current, ua, ref, 3800, 3500);
                    status = conn.getResponseCode();
                    if (status >= 300 && status < 400) {
                        String loc = conn.getHeaderField("Location");
                        conn.disconnect();
                        if (TextUtils.isEmpty(loc)) break;
                        URL next = validatePublicUrl(new URL(current, loc).toString());
                        if (next == null) break;
                        current = next;
                        continue;
                    }
                    if (status == 461 || status == 429) {
                        busy = true;
                        break;
                    }
                    String ct = conn.getContentType() != null ? conn.getContentType().toLowerCase(Locale.ROOT) : "";
                    String pathLower = current.getPath() != null ? current.getPath().toLowerCase(Locale.ROOT) : "";
                    boolean isHtml = ct.contains("text/html") && !pathLower.endsWith(".html");
                    if (status >= 200 && status < 300 && !isHtml) {
                        InputStream is = openDecodedStream(conn);
                        byte[] sample = new byte[32768];
                        int total = 0;
                        long deadline = System.currentTimeMillis() + 3000L;
                        while (total < sample.length && System.currentTimeMillis() < deadline) {
                            int r = is.read(sample, total, sample.length - total);
                            if (r <= 0) break;
                            total += r;
                            if (total >= 16384) break;
                        }
                        if (total > 0) {
                            String asText = new String(sample, 0, Math.min(total, 4096), StandardCharsets.UTF_8).trim();
                            if (asText.startsWith("#EXTM3U")) {
                                for (String l : asText.split("\\r?\\n")) {
                                    String t = l.trim();
                                    if (!t.isEmpty() && !t.startsWith("#")) {
                                        ok = true;
                                        break;
                                    }
                                }
                                videoCodec = "hls";
                            } else {
                                String[] ts = inspectMpegTsCodecs(sample, total);
                                if ("1".equals(ts[0])) {
                                    ok = true;
                                    videoCodec = ts[1];
                                    audioCodec = ts[2];
                                } else if (ct.contains("video/") || ct.contains("audio/")) {
                                    ok = total >= 512;
                                }
                            }
                        }
                    }
                    break;
                } catch (Throwable ignored) {
                    break;
                } finally {
                    if (conn != null) {
                        try { conn.disconnect(); } catch (Throwable ignored) {}
                    }
                }
            }

            String json = "{\"ok\":" + ok
                    + ",\"busy\":" + busy
                    + ",\"status\":" + status
                    + ",\"videoCodec\":\"" + videoCodec + "\""
                    + ",\"audioCodec\":\"" + audioCodec + "\""
                    + ",\"localTranscoderAvailable\":false}";
            writeSimpleResponse(os, 200, "OK", "application/json", json.getBytes(StandardCharsets.UTF_8));
        }

        private void handleProxy(Map<String, String> params, OutputStream os) {
            URL current = validatePublicUrl(params.get("url"));
            if (current == null) {
                writeSimpleResponse(os, 400, "Bad Request", "application/json", "{\"ok\":false,\"error\":\"Invalid URL\"}".getBytes(StandardCharsets.UTF_8));
                return;
            }
            String ua = cleanHeaderVal(params.get("ua"), 240);
            String ref = cleanHeaderVal(params.get("referer"), 512);
            String slotKey = macSlotKey(current);
            if (slotKey != null) {
                HttpURLConnection prev = activeMacSlots.remove(slotKey);
                if (prev != null) {
                    try { prev.disconnect(); } catch (Throwable ignored) {}
                    try { Thread.sleep(280L); } catch (InterruptedException ignored) {}
                }
            }

            HttpURLConnection activeConn = null;
            try {
                int status = 502;
                for (int hop = 0; hop < 5; hop++) {
                    HttpURLConnection conn = openHop(current, ua, ref, 10000, 25000);
                    status = conn.getResponseCode();
                    if (status >= 300 && status < 400) {
                        String loc = conn.getHeaderField("Location");
                        conn.disconnect();
                        if (TextUtils.isEmpty(loc)) {
                            writeSimpleResponse(os, 502, "Bad Gateway", "application/json", "{\"ok\":false}".getBytes(StandardCharsets.UTF_8));
                            return;
                        }
                        URL next = validatePublicUrl(new URL(current, loc).toString());
                        if (next == null) {
                            writeSimpleResponse(os, 403, "Forbidden", "application/json", "{\"ok\":false}".getBytes(StandardCharsets.UTF_8));
                            return;
                        }
                        current = next;
                        continue;
                    }
                    activeConn = conn;
                    break;
                }

                if (activeConn == null || status < 200 || status >= 300) {
                    writeSimpleResponse(os, status >= 400 ? status : 502, "Upstream Error", "application/json", "{\"ok\":false}".getBytes(StandardCharsets.UTF_8));
                    return;
                }

                if (slotKey != null) {
                    activeMacSlots.put(slotKey, activeConn);
                }

                String ct = activeConn.getContentType() != null ? activeConn.getContentType() : "";
                String ctLower = ct.toLowerCase(Locale.ROOT);
                String pathLower = current.getPath() != null ? current.getPath().toLowerCase(Locale.ROOT) : "";
                String queryLower = current.getQuery() != null ? current.getQuery().toLowerCase(Locale.ROOT) : "";
                boolean explicitlyTs = pathLower.endsWith(".ts")
                        || queryLower.contains("extension=ts")
                        || queryLower.contains("output=ts");
                boolean looksLikePlaylist = !explicitlyTs
                        && (ctLower.contains("mpegurl")
                        || pathLower.endsWith(".m3u8")
                        || pathLower.endsWith(".m3u"));

                InputStream is = openDecodedStream(activeConn);
                if (looksLikePlaylist) {
                    ByteArrayOutputStream baos = new ByteArrayOutputStream();
                    byte[] buf = new byte[16384];
                    int n;
                    boolean exceeded = false;
                    while ((n = is.read(buf)) > 0) {
                        if (baos.size() + n > 4 * 1024 * 1024) {
                            exceeded = true;
                            break;
                        }
                        baos.write(buf, 0, n);
                    }
                    if (!exceeded) {
                        byte[] rawBytes = baos.toByteArray();
                        String text = new String(rawBytes, StandardCharsets.UTF_8);
                        if (text.trim().startsWith("#EXTM3U")) {
                            String rewritten = rewriteHlsManifest(text, current, ua, ref);
                            writeSimpleResponse(os, 200, "OK", "application/vnd.apple.mpegurl; charset=utf-8", rewritten.getBytes(StandardCharsets.UTF_8));
                        } else {
                            writeSimpleResponse(os, 200, "OK", ct.isEmpty() ? "application/octet-stream" : ct, rawBytes);
                        }
                        return;
                    }
                }

                String finalCt = ct;
                if (finalCt.isEmpty() || (explicitlyTs && ctLower.contains("octet-stream"))) {
                    if (pathLower.endsWith(".m4s") || pathLower.endsWith(".mp4")) finalCt = "video/mp4";
                    else if (pathLower.endsWith(".aac")) finalCt = "audio/aac";
                    else finalCt = "video/mp2t";
                }

                String respHeaders = "HTTP/1.1 200 OK\r\n"
                        + "Content-Type: " + finalCt + "\r\n"
                        + "Transfer-Encoding: chunked\r\n"
                        + "Access-Control-Allow-Origin: *\r\n"
                        + "Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n"
                        + "Access-Control-Allow-Headers: Content-Type, Accept, Range\r\n"
                        + "Cache-Control: no-store\r\n"
                        + "X-Content-Type-Options: nosniff\r\n"
                        + "Connection: close\r\n\r\n";
                os.write(respHeaders.getBytes(StandardCharsets.US_ASCII));
                os.flush();

                byte[] buf = new byte[65536];
                byte[] crlf = new byte[]{'\r', '\n'};
                int n;
                while ((n = is.read(buf)) > 0) {
                    String sizeHex = Integer.toHexString(n) + "\r\n";
                    os.write(sizeHex.getBytes(StandardCharsets.US_ASCII));
                    os.write(buf, 0, n);
                    os.write(crlf);
                    os.flush();
                }
                os.write("0\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
                os.flush();
            } catch (Throwable ignored) {
            } finally {
                if (activeConn != null) {
                    if (slotKey != null) {
                        activeMacSlots.remove(slotKey, activeConn);
                    }
                    try { activeConn.disconnect(); } catch (Throwable ignored) {}
                }
            }
        }
    }
}
