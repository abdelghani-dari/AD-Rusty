package com.adrusty.companion;

import android.Manifest;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

public class MainActivity extends BridgeActivity {
    private static final int REQ_STARTUP_PERMISSIONS = 4101;
    private static final int REQ_WEBVIEW_PERMISSIONS = 4102;
    private static final int REQ_JS_PERMISSIONS = 4103;
    private static final String PREFS_NAME = "ad_rusty_perm_prefs";

    private PermissionRequest pendingWebViewRequest = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            WebSettings settings = webView.getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

            webView.addJavascriptInterface(new AdRustyPermissionBridge(), "AdRustyAndroid");

            webView.setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    runOnUiThread(() -> handleWebViewPermissionRequest(request));
                }
            });
        }

        // Request core permissions cleanly upon entering the app if not yet granted
        requestMissingStartupPermissions();
    }

    private String[] getPermissionsForKey(String key) {
        switch (key) {
            case "camera":
                return new String[]{Manifest.permission.CAMERA};
            case "microphone":
                return new String[]{Manifest.permission.RECORD_AUDIO};
            case "notifications":
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    return new String[]{Manifest.permission.POST_NOTIFICATIONS};
                }
                return new String[0];
            case "media":
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    return new String[]{
                        Manifest.permission.READ_MEDIA_IMAGES,
                        Manifest.permission.READ_MEDIA_VIDEO
                    };
                }
                return new String[]{Manifest.permission.READ_EXTERNAL_STORAGE};
            default:
                return new String[0];
        }
    }

    private List<String> collectAllCorePermissions() {
        List<String> perms = new ArrayList<>();
        perms.add(Manifest.permission.CAMERA);
        perms.add(Manifest.permission.RECORD_AUDIO);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            perms.add(Manifest.permission.POST_NOTIFICATIONS);
            perms.add(Manifest.permission.READ_MEDIA_IMAGES);
            perms.add(Manifest.permission.READ_MEDIA_VIDEO);
        } else {
            perms.add(Manifest.permission.READ_EXTERNAL_STORAGE);
        }
        return perms;
    }

    private void markAsked(String[] permissions) {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        SharedPreferences.Editor editor = prefs.edit();
        for (String p : permissions) {
            editor.putBoolean("asked_" + p, true);
        }
        editor.apply();
    }

    private boolean wasPreviouslyAsked(String permission) {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        return prefs.getBoolean("asked_" + permission, false);
    }

    private void requestMissingStartupPermissions() {
        List<String> missing = new ArrayList<>();
        for (String p : collectAllCorePermissions()) {
            if (ContextCompat.checkSelfPermission(this, p) != PackageManager.PERMISSION_GRANTED) {
                missing.add(p);
            }
        }
        if (!missing.isEmpty()) {
            String[] arr = missing.toArray(new String[0]);
            markAsked(arr);
            ActivityCompat.requestPermissions(this, arr, REQ_STARTUP_PERMISSIONS);
        }
    }

    private void handleWebViewPermissionRequest(final PermissionRequest request) {
        String[] resources = request.getResources();
        List<String> neededOsPerms = new ArrayList<>();

        for (String res : resources) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) {
                if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
                        != PackageManager.PERMISSION_GRANTED) {
                    neededOsPerms.add(Manifest.permission.CAMERA);
                }
            } else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                        != PackageManager.PERMISSION_GRANTED) {
                    neededOsPerms.add(Manifest.permission.RECORD_AUDIO);
                }
            }
        }

        if (neededOsPerms.isEmpty()) {
            request.grant(resources);
            return;
        }

        if (pendingWebViewRequest != null) {
            try {
                pendingWebViewRequest.deny();
            } catch (Exception ignored) {
            }
        }
        pendingWebViewRequest = request;
        String[] arr = neededOsPerms.toArray(new String[0]);
        markAsked(arr);
        ActivityCompat.requestPermissions(this, arr, REQ_WEBVIEW_PERMISSIONS);
    }

    private void notifyWebPermissionsChanged() {
        runOnUiThread(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('ad-rusty-permissions-changed'));",
                    null
                );
            }
        });
    }

    private static String escapeJsString(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", " ").replace("\r", "");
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

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);

        if (requestCode == REQ_WEBVIEW_PERMISSIONS && pendingWebViewRequest != null) {
            PermissionRequest req = pendingWebViewRequest;
            pendingWebViewRequest = null;

            boolean allGranted = grantResults.length > 0;
            for (int result : grantResults) {
                if (result != PackageManager.PERMISSION_GRANTED) {
                    allGranted = false;
                    break;
                }
            }
            if (allGranted) {
                req.grant(req.getResources());
            } else {
                req.deny();
            }
        }

        notifyWebPermissionsChanged();
    }

    @Override
    public void onResume() {
        super.onResume();
        // Refresh permission statuses when returning from Android App Settings
        notifyWebPermissionsChanged();
    }

    private class AdRustyPermissionBridge {
        @JavascriptInterface
        public String getPermissionStatus(String key) {
            String[] perms = getPermissionsForKey(key);
            if (perms.length == 0) {
                return "granted";
            }
            boolean allGranted = true;
            boolean permanentlyDenied = false;
            for (String p : perms) {
                if (ContextCompat.checkSelfPermission(MainActivity.this, p)
                        != PackageManager.PERMISSION_GRANTED) {
                    allGranted = false;
                    if (wasPreviouslyAsked(p)
                            && !ActivityCompat.shouldShowRequestPermissionRationale(MainActivity.this, p)) {
                        permanentlyDenied = true;
                    }
                }
            }
            if (allGranted) return "granted";
            if (permanentlyDenied) return "permanently_denied";
            return "denied";
        }

        @JavascriptInterface
        public void requestPermission(String key) {
            String[] perms = getPermissionsForKey(key);
            if (perms.length == 0) {
                notifyWebPermissionsChanged();
                return;
            }
            List<String> missing = new ArrayList<>();
            for (String p : perms) {
                if (ContextCompat.checkSelfPermission(MainActivity.this, p)
                        != PackageManager.PERMISSION_GRANTED) {
                    missing.add(p);
                }
            }
            if (missing.isEmpty()) {
                notifyWebPermissionsChanged();
                return;
            }
            String[] arr = missing.toArray(new String[0]);
            markAsked(arr);
            runOnUiThread(() ->
                ActivityCompat.requestPermissions(MainActivity.this, arr, REQ_JS_PERMISSIONS)
            );
        }

        @JavascriptInterface
        public void requestAllPermissions() {
            List<String> missing = new ArrayList<>();
            for (String p : collectAllCorePermissions()) {
                if (ContextCompat.checkSelfPermission(MainActivity.this, p)
                        != PackageManager.PERMISSION_GRANTED) {
                    missing.add(p);
                }
            }
            if (missing.isEmpty()) {
                notifyWebPermissionsChanged();
                return;
            }
            String[] arr = missing.toArray(new String[0]);
            markAsked(arr);
            runOnUiThread(() ->
                ActivityCompat.requestPermissions(MainActivity.this, arr, REQ_JS_PERMISSIONS)
            );
        }

        @JavascriptInterface
        public void openAppSettings() {
            runOnUiThread(() -> {
                Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                Uri uri = Uri.fromParts("package", getPackageName(), null);
                intent.setData(uri);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            });
        }

        @JavascriptInterface
        public String getAllStatusesJson() {
            List<String> keys = Arrays.asList("camera", "microphone", "media", "notifications");
            StringBuilder sb = new StringBuilder("{");
            for (int i = 0; i < keys.size(); i++) {
                String k = keys.get(i);
                if (i > 0) sb.append(",");
                sb.append("\"").append(k).append("\":\"").append(getPermissionStatus(k)).append("\"");
            }
            sb.append("}");
            return sb.toString();
        }

        @JavascriptInterface
        public String getAppVersion() {
            try {
                String vn = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
                return vn != null && !vn.isEmpty() ? vn : "1.1.0";
            } catch (Exception e) {
                return "1.1.0";
            }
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
                    Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                    intent.setData(Uri.parse("package:" + getPackageName()));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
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

            if (!canRequestPackageInstalls()) {
                notifyWebUpdateProgress("permission_required", 0, "Allow install permission to update in place", null);
                openInstallUnknownAppsSettings();
                return;
            }

            new Thread(() -> {
                HttpURLConnection conn = null;
                try {
                    notifyWebUpdateProgress("downloading", 2, "Connecting to release server...", null);
                    String currentUrl = apkUrl;
                    for (int hop = 0; hop < 6; hop++) {
                        URL url = new URL(currentUrl);
                        conn = (HttpURLConnection) url.openConnection();
                        conn.setInstanceFollowRedirects(false);
                        conn.setConnectTimeout(15000);
                        conn.setReadTimeout(30000);
                        conn.setRequestProperty("User-Agent", "AD-Rusty-Android/1.1");
                        int code = conn.getResponseCode();
                        if (code == HttpURLConnection.HTTP_MOVED_PERM
                                || code == HttpURLConnection.HTTP_MOVED_TEMP
                                || code == HttpURLConnection.HTTP_SEE_OTHER
                                || code == 307 || code == 308) {
                            String nextLoc = conn.getHeaderField("Location");
                            conn.disconnect();
                            if (nextLoc == null || nextLoc.isEmpty()) break;
                            currentUrl = nextLoc;
                            continue;
                        }
                        break;
                    }

                    if (conn == null || conn.getResponseCode() >= 400) {
                        notifyWebUpdateProgress("error", 0, "Download failed", "Release file could not be downloaded");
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
                    File updatesDir = new File(getCacheDir(), "updates");
                    if (!updatesDir.exists()) updatesDir.mkdirs();
                    File apkFile = new File(updatesDir, "AD-Rusty-Update.apk");
                    if (apkFile.exists()) apkFile.delete();

                    try (InputStream in = conn.getInputStream();
                         FileOutputStream out = new FileOutputStream(apkFile)) {
                        byte[] buf = new byte[16384];
                        long downloaded = 0;
                        long lastNotify = 0;
                        int n;
                        while ((n = in.read(buf)) != -1) {
                            out.write(buf, 0, n);
                            downloaded += n;
                            long nowMs = System.currentTimeMillis();
                            if (nowMs - lastNotify >= 120) {
                                lastNotify = nowMs;
                                int pct = total > 0
                                    ? (int) Math.min(98, (downloaded * 98) / total)
                                    : (int) Math.min(95, downloaded / 65536);
                                notifyWebUpdateProgress("downloading", pct, "Downloading Android update...", null);
                            }
                        }
                        out.flush();
                    }

                    notifyWebUpdateProgress("installing", 100, "Opening Android installer...", null);
                    Uri apkUri = FileProvider.getUriForFile(
                        MainActivity.this,
                        getPackageName() + ".fileprovider",
                        apkFile
                    );
                    Intent installIntent = new Intent(Intent.ACTION_VIEW);
                    installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                    installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    runOnUiThread(() -> startActivity(installIntent));
                } catch (Exception e) {
                    notifyWebUpdateProgress("error", 0, "Update failed", e.getMessage());
                } finally {
                    if (conn != null) conn.disconnect();
                }
            }).start();
        }
    }
}
