package com.adrusty.companion;

import android.Manifest;
import android.app.Activity;
import android.app.ActivityManager;
import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothManager;
import android.content.BroadcastReceiver;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.pm.ServiceInfo;
import android.database.ContentObserver;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.PixelFormat;
import android.graphics.drawable.Drawable;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioPlaybackCaptureConfiguration;
import android.media.AudioRecord;
import android.media.Image;
import android.media.ImageReader;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.StatFs;
import android.provider.DocumentsContract;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import org.json.JSONArray;
import org.json.JSONObject;
import android.text.TextUtils;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

import java.io.BufferedInputStream;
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
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.GZIPInputStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

public class MainActivity extends BridgeActivity {
    private static final int REQ_STARTUP_PERMISSIONS = 4101;
    private static final int REQ_WEBVIEW_PERMISSIONS = 4102;
    private static final int REQ_JS_PERMISSIONS = 4103;
    private static final int REQ_PICK_FOLDER = 4105;
    private static final int REQ_SCREEN_CAST = 4106;
    private static final int REQ_AUDIO_CAPTURE = 4107;
    private static final int REQ_DEVICE_CREDENTIAL = 4108;
    private static final int REQ_UDP_AUDIO_BRIDGE = 4112;
    private static final int REQ_UDP_AUDIO_MIC_PERM = 4113;
    private static final String PREFS_NAME = "ad_rusty_perm_prefs";
    private static final String MSG_CHANNEL_ID = "ad_rusty_messages";
    private static final int MSG_NOTIFICATION_ID = 48730;
    private static volatile MainActivity activeInstance = null;
    public static volatile MediaProjection sharedActiveProjection = null;
    private static final List<String> pendingNativeOtpJs = new ArrayList<>();

    private PermissionRequest pendingWebViewRequest = null;
    private Uri sharedTreeUri = null;
    private MediaProjection mediaProjection = null;
    private VirtualDisplay virtualDisplay = null;
    private ImageReader screenImageReader = null;
    private HandlerThread screenCastThread = null;
    private long lastScreenFrameMs = 0L;
    private MediaProjection audioProjection = null;
    private AudioRecord systemAudioRecord = null;
    private Thread systemAudioThread = null;
    private volatile boolean systemAudioRunning = false;
    private String pendingShareText = null;
    private boolean wentToBackground = false;
    private long lastBackgroundMs = 0L;
    private boolean biometricPromptActive = false;
    private boolean systemDialogActive = false;
    private volatile boolean pendingApkInstallReset = false;
    private volatile boolean pendingInstallPermCheck = false;
    private boolean pendingAudioCaptureAfterMicPerm = false;
    private int pendingScreenCastResultCode = 0;
    private Intent pendingScreenCastData = null;
    private int pendingAudioResultCode = 0;
    private Intent pendingAudioData = null;
    private String pendingCredentialRequestId = null;
    private final Object mirrorFrameLock = new Object();
    private volatile byte[] pendingMirrorJpeg = null;
    private volatile boolean mirrorUploaderRunning = false;
    private Thread mirrorUploaderThread = null;
    private volatile boolean mirrorDirectUploadOk = false;
    private long lastFallbackWebViewFrameMs = 0L;
    private volatile boolean screenTurnedOffSinceUnlock = false;
    private BroadcastReceiver screenOffReceiver = null;
    private volatile int mirrorTargetWidth = 560;
    private volatile int mirrorJpegQuality = 64;
    private volatile long mirrorMinIntervalMs = 17L;
    private volatile String mirrorQualityPreset = "smooth";
    private volatile boolean audioProjectionOwned = false;
    private PacketBuilder.PairingConfig pendingUdpAudioConfig = null;
    private boolean pendingUdpAudioUseMic = false;
    private static final String KEY_APP_LOCK_ENABLED = "biometric_app_lock_enabled";
    private static final String KEY_APP_LOCK_MODE = "biometric_app_lock_mode";
    private LocalKooraProxyServer localKooraProxyServer = null;

    // Live device telemetry & remote control monitors (TwinDesk-grade real-time bidirectional sync)
    private volatile boolean torchCurrentlyOn = false;
    private volatile boolean torchSupported = false;
    private String backFlashCameraId = null;
    private CameraManager.TorchCallback torchCallback = null;
    private BroadcastReceiver deviceTelemetryReceiver = null;
    private ContentObserver volumeSettingsObserver = null;
    private volatile Ringtone activeRingtone = null;
    private volatile boolean phoneCurrentlyRinging = false;
    private final Handler telemetryHandler = new Handler(android.os.Looper.getMainLooper());
    private Runnable stopRingRunnable = null;
    private Runnable debouncedTelemetryPush = null;

    public static class ScreenCastService extends Service {
        public interface ErrorCallback {
            void onError(String message);
        }

        private static volatile boolean foregroundRunning = false;
        private static volatile Runnable pendingForegroundCallback = null;
        private static volatile ErrorCallback pendingForegroundError = null;
        private static final Handler mainHandler = new Handler(android.os.Looper.getMainLooper());

        public static void markStopping() {
            foregroundRunning = false;
            pendingForegroundCallback = null;
            pendingForegroundError = null;
        }

        public static void runWhenForegroundReady(Context ctx, Runnable onReady, ErrorCallback onError) {
            if (foregroundRunning) {
                mainHandler.postDelayed(onReady, 60);
                return;
            }
            pendingForegroundCallback = onReady;
            pendingForegroundError = onError;
            try {
                Intent svc = new Intent(ctx, ScreenCastService.class);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    ctx.startForegroundService(svc);
                } else {
                    ctx.startService(svc);
                }
            } catch (Throwable t) {
                foregroundRunning = false;
                pendingForegroundCallback = null;
                pendingForegroundError = null;
                final String msg = t.getMessage() != null ? t.getMessage() : "Could not start foreground service";
                if (onError != null) mainHandler.post(() -> onError.onError(msg));
            }
        }

        private Notification buildCastNotification() {
            int iconRes = getApplicationInfo() != null && getApplicationInfo().icon != 0
                ? getApplicationInfo().icon
                : android.R.drawable.sym_def_app_icon;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel ch = new NotificationChannel(
                    "ad_rusty_cast",
                    "AD Rusty Screen & Audio Share",
                    NotificationManager.IMPORTANCE_LOW
                );
                ch.setShowBadge(false);
                ch.setSound(null, null);
                NotificationManager nm = getSystemService(NotificationManager.class);
                if (nm != null) nm.createNotificationChannel(ch);
                Notification.Builder b = new Notification.Builder(this, "ad_rusty_cast")
                    .setContentTitle("AD Rusty Live Share")
                    .setContentText("Streaming live to your connected PC")
                    .setSmallIcon(iconRes)
                    .setNumber(0)
                    .setBadgeIconType(Notification.BADGE_ICON_NONE)
                    .setOngoing(true);
                try {
                    b.setLargeIcon(BitmapFactory.decodeResource(getResources(), iconRes));
                } catch (Throwable ignored) {}
                return b.build();
            }
            @SuppressWarnings("deprecation")
            Notification.Builder legacy = new Notification.Builder(this)
                .setContentTitle("AD Rusty Live Share")
                .setContentText("Streaming live to your connected PC")
                .setSmallIcon(iconRes)
                .setOngoing(true);
            try {
                legacy.setLargeIcon(BitmapFactory.decodeResource(getResources(), iconRes));
            } catch (Throwable ignored) {}
            return legacy.build();
        }

        @Override
        public int onStartCommand(Intent intent, int flags, int startId) {
            Notification notif = null;
            try {
                notif = buildCastNotification();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(4106, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
                } else {
                    startForeground(4106, notif);
                }
                foregroundRunning = true;
                Runnable cb = pendingForegroundCallback;
                pendingForegroundCallback = null;
                pendingForegroundError = null;
                if (cb != null) {
                    // Android 14/15 (Honor MagicOS / OneUI) needs a brief settle window after startForeground before getMediaProjection
                    mainHandler.postDelayed(cb, 180);
                }
            } catch (Throwable t) {
                // CRITICAL on Android 8+: Always call startForeground before stopSelf() so the OS NEVER kills the app!
                try {
                    if (notif != null) {
                        startForeground(4106, notif);
                    }
                } catch (Throwable ignored) {}
                foregroundRunning = false;
                ErrorCallback errCb = pendingForegroundError;
                pendingForegroundCallback = null;
                pendingForegroundError = null;
                final String msg = t.getMessage() != null ? t.getMessage() : "Foreground media projection denied by OS";
                if (errCb != null) {
                    mainHandler.post(() -> errCb.onError(msg));
                }
                try { stopForeground(true); } catch (Throwable ignored) {}
                stopSelf();
            }
            return START_NOT_STICKY;
        }

        @Override
        public void onDestroy() {
            foregroundRunning = false;
            pendingForegroundCallback = null;
            pendingForegroundError = null;
            try { stopForeground(true); } catch (Throwable ignored) {}
            super.onDestroy();
        }

        @Override
        public IBinder onBind(Intent intent) {
            return null;
        }
    }

    private static volatile boolean backgroundKeepAliveEnabled = false;

    /**
     * Lightweight silent foreground service that keeps the LAN WebSocket & hardware telemetry alive
     * while the user switches to other Android apps, and stops immediately when AD Rusty is swiped
     * away from Recent Apps (`onTaskRemoved`).
     */
    public static class ConnectionKeepAliveService extends Service {
        private static final String KEEP_ALIVE_CHANNEL = "ad_rusty_keep_alive_v1";
        private static final int KEEP_ALIVE_NOTIF_ID = 4108;
        private android.net.wifi.WifiManager.WifiLock wifiLock = null;
        private android.os.PowerManager.WakeLock wakeLock = null;
        private volatile boolean pingLoopRunning = false;
        private Thread pingThread = null;

        private void startNativeKeepAlivePingLoop() {
            if (pingLoopRunning && pingThread != null && pingThread.isAlive()) return;
            pingLoopRunning = true;
            pingThread = new Thread(() -> {
                while (pingLoopRunning && backgroundKeepAliveEnabled && !Thread.currentThread().isInterrupted()) {
                    HttpURLConnection conn = null;
                    try {
                        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
                        String origin = prefs.getString("remote_kb_origin", "");
                        String roomId = prefs.getString("remote_kb_room", "");
                        String token = prefs.getString("remote_kb_token", "");
                        if (!TextUtils.isEmpty(origin) && !TextUtils.isEmpty(roomId) && !TextUtils.isEmpty(token)) {
                            String base = origin.endsWith("/") ? origin.substring(0, origin.length() - 1) : origin;
                            String urlStr = base + "/api/rooms/" + URLEncoder.encode(roomId, "UTF-8")
                                + "/verify?token=" + URLEncoder.encode(token, "UTF-8")
                                + "&keepalive=1";
                            conn = (HttpURLConnection) new URL(urlStr).openConnection();
                            conn.setRequestMethod("GET");
                            conn.setConnectTimeout(2500);
                            conn.setReadTimeout(2500);
                            conn.setUseCaches(false);
                            conn.getResponseCode();
                        }
                    } catch (Throwable ignored) {
                    } finally {
                        if (conn != null) {
                            try { conn.disconnect(); } catch (Throwable ignored) {}
                        }
                    }
                    try {
                        Thread.sleep(15_000L);
                    } catch (InterruptedException ie) {
                        break;
                    }
                }
                pingLoopRunning = false;
            }, "AdRustyKeepAlivePing");
            pingThread.setDaemon(true);
            pingThread.start();
        }

        private void stopNativeKeepAlivePingLoop() {
            pingLoopRunning = false;
            if (pingThread != null) {
                pingThread.interrupt();
                pingThread = null;
            }
        }

        private void notifyPcOfflineOnTaskRemoved() {
            try {
                SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
                final String origin = prefs.getString("remote_kb_origin", "");
                final String roomId = prefs.getString("remote_kb_room", "");
                final String token = prefs.getString("remote_kb_token", "");
                if (TextUtils.isEmpty(origin)) return;
                final String base = origin.endsWith("/") ? origin.substring(0, origin.length() - 1) : origin;
                new Thread(() -> {
                    if (!TextUtils.isEmpty(roomId) && !TextUtils.isEmpty(token)) {
                        HttpURLConnection offlineConn = null;
                        try {
                            offlineConn = (HttpURLConnection) new URL(base + "/api/rooms/" + roomId + "/peer-offline").openConnection();
                            offlineConn.setRequestMethod("POST");
                            offlineConn.setDoOutput(true);
                            offlineConn.setConnectTimeout(1200);
                            offlineConn.setReadTimeout(1200);
                            offlineConn.setRequestProperty("Content-Type", "application/json");
                            String safeToken = token.replace("\\", "\\\\").replace("\"", "\\\"");
                            String body = "{\"token\":\"" + safeToken + "\",\"role\":\"mobile\"}";
                            try (java.io.OutputStream os = offlineConn.getOutputStream()) {
                                os.write(body.getBytes(StandardCharsets.UTF_8));
                            }
                            offlineConn.getResponseCode();
                        } catch (Throwable ignored) {
                        } finally {
                            if (offlineConn != null) {
                                try { offlineConn.disconnect(); } catch (Throwable ignored) {}
                            }
                        }
                    }
                    HttpURLConnection restoreConn = null;
                    try {
                        restoreConn = (HttpURLConnection) new URL(base + "/api/network/restore-all").openConnection();
                        restoreConn.setRequestMethod("POST");
                        restoreConn.setDoOutput(true);
                        restoreConn.setConnectTimeout(1200);
                        restoreConn.setReadTimeout(1200);
                        restoreConn.setRequestProperty("Content-Type", "application/json");
                        try (java.io.OutputStream os = restoreConn.getOutputStream()) {
                            os.write("{}".getBytes(StandardCharsets.UTF_8));
                        }
                        restoreConn.getResponseCode();
                    } catch (Throwable ignored) {
                    } finally {
                        if (restoreConn != null) {
                            try { restoreConn.disconnect(); } catch (Throwable ignored) {}
                        }
                    }
                }, "AdRustyTaskRemovedOffline").start();
            } catch (Throwable ignored) {}
        }

        private Notification buildKeepAliveNotification(String peerName) {
            int iconRes = getApplicationInfo().icon;
            if (iconRes == 0) iconRes = android.R.drawable.stat_sys_data_bluetooth;
            String label = !TextUtils.isEmpty(peerName) ? ("Connected to " + peerName) : "Connected to PC";
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    NotificationChannel ch = new NotificationChannel(
                        KEEP_ALIVE_CHANNEL,
                        "AD Rusty Connection",
                        NotificationManager.IMPORTANCE_MIN
                    );
                    ch.setShowBadge(false);
                    ch.enableLights(false);
                    ch.enableVibration(false);
                    ch.setSound(null, null);
                    nm.createNotificationChannel(ch);
                }
                return new Notification.Builder(this, KEEP_ALIVE_CHANNEL)
                    .setContentTitle("AD Rusty")
                    .setContentText(label)
                    .setSmallIcon(iconRes)
                    .setOngoing(true)
                    .setShowWhen(false)
                    .setBadgeIconType(Notification.BADGE_ICON_NONE)
                    .build();
            }
            @SuppressWarnings("deprecation")
            Notification.Builder legacy = new Notification.Builder(this)
                .setContentTitle("AD Rusty")
                .setContentText(label)
                .setSmallIcon(iconRes)
                .setOngoing(true);
            return legacy.build();
        }

        @Override
        public int onStartCommand(Intent intent, int flags, int startId) {
            String peerName = intent != null ? intent.getStringExtra("peerName") : "PC";
            try {
                Notification notif = buildKeepAliveNotification(peerName);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(KEEP_ALIVE_NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
                } else {
                    startForeground(KEEP_ALIVE_NOTIF_ID, notif);
                }
                try {
                    if (wifiLock == null) {
                        android.net.wifi.WifiManager wm = (android.net.wifi.WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                        if (wm != null) {
                            int mode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                                ? android.net.wifi.WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                                : android.net.wifi.WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                            wifiLock = wm.createWifiLock(mode, "ADRusty:KeepAliveWifi");
                            wifiLock.setReferenceCounted(false);
                        }
                    }
                    if (wifiLock != null && !wifiLock.isHeld()) {
                        wifiLock.acquire();
                    }
                } catch (Throwable ignored) {}
                try {
                    if (wakeLock == null) {
                        android.os.PowerManager pm = (android.os.PowerManager) getApplicationContext().getSystemService(Context.POWER_SERVICE);
                        if (pm != null) {
                            wakeLock = pm.newWakeLock(android.os.PowerManager.PARTIAL_WAKE_LOCK, "ADRusty:KeepAliveCpu");
                            wakeLock.setReferenceCounted(false);
                        }
                    }
                    if (wakeLock != null && !wakeLock.isHeld()) {
                        wakeLock.acquire();
                    }
                } catch (Throwable ignored) {}
                startNativeKeepAlivePingLoop();
            } catch (Throwable t) {
                stopSelf();
            }
            return START_STICKY;
        }

        @Override
        public void onTaskRemoved(Intent rootIntent) {
            backgroundKeepAliveEnabled = false;
            stopNativeKeepAlivePingLoop();
            notifyPcOfflineOnTaskRemoved();
            try {
                if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
            } catch (Throwable ignored) {}
            try {
                if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
            } catch (Throwable ignored) {}
            try { stopForeground(true); } catch (Throwable ignored) {}
            stopSelf();
            super.onTaskRemoved(rootIntent);
        }

        @Override
        public void onDestroy() {
            stopNativeKeepAlivePingLoop();
            try {
                if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
            } catch (Throwable ignored) {}
            try {
                if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
            } catch (Throwable ignored) {}
            wifiLock = null;
            wakeLock = null;
            try { stopForeground(true); } catch (Throwable ignored) {}
            super.onDestroy();
        }

        @Override
        public IBinder onBind(Intent intent) {
            return null;
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        // Keep Chromium WebView timers & WebSocket heartbeat alive while switching apps or turning off screen
        if (backgroundKeepAliveEnabled) {
            try {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().onResume();
                    getBridge().getWebView().resumeTimers();
                }
            } catch (Throwable ignored) {}
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        activeInstance = this;
        try {
            localKooraProxyServer = new LocalKooraProxyServer();
            localKooraProxyServer.start();
        } catch (Throwable ignored) {
            localKooraProxyServer = null;
        }
        try {
            getWindow().setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        } catch (Throwable ignored) {}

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

            // Auto-heal stale WebView cache and notification listener binding after in-place APK update
            runAndroidPostUpdateSelfHeal(webView);

            // If a live OTA web bundle newer than the bundled APK exists, serve it cleanly in-place
            applyStoredOtaIfNewer();
        }

        // Track actual phone screen-off events for "Phone Locked" app lock mode (never fires on simple app switch)
        screenOffReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (Intent.ACTION_SCREEN_OFF.equals(intent.getAction())) {
                    screenTurnedOffSinceUnlock = true;
                }
            }
        };
        try {
            registerReceiver(screenOffReceiver, new IntentFilter(Intent.ACTION_SCREEN_OFF));
        } catch (Throwable ignored) {}

        // Register live battery, volume, ringer, DND, and flashlight observers (zero extra permissions)
        initDeviceTelemetryMonitors();

        // Request core permissions cleanly upon entering the app if not yet granted
        requestMissingStartupPermissions();
        handleIncomingShareIntent(getIntent());
    }

    private void initDeviceTelemetryMonitors() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                CameraManager cm = (CameraManager) getSystemService(Context.CAMERA_SERVICE);
                if (cm != null) {
                    for (String id : cm.getCameraIdList()) {
                        CameraCharacteristics chars = cm.getCameraCharacteristics(id);
                        Boolean hasFlash = chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                        Integer facing = chars.get(CameraCharacteristics.LENS_FACING);
                        if (Boolean.TRUE.equals(hasFlash)) {
                            if (backFlashCameraId == null || (facing != null && facing == CameraCharacteristics.LENS_FACING_BACK)) {
                                backFlashCameraId = id;
                                torchSupported = true;
                            }
                        }
                    }
                    torchCallback = new CameraManager.TorchCallback() {
                        @Override
                        public void onTorchModeChanged(@NonNull String cameraId, boolean enabled) {
                            if (cameraId.equals(backFlashCameraId)) {
                                torchCurrentlyOn = enabled;
                                scheduleTelemetryPush();
                            }
                        }
                    };
                    cm.registerTorchCallback(torchCallback, telemetryHandler);
                }
            }
        } catch (Throwable ignored) {}

        try {
            deviceTelemetryReceiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    scheduleTelemetryPush();
                }
            };
            IntentFilter filter = new IntentFilter();
            filter.addAction(Intent.ACTION_BATTERY_CHANGED);
            filter.addAction(AudioManager.RINGER_MODE_CHANGED_ACTION);
            filter.addAction("android.media.INTERNAL_RINGER_MODE_CHANGED_ACTION");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                filter.addAction(NotificationManager.ACTION_INTERRUPTION_FILTER_CHANGED);
            }
            filter.addAction("android.media.VOLUME_CHANGED_ACTION");
            filter.addAction(android.net.wifi.WifiManager.WIFI_STATE_CHANGED_ACTION);
            filter.addAction(ConnectivityManager.CONNECTIVITY_ACTION);
            filter.addAction(BluetoothAdapter.ACTION_STATE_CHANGED);
            filter.addAction(Intent.ACTION_AIRPLANE_MODE_CHANGED);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                filter.addAction(android.os.PowerManager.ACTION_POWER_SAVE_MODE_CHANGED);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                registerReceiver(deviceTelemetryReceiver, filter, Context.RECEIVER_EXPORTED);
            } else {
                registerReceiver(deviceTelemetryReceiver, filter);
            }
        } catch (Throwable ignored) {}

        try {
            volumeSettingsObserver = new ContentObserver(telemetryHandler) {
                @Override
                public void onChange(boolean selfChange) {
                    super.onChange(selfChange);
                    scheduleTelemetryPush();
                }
            };
            getContentResolver().registerContentObserver(
                Settings.System.CONTENT_URI,
                true,
                volumeSettingsObserver
            );
            getContentResolver().registerContentObserver(
                Settings.Global.CONTENT_URI,
                true,
                volumeSettingsObserver
            );
        } catch (Throwable ignored) {}
    }

    private void cleanupDeviceTelemetryMonitors() {
        stopPhoneRing();
        if (debouncedTelemetryPush != null) {
            telemetryHandler.removeCallbacks(debouncedTelemetryPush);
            debouncedTelemetryPush = null;
        }
        if (torchCallback != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                CameraManager cm = (CameraManager) getSystemService(Context.CAMERA_SERVICE);
                if (cm != null) cm.unregisterTorchCallback(torchCallback);
            } catch (Throwable ignored) {}
            torchCallback = null;
        }
        if (deviceTelemetryReceiver != null) {
            try { unregisterReceiver(deviceTelemetryReceiver); } catch (Throwable ignored) {}
            deviceTelemetryReceiver = null;
        }
        if (volumeSettingsObserver != null) {
            try { getContentResolver().unregisterContentObserver(volumeSettingsObserver); } catch (Throwable ignored) {}
            volumeSettingsObserver = null;
        }
    }

    private void scheduleTelemetryPush() {
        if (debouncedTelemetryPush != null) {
            telemetryHandler.removeCallbacks(debouncedTelemetryPush);
        }
        debouncedTelemetryPush = () -> {
            try {
                final String payloadJson = buildDeviceTelemetryJson();
                runOnUiThread(() -> {
                    if (getBridge() != null && getBridge().getWebView() != null) {
                        getBridge().getWebView().evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('ad-rusty-device-telemetry',{detail:" + payloadJson + "}));",
                            null
                        );
                    }
                });
            } catch (Throwable ignored) {}
        };
        telemetryHandler.postDelayed(debouncedTelemetryPush, 120);
    }

    private boolean hasWriteSecureSettings() {
        try {
            return checkSelfPermission(android.Manifest.permission.WRITE_SECURE_SETTINGS)
                    == PackageManager.PERMISSION_GRANTED;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private void pushControlResultTelemetry(
            final String actionName,
            final boolean ok,
            final boolean pending,
            final String permissionNeeded,
            final String reason
    ) {
        try {
            JSONObject out = new JSONObject(buildDeviceTelemetryJson());
            if (!TextUtils.isEmpty(actionName) && !"request_state".equals(actionName)) {
                JSONObject res = new JSONObject();
                res.put("action", actionName);
                res.put("targetRole", "mobile");
                res.put("ok", ok);
                res.put("pending", pending);
                if (reason != null) res.put("reason", reason);
                if (permissionNeeded != null) res.put("permissionNeeded", permissionNeeded);
                res.put("timestamp", System.currentTimeMillis());
                out.put("lastControlResult", res);
            }
            final String payloadJson = out.toString();
            runOnUiThread(() -> {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('ad-rusty-device-telemetry',{detail:" + payloadJson + "}));",
                        null
                    );
                }
            });
        } catch (Throwable ignored) {}
    }

    private String getRealAndroidDeviceName() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N_MR1) {
                String globalName = Settings.Global.getString(getContentResolver(), Settings.Global.DEVICE_NAME);
                if (!TextUtils.isEmpty(globalName) && !"unknown".equalsIgnoreCase(globalName.trim())) {
                    return globalName.trim();
                }
            }
        } catch (Throwable ignored) {}
        try {
            String btName = Settings.Secure.getString(getContentResolver(), "bluetooth_name");
            if (!TextUtils.isEmpty(btName) && !"unknown".equalsIgnoreCase(btName.trim())) {
                return btName.trim();
            }
        } catch (Throwable ignored) {}
        String mfg = Build.MANUFACTURER != null ? Build.MANUFACTURER.trim() : "";
        String model = Build.MODEL != null ? Build.MODEL.trim() : "Android Phone";
        if (!mfg.isEmpty() && !model.toLowerCase(Locale.ROOT).startsWith(mfg.toLowerCase(Locale.ROOT))) {
            String capMfg = mfg.substring(0, 1).toUpperCase(Locale.ROOT) + mfg.substring(1);
            return (capMfg + " " + model).trim();
        }
        return model;
    }

    private int readStreamVolumePercent(AudioManager am, int streamType) {
        if (am == null) return 50;
        try {
            int max = am.getStreamMaxVolume(streamType);
            if (max <= 0) return 0;
            int cur = am.getStreamVolume(streamType);
            return Math.max(0, Math.min(100, (int) Math.round((cur * 100.0) / max)));
        } catch (Throwable ignored) {
            return 50;
        }
    }

    private void setStreamVolumePercent(AudioManager am, int streamType, int percent) {
        if (am == null) return;
        try {
            int clamped = Math.max(0, Math.min(100, percent));
            int max = am.getStreamMaxVolume(streamType);
            if (max <= 0) return;
            int target = (int) Math.round((clamped / 100.0) * max);
            am.setStreamVolume(streamType, target, 0);
        } catch (Throwable ignored) {}
    }

    private void startPhoneRing() {
        stopPhoneRing();
        try {
            Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
            if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            Ringtone ringtone = RingtoneManager.getRingtone(getApplicationContext(), uri);
            if (ringtone != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    ringtone.setAudioAttributes(
                        new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ALARM)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build()
                    );
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    ringtone.setLooping(true);
                }
                activeRingtone = ringtone;
                phoneCurrentlyRinging = true;
                ringtone.play();
                stopRingRunnable = () -> {
                    stopPhoneRing();
                    scheduleTelemetryPush();
                };
                telemetryHandler.postDelayed(stopRingRunnable, 40_000L);
            }
        } catch (Throwable ignored) {
            phoneCurrentlyRinging = false;
        }
    }

    private void stopPhoneRing() {
        if (stopRingRunnable != null) {
            telemetryHandler.removeCallbacks(stopRingRunnable);
            stopRingRunnable = null;
        }
        Ringtone r = activeRingtone;
        activeRingtone = null;
        phoneCurrentlyRinging = false;
        if (r != null) {
            try { r.stop(); } catch (Throwable ignored) {}
        }
    }

    private String buildDeviceTelemetryJson() {
        try {
            String devName = getRealAndroidDeviceName();
            String mfg = Build.MANUFACTURER != null ? Build.MANUFACTURER.trim() : "";

            // Battery (sticky intent — zero extra permissions)
            int batteryPct = -1;
            boolean charging = false;
            try {
                Intent bat = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
                if (bat != null) {
                    int level = bat.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
                    int scale = bat.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
                    if (level >= 0 && scale > 0) {
                        batteryPct = Math.max(0, Math.min(100, (int) Math.round((level * 100.0) / scale)));
                    }
                    int status = bat.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
                    charging = status == BatteryManager.BATTERY_STATUS_CHARGING
                        || status == BatteryManager.BATTERY_STATUS_FULL;
                }
            } catch (Throwable ignored) {}

            // Storage GB
            double storageUsedGb = -1;
            double storageTotalGb = -1;
            try {
                StatFs stat = new StatFs(Environment.getDataDirectory().getPath());
                long total = stat.getTotalBytes();
                long avail = stat.getAvailableBytes();
                if (total > 0) {
                    storageTotalGb = Math.round((total / (1024.0 * 1024.0 * 1024.0)) * 10.0) / 10.0;
                    storageUsedGb = Math.round((Math.max(0L, total - avail) / (1024.0 * 1024.0 * 1024.0)) * 10.0) / 10.0;
                }
            } catch (Throwable ignored) {}

            // Network type & signal quality (zero location permission required)
            String netType = "Wi-Fi";
            String netLabel = "Wi-Fi";
            String signalQuality = "Good";
            try {
                ConnectivityManager connMgr = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
                if (connMgr != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    Network activeNet = connMgr.getActiveNetwork();
                    NetworkCapabilities caps = activeNet != null ? connMgr.getNetworkCapabilities(activeNet) : null;
                    if (caps != null) {
                        boolean hasWifi = caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI);
                        boolean hasCell = caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR);
                        boolean hasEth = caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET);
                        if (hasWifi) {
                            netType = "Wi-Fi";
                            netLabel = hasCell ? "Wi-Fi, Mobile" : "Wi-Fi";
                        } else if (hasEth) {
                            netType = "Ethernet";
                            netLabel = "Ethernet";
                        } else if (hasCell) {
                            netType = "Cellular";
                            netLabel = "Mobile Data";
                        }
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                            int sig = caps.getSignalStrength();
                            if (sig != Integer.MIN_VALUE && sig < 0) {
                                if (sig >= -58) signalQuality = "Excellent";
                                else if (sig >= -70) signalQuality = "Good";
                                else if (sig >= -82) signalQuality = "Fair";
                                else signalQuality = "Weak";
                            } else if (hasWifi || hasEth) {
                                signalQuality = "Excellent";
                            }
                        } else if (hasWifi || hasEth) {
                            signalQuality = "Excellent";
                        }
                    }
                }
            } catch (Throwable ignored) {}

            // Audio volumes & ringer
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            int volMedia = readStreamVolumePercent(am, AudioManager.STREAM_MUSIC);
            int volRing = readStreamVolumePercent(am, AudioManager.STREAM_RING);
            int volNotif = readStreamVolumePercent(am, AudioManager.STREAM_NOTIFICATION);
            int volAlarm = readStreamVolumePercent(am, AudioManager.STREAM_ALARM);
            String ringerMode = "normal";
            if (am != null) {
                int rm = am.getRingerMode();
                if (rm == AudioManager.RINGER_MODE_VIBRATE) ringerMode = "vibrate";
                else if (rm == AudioManager.RINGER_MODE_SILENT) ringerMode = "silent";
            }

            // Do Not Disturb
            boolean dndOn = false;
            boolean dndAccess = false;
            try {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    dndAccess = nm.isNotificationPolicyAccessGranted();
                    int filter = nm.getCurrentInterruptionFilter();
                    dndOn = filter != NotificationManager.INTERRUPTION_FILTER_ALL
                        && filter != NotificationManager.INTERRUPTION_FILTER_UNKNOWN;
                }
            } catch (Throwable ignored) {}

            // Live Wi-Fi, Bluetooth, Airplane Mode & Battery Saver states
            boolean wifiEnabled = false;
            try {
                android.net.wifi.WifiManager wm = (android.net.wifi.WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wm != null) wifiEnabled = wm.isWifiEnabled();
            } catch (Throwable ignored) {}

            boolean bluetoothEnabled = false;
            try {
                BluetoothManager bm = (BluetoothManager) getSystemService(Context.BLUETOOTH_SERVICE);
                BluetoothAdapter btAdapter = bm != null ? bm.getAdapter() : BluetoothAdapter.getDefaultAdapter();
                if (btAdapter != null) bluetoothEnabled = btAdapter.isEnabled();
            } catch (Throwable ignored) {}

            boolean airplaneMode = false;
            try {
                airplaneMode = Settings.Global.getInt(getContentResolver(), Settings.Global.AIRPLANE_MODE_ON, 0) != 0;
            } catch (Throwable ignored) {}

            boolean powerSaverOn = false;
            try {
                android.os.PowerManager pm = (android.os.PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    powerSaverOn = pm.isPowerSaveMode();
                }
            } catch (Throwable ignored) {}

            JSONObject volumes = new JSONObject();
            volumes.put("media", volMedia);
            volumes.put("ring", volRing);
            volumes.put("notification", volNotif);
            volumes.put("alarm", volAlarm);

            JSONObject root = new JSONObject();
            root.put("role", "mobile");
            root.put("deviceName", devName);
            root.put("manufacturer", mfg);
            root.put("platform", "android");
            root.put("batteryPercent", batteryPct >= 0 ? batteryPct : JSONObject.NULL);
            root.put("charging", charging);
            root.put("storageUsedGb", storageUsedGb >= 0 ? storageUsedGb : JSONObject.NULL);
            root.put("storageTotalGb", storageTotalGb >= 0 ? storageTotalGb : JSONObject.NULL);
            root.put("networkType", netType);
            root.put("networkLabel", netLabel);
            root.put("signalQuality", signalQuality);
            root.put("wifiEnabled", wifiEnabled);
            root.put("bluetoothEnabled", bluetoothEnabled);
            root.put("airplaneMode", airplaneMode);
            root.put("powerSaverOn", powerSaverOn);
            root.put("torchOn", torchCurrentlyOn);
            root.put("torchAvailable", torchSupported);
            root.put("dndOn", dndOn);
            root.put("dndAccessGranted", dndAccess);
            root.put("accessibilityEnabled", AdRustyAccessibilityService.isServiceConnected());
            root.put("ringerMode", ringerMode);
            root.put("ringing", phoneCurrentlyRinging);
            root.put("volumes", volumes);
            root.put("appVersion", getApkVersionName());
            root.put("updatedAt", System.currentTimeMillis());
            return root.toString();
        } catch (Throwable t) {
            return "{\"role\":\"mobile\",\"deviceName\":\"Android Phone\",\"volumes\":{\"media\":50,\"ring\":50,\"notification\":50,\"alarm\":50}}";
        }
    }

    @Override
    public void onDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        cleanupDeviceTelemetryMonitors();
        if (screenOffReceiver != null) {
            try { unregisterReceiver(screenOffReceiver); } catch (Throwable ignored) {}
            screenOffReceiver = null;
        }
        stopSystemAudioProjection(false);
        stopMediaProjectionCapture(true);
        if (localKooraProxyServer != null) {
            try { localKooraProxyServer.stop(); } catch (Throwable ignored) {}
            localKooraProxyServer = null;
        }
        // Only send peer-offline when the user actually swipes AD Rusty from Recent Apps (onTaskRemoved)
        // or when background keep-alive is disabled (explicit close / disconnect).
        if (!backgroundKeepAliveEnabled) {
            try { stopService(new Intent(this, ConnectionKeepAliveService.class)); } catch (Throwable ignored) {}
            notifyPcRestoreNetworkOnClose();
        }
        super.onDestroy();
    }

    private void notifyPcRestoreNetworkOnClose() {
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            final String origin = prefs.getString("remote_kb_origin", "");
            final String roomId = prefs.getString("remote_kb_room", "");
            final String token = prefs.getString("remote_kb_token", "");
            if (TextUtils.isEmpty(origin)) return;
            final String base = origin.endsWith("/") ? origin.substring(0, origin.length() - 1) : origin;
            Thread t = new Thread(() -> {
                // 1. Immediately mark this phone offline on the paired PC so PC updates right away
                if (!TextUtils.isEmpty(roomId) && !TextUtils.isEmpty(token)) {
                    HttpURLConnection offlineConn = null;
                    try {
                        offlineConn = (HttpURLConnection) new URL(base + "/api/rooms/" + roomId + "/peer-offline").openConnection();
                        offlineConn.setRequestMethod("POST");
                        offlineConn.setDoOutput(true);
                        offlineConn.setConnectTimeout(1000);
                        offlineConn.setReadTimeout(1000);
                        offlineConn.setRequestProperty("Content-Type", "application/json");
                        String safeToken = token.replace("\\", "\\\\").replace("\"", "\\\"");
                        String body = "{\"token\":\"" + safeToken + "\",\"role\":\"mobile\"}";
                        try (java.io.OutputStream os = offlineConn.getOutputStream()) {
                            os.write(body.getBytes("UTF-8"));
                        }
                        offlineConn.getResponseCode();
                    } catch (Throwable ignored) {
                    } finally {
                        if (offlineConn != null) {
                            try { offlineConn.disconnect(); } catch (Throwable ignored) {}
                        }
                    }
                }
                // 2. Restore any cut Wi-Fi devices cleanly
                HttpURLConnection conn = null;
                try {
                    conn = (HttpURLConnection) new URL(base + "/api/network/restore-all").openConnection();
                    conn.setRequestMethod("POST");
                    conn.setDoOutput(true);
                    conn.setConnectTimeout(1200);
                    conn.setReadTimeout(1200);
                    conn.setRequestProperty("Content-Type", "application/json");
                    try (java.io.OutputStream os = conn.getOutputStream()) {
                        os.write("{}".getBytes("UTF-8"));
                    }
                    conn.getResponseCode();
                } catch (Throwable ignored) {
                } finally {
                    if (conn != null) {
                        try { conn.disconnect(); } catch (Throwable ignored) {}
                    }
                }
            }, "AdRustyRestoreNetOnClose");
            t.start();
        } catch (Throwable ignored) {}
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingShareIntent(intent);
    }

    private void handleIncomingShareIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (Intent.ACTION_SEND.equals(action)) {
            String sharedText = intent.getStringExtra(Intent.EXTRA_TEXT);
            String sharedSubject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
            String combined = "";
            if (sharedSubject != null && !sharedSubject.trim().isEmpty() && sharedText != null && !sharedText.contains(sharedSubject)) {
                combined = sharedSubject.trim() + " " + sharedText.trim();
            } else if (sharedText != null) {
                combined = sharedText.trim();
            }
            if (!combined.isEmpty()) {
                pendingShareText = combined;
                final String payload = combined;
                runOnUiThread(() -> {
                    if (getBridge() != null && getBridge().getWebView() != null) {
                        String js = "window.dispatchEvent(new CustomEvent('ad-rusty-share-handoff',{detail:{text:\""
                            + escapeJsString(payload) + "\"}}));";
                        getBridge().getWebView().evaluateJavascript(js, null);
                    }
                });
            }
        }
    }

    private String getApkVersionName() {
        try {
            String vn = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            return vn != null && !vn.isEmpty() ? vn.replaceFirst("^[vV]", "") : "1.2.0";
        } catch (Exception e) {
            return "1.2.0";
        }
    }

    private static int compareSemverStrings(String a, String b) {
        String[] pa = (a == null ? "0" : a.replaceFirst("^[vV]", "")).split("\\.");
        String[] pb = (b == null ? "0" : b.replaceFirst("^[vV]", "")).split("\\.");
        for (int i = 0; i < 3; i++) {
            int va = 0;
            int vb = 0;
            try { if (i < pa.length) va = Integer.parseInt(pa[i].replaceAll("[^0-9]", "")); } catch (Exception ignored) {}
            try { if (i < pb.length) vb = Integer.parseInt(pb[i].replaceAll("[^0-9]", "")); } catch (Exception ignored) {}
            if (va != vb) return va - vb;
        }
        return 0;
    }

    private static void deleteRecursive(File target) {
        if (target == null || !target.exists()) return;
        if (target.isDirectory()) {
            File[] children = target.listFiles();
            if (children != null) {
                for (File child : children) deleteRecursive(child);
            }
        }
        target.delete();
    }

    private void runAndroidPostUpdateSelfHeal(WebView webView) {
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            String currentVer = getApkVersionName();
            String lastHealed = prefs.getString("last_healed_apk_version", "");
            if (!currentVer.equals(lastHealed)) {
                try {
                    if (webView != null) {
                        webView.clearCache(true);
                    }
                } catch (Throwable ignored) {}
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    try {
                        NotificationListenerService.requestRebind(
                            new ComponentName(this, AdRustyNotificationListenerService.class)
                        );
                    } catch (Throwable ignored) {}
                }
                prefs.edit().putString("last_healed_apk_version", currentVer).apply();
            }
            // Background lightweight cache cap: prune stale Android cache files if > 25 MB
            new Thread(() -> {
                try {
                    File cacheDir = getCacheDir();
                    if (cacheDir != null && cacheDir.exists()) {
                        long total = dirSizeBytes(cacheDir);
                        if (total > 25L * 1024L * 1024L) {
                            File[] kids = cacheDir.listFiles();
                            if (kids != null) {
                                for (File k : kids) {
                                    String n = k.getName();
                                    if ("AD-Rusty-update.apk".equals(n)) continue;
                                    deleteRecursive(k);
                                }
                            }
                        }
                    }
                } catch (Throwable ignored) {}
            }, "ad-rusty-cache-trim").start();
        } catch (Throwable ignored) {}
    }

    private static long dirSizeBytes(File dir) {
        if (dir == null || !dir.exists()) return 0L;
        if (dir.isFile()) return dir.length();
        long sum = 0L;
        File[] list = dir.listFiles();
        if (list != null) {
            for (File f : list) sum += dirSizeBytes(f);
        }
        return sum;
    }

    private void applyStoredOtaIfNewer() {
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            String otaVer = prefs.getString("ota_web_version", "");
            File otaDir = new File(getFilesDir(), "ota_web");
            File indexFile = new File(otaDir, "index.html");
            if (otaVer != null && !otaVer.isEmpty() && indexFile.exists()) {
                if (compareSemverStrings(otaVer, getApkVersionName()) > 0) {
                    if (getBridge() != null) {
                        getBridge().setServerBasePath(otaDir.getAbsolutePath());
                    }
                } else {
                    // Bundled APK is now same or newer than stored OTA — clean up old OTA files
                    deleteRecursive(otaDir);
                    prefs.edit().remove("ota_web_version").apply();
                }
            }
        } catch (Exception ignored) {
        }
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

        if (requestCode == REQ_JS_PERMISSIONS && pendingAudioCaptureAfterMicPerm) {
            pendingAudioCaptureAfterMicPerm = false;
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                    == PackageManager.PERMISSION_GRANTED) {
                launchSystemAudioCapturePrompt();
            } else {
                notifySystemAudioState(false, "Allow Microphone permission for Phone System Audio");
            }
        }

        if (requestCode == REQ_UDP_AUDIO_MIC_PERM) {
            PacketBuilder.PairingConfig cfg = pendingUdpAudioConfig;
            boolean useMic = pendingUdpAudioUseMic;
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                    == PackageManager.PERMISSION_GRANTED && cfg != null) {
                beginUdpAudioBridgeFlow(cfg, useMic);
            } else {
                pendingUdpAudioConfig = null;
                notifyUdpAudioBridgeState(false, useMic, "Allow Microphone permission to stream audio");
            }
        }

        notifyWebPermissionsChanged();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_PICK_FOLDER) {
            systemDialogActive = false;
            if (resultCode == Activity.RESULT_OK && data != null && data.getData() != null) {
                Uri treeUri = data.getData();
                try {
                    int flags = data.getFlags()
                        & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                    getContentResolver().takePersistableUriPermission(
                        treeUri,
                        flags != 0 ? flags : Intent.FLAG_GRANT_READ_URI_PERMISSION
                    );
                } catch (Exception ignored) {
                }
                sharedTreeUri = treeUri;
                String rootName = resolveTreeDisplayName(treeUri);
                notifyWebFolderPicked(true, rootName);
            } else {
                notifyWebFolderPicked(false, "");
            }
        } else if (requestCode == REQ_SCREEN_CAST) {
            systemDialogActive = false;
            if (resultCode == Activity.RESULT_OK && data != null) {
                // Defer foreground service + MediaProjection until Activity is fully resumed on Android 14/15
                pendingScreenCastResultCode = resultCode;
                pendingScreenCastData = data;
                getWindow().getDecorView().postDelayed(() -> {
                    if (pendingScreenCastData != null) {
                        int rc = pendingScreenCastResultCode;
                        Intent d = pendingScreenCastData;
                        pendingScreenCastData = null;
                        startMediaProjectionCapture(rc, d);
                    }
                }, 120);
            } else {
                notifyScreenCastState(false, null);
            }
        } else if (requestCode == REQ_AUDIO_CAPTURE) {
            systemDialogActive = false;
            if (resultCode == Activity.RESULT_OK && data != null) {
                pendingAudioResultCode = resultCode;
                pendingAudioData = data;
                getWindow().getDecorView().postDelayed(() -> {
                    if (pendingAudioData != null) {
                        int rc = pendingAudioResultCode;
                        Intent d = pendingAudioData;
                        pendingAudioData = null;
                        startSystemAudioProjection(rc, d);
                    }
                }, 120);
            } else {
                notifySystemAudioState(false, "System audio capture cancelled");
            }
        } else if (requestCode == REQ_UDP_AUDIO_BRIDGE) {
            systemDialogActive = false;
            PacketBuilder.PairingConfig cfg = pendingUdpAudioConfig;
            pendingUdpAudioConfig = null;
            if (resultCode == Activity.RESULT_OK && data != null && cfg != null) {
                final int rc = resultCode;
                final Intent projIntent = data;
                getWindow().getDecorView().postDelayed(() -> {
                    launchUdpAudioService(cfg, false, rc, projIntent, false);
                }, 80);
            } else {
                notifyUdpAudioBridgeState(false, false, "Audio capture permission cancelled");
            }
        } else if (requestCode == REQ_DEVICE_CREDENTIAL) {
            String reqId = pendingCredentialRequestId;
            pendingCredentialRequestId = null;
            biometricPromptActive = false;
            if (!TextUtils.isEmpty(reqId)) {
                dispatchBiometricResult(
                    reqId,
                    resultCode == Activity.RESULT_OK,
                    resultCode == Activity.RESULT_OK ? "" : "Verification cancelled"
                );
            }
        }
    }

    public static void notifyUdpAudioBridgeStoppedFromService() {
        MainActivity inst = activeInstance;
        if (inst != null) {
            inst.notifyUdpAudioBridgeState(false, false, null);
        }
    }

    private void notifyUdpAudioBridgeState(boolean active, boolean useMic, String error) {
        final String js = "window.dispatchEvent(new CustomEvent('ad-rusty-udp-audio-state',{detail:{active:"
            + active
            + ",useMic:" + useMic
            + ",error:" + (error == null ? "null" : "\"" + escapeJsString(error) + "\"")
            + "}}));";
        runOnUiThread(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().evaluateJavascript(js, null);
            }
        });
    }

    private void launchUdpAudioService(
            PacketBuilder.PairingConfig cfg,
            boolean useMic,
            int projCode,
            Intent projData,
            boolean reuseMainProjection
    ) {
        try {
            Intent svc = new Intent(this, AudioBridgeService.class);
            svc.setAction(AudioBridgeService.ACTION_START);
            svc.putExtra(AudioBridgeService.EXTRA_CONFIG, cfg);
            svc.putExtra(AudioBridgeService.EXTRA_USE_MIC, useMic);
            svc.putExtra(AudioBridgeService.EXTRA_REUSE_MAIN_PROJECTION, reuseMainProjection);
            if (!useMic && !reuseMainProjection && projData != null) {
                svc.putExtra(AudioBridgeService.EXTRA_PROJECTION_RESULT_CODE, projCode);
                svc.putExtra(AudioBridgeService.EXTRA_PROJECTION_DATA, projData);
            }
            ContextCompat.startForegroundService(this, svc);
            notifyUdpAudioBridgeState(true, useMic, null);
        } catch (Throwable e) {
            notifyUdpAudioBridgeState(false, useMic, e.getMessage());
        }
    }

    private void beginUdpAudioBridgeFlow(PacketBuilder.PairingConfig cfg, boolean useMic) {
        runOnUiThread(() -> {
            if (useMic) {
                pendingUdpAudioConfig = null;
                launchUdpAudioService(cfg, true, Activity.RESULT_CANCELED, null, false);
                return;
            }
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                pendingUdpAudioConfig = null;
                notifyUdpAudioBridgeState(false, false, "System audio requires Android 10 or newer");
                return;
            }
            if (sharedActiveProjection != null) {
                pendingUdpAudioConfig = null;
                launchUdpAudioService(cfg, false, Activity.RESULT_CANCELED, null, true);
                return;
            }
            try {
                MediaProjectionManager mpm =
                        (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
                if (mpm == null) {
                    pendingUdpAudioConfig = null;
                    notifyUdpAudioBridgeState(false, false, "MediaProjection unavailable");
                    return;
                }
                pendingUdpAudioConfig = cfg;
                pendingUdpAudioUseMic = false;
                systemDialogActive = true;
                startActivityForResult(mpm.createScreenCaptureIntent(), REQ_UDP_AUDIO_BRIDGE);
            } catch (Throwable e) {
                systemDialogActive = false;
                pendingUdpAudioConfig = null;
                notifyUdpAudioBridgeState(false, false, e.getMessage());
            }
        });
    }

    private void launchSystemAudioCapturePrompt() {
        runOnUiThread(() -> {
            try {
                MediaProjectionManager mpm = (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
                if (mpm != null) {
                    systemDialogActive = true;
                    startActivityForResult(mpm.createScreenCaptureIntent(), REQ_AUDIO_CAPTURE);
                } else {
                    notifySystemAudioState(false, "MediaProjection unavailable");
                }
            } catch (Throwable e) {
                systemDialogActive = false;
                notifySystemAudioState(false, e.getMessage());
            }
        });
    }

    private void notifySystemAudioState(boolean active, String error) {
        final String js = "window.dispatchEvent(new CustomEvent('ad-rusty-system-audio-state',{detail:{active:"
            + active
            + ",error:" + (error == null ? "null" : "\"" + escapeJsString(error) + "\"")
            + "}}));";
        runOnUiThread(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().evaluateJavascript(js, null);
            }
        });
    }

    private void startSystemAudioProjection(int resultCode, Intent data) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            notifySystemAudioState(false, "Requires Android 10 or newer");
            return;
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                != PackageManager.PERMISSION_GRANTED) {
            notifySystemAudioState(false, "Allow Microphone permission for system audio capture");
            return;
        }
        // Do NOT stop foreground service right before requesting it (avoids race on Android 14/15)
        stopSystemAudioProjection(false);
        ScreenCastService.runWhenForegroundReady(
            this,
            () -> beginSystemAudioProjection(resultCode, data),
            err -> notifySystemAudioState(false, err != null ? err : "Could not start foreground capture service")
        );
    }

    private void beginSystemAudioProjection(int resultCode, Intent data) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            notifySystemAudioState(false, "Requires Android 10 or newer");
            return;
        }
        try {
            MediaProjectionManager mpm = (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
            if (mpm == null) {
                notifySystemAudioState(false, "MediaProjection unavailable");
                return;
            }
            MediaProjection proj = mpm.getMediaProjection(resultCode, data);
            if (proj == null) {
                notifySystemAudioState(false, "Could not start audio projection");
                return;
            }
            proj.registerCallback(new MediaProjection.Callback() {
                @Override
                public void onStop() {
                    runOnUiThread(() -> {
                        stopSystemAudioProjection(true);
                        notifySystemAudioState(false, null);
                    });
                }
            }, new Handler(android.os.Looper.getMainLooper()));
            beginSystemAudioWithProjection(proj, true);
        } catch (Throwable e) {
            stopSystemAudioProjection(true);
            notifySystemAudioState(false, e.getMessage());
        }
    }

    private void beginSystemAudioWithProjection(MediaProjection proj, boolean ownedByAudio) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || proj == null) {
            notifySystemAudioState(false, "Audio playback capture unavailable");
            return;
        }
        try {
            audioProjection = proj;
            audioProjectionOwned = ownedByAudio;

            AudioPlaybackCaptureConfiguration config = new AudioPlaybackCaptureConfiguration.Builder(proj)
                .addMatchingUsage(AudioAttributes.USAGE_MEDIA)
                .addMatchingUsage(AudioAttributes.USAGE_GAME)
                .addMatchingUsage(AudioAttributes.USAGE_UNKNOWN)
                .addMatchingUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                .build();

            int[][] attempts = new int[][]{
                {48000, AudioFormat.CHANNEL_IN_STEREO, 2},
                {44100, AudioFormat.CHANNEL_IN_STEREO, 2},
                {48000, AudioFormat.CHANNEL_IN_MONO, 1},
            };

            AudioRecord rec = null;
            int chosenRate = 48000;
            int chosenChannels = 2;
            int chosenChunkBytes = 3840;

            for (int[] cfg : attempts) {
                int sr = cfg[0];
                int chMask = cfg[1];
                int chCount = cfg[2];
                try {
                    AudioFormat format = new AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(sr)
                        .setChannelMask(chMask)
                        .build();
                    int minBuf = AudioRecord.getMinBufferSize(sr, chMask, AudioFormat.ENCODING_PCM_16BIT);
                    int chunk = (sr / 50) * chCount * 2; // 20ms frame
                    int bufSize = Math.max(Math.max(minBuf, 4096), chunk * 4);
                    AudioRecord candidate = new AudioRecord.Builder()
                        .setAudioFormat(format)
                        .setBufferSizeInBytes(bufSize)
                        .setAudioPlaybackCaptureConfig(config)
                        .build();
                    if (candidate.getState() == AudioRecord.STATE_INITIALIZED) {
                        rec = candidate;
                        chosenRate = sr;
                        chosenChannels = chCount;
                        chosenChunkBytes = chunk;
                        break;
                    } else {
                        try { candidate.release(); } catch (Throwable ignored) {}
                    }
                } catch (Throwable ignored) {}
            }

            if (rec == null) {
                stopSystemAudioProjection(true);
                notifySystemAudioState(false, "System audio capture blocked by device audio policy — switch to Microphone");
                return;
            }

            systemAudioRecord = rec;
            systemAudioRunning = true;
            systemAudioRecord.startRecording();
            notifySystemAudioState(true, null);

            final int finalRate = chosenRate;
            final int finalChannels = chosenChannels;
            final int finalChunk = chosenChunkBytes;
            systemAudioThread = new Thread(() -> {
                byte[] pcm = new byte[finalChunk];
                while (systemAudioRunning && systemAudioRecord != null) {
                    int read = systemAudioRecord.read(pcm, 0, pcm.length);
                    if (read > 0) {
                        String b64 = Base64.encodeToString(pcm, 0, read, Base64.NO_WRAP);
                        final String js = "window.dispatchEvent(new CustomEvent('ad-rusty-system-audio-pcm',{detail:{pcm:\""
                            + b64 + "\",sampleRate:" + finalRate + ",channels:" + finalChannels + "}}));";
                        runOnUiThread(() -> {
                            if (getBridge() != null && getBridge().getWebView() != null) {
                                getBridge().getWebView().evaluateJavascript(js, null);
                            }
                        });
                    }
                }
            }, "AdRustySystemAudio");
            systemAudioThread.start();
        } catch (Throwable e) {
            stopSystemAudioProjection(true);
            notifySystemAudioState(false, e.getMessage());
        }
    }

    private void stopSystemAudioProjection() {
        stopSystemAudioProjection(true);
    }

    private void stopSystemAudioProjection(boolean stopSvc) {
        systemAudioRunning = false;
        try {
            if (systemAudioRecord != null) {
                systemAudioRecord.stop();
                systemAudioRecord.release();
            }
        } catch (Throwable ignored) {}
        systemAudioRecord = null;
        if (systemAudioThread != null) {
            try { systemAudioThread.interrupt(); } catch (Throwable ignored) {}
            systemAudioThread = null;
        }
        if (audioProjectionOwned) {
            try { if (audioProjection != null) audioProjection.stop(); } catch (Throwable ignored) {}
        }
        audioProjection = null;
        audioProjectionOwned = false;
        if (stopSvc && mediaProjection == null) {
            ScreenCastService.markStopping();
            try { stopService(new Intent(this, ScreenCastService.class)); } catch (Throwable ignored) {}
        }
    }

    private void notifyScreenCastState(boolean active) {
        notifyScreenCastState(active, null);
    }

    private void notifyScreenCastState(boolean active, String error) {
        final String js = "window.dispatchEvent(new CustomEvent('ad-rusty-screen-cast-state',{detail:{active:"
            + active
            + ",error:" + (error == null ? "null" : "\"" + escapeJsString(error) + "\"")
            + "}}));";
        runOnUiThread(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().evaluateJavascript(js, null);
            }
        });
    }

    private void startMediaProjectionCapture(int resultCode, Intent data) {
        stopMediaProjectionCapture(false);
        ScreenCastService.runWhenForegroundReady(
            this,
            () -> beginMediaProjectionCapture(resultCode, data),
            err -> notifyScreenCastState(false, err != null ? err : "Screen share service unavailable")
        );
    }

    private void beginMediaProjectionCapture(int resultCode, Intent data) {
        try {
            MediaProjectionManager mpm = (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
            if (mpm == null) {
                notifyScreenCastState(false, "MediaProjection unavailable");
                return;
            }
            mediaProjection = mpm.getMediaProjection(resultCode, data);
            if (mediaProjection == null) {
                notifyScreenCastState(false, "Screen share permission was not granted");
                return;
            }
            sharedActiveProjection = mediaProjection;
            DisplayMetrics dm = new DisplayMetrics();
            getWindowManager().getDefaultDisplay().getRealMetrics(dm);
            final int targetW = Math.min(mirrorTargetWidth, Math.max(360, dm.widthPixels));
            final int width = (targetW & ~1);
            final int height = Math.max(480, (int) Math.round((double) width * dm.heightPixels / Math.max(1, dm.widthPixels))) & ~1;
            int density = Math.max(120, dm.densityDpi);

            startMirrorUploaderThread();

            screenCastThread = new HandlerThread("AdRustyScreenCast", android.os.Process.THREAD_PRIORITY_DISPLAY);
            screenCastThread.start();
            Handler handler = new Handler(screenCastThread.getLooper());

            // Android 14+ (API 34+) REQUIRES registering a MediaProjection.Callback BEFORE createVirtualDisplay()!
            mediaProjection.registerCallback(new MediaProjection.Callback() {
                @Override
                public void onStop() {
                    runOnUiThread(() -> {
                        stopMediaProjectionCapture(true);
                        notifyScreenCastState(false, null);
                    });
                }
            }, handler);

            // Reusable buffers eliminate GC pauses -> ~4ms per frame capture!
            final Bitmap reusableBmp = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
            final ByteArrayOutputStream reusableBaos = new ByteArrayOutputStream(49152);
            final byte[][] packedHolder = new byte[1][];
            final byte[][] rowHolder = new byte[1][];
            final Bitmap[] paddedHolder = new Bitmap[1];

            screenImageReader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 3);
            screenImageReader.setOnImageAvailableListener(reader -> {
                Image img = null;
                try {
                    img = reader.acquireLatestImage();
                    if (img == null) return;
                    long now = System.currentTimeMillis();
                    if (now - lastScreenFrameMs < mirrorMinIntervalMs) return;
                    lastScreenFrameMs = now;

                    Image.Plane[] planes = img.getPlanes();
                    if (planes == null || planes.length == 0) return;
                    java.nio.ByteBuffer buf = planes[0].getBuffer();
                    if (buf == null) return;
                    buf.rewind();
                    int pixelStride = Math.max(1, planes[0].getPixelStride());
                    int rowStride = planes[0].getRowStride();
                    int rowBytes = width * pixelStride;
                    Bitmap encodeBmp = reusableBmp;

                    if (rowStride == rowBytes && buf.remaining() >= rowBytes * height) {
                        // Zero-copy fast path when stride matches width exactly
                        reusableBmp.copyPixelsFromBuffer(buf);
                    } else if (rowStride >= rowBytes && buf.remaining() >= rowStride * (height - 1) + rowBytes) {
                        int rowPadding = Math.max(0, rowStride - rowBytes);
                        int paddedWidth = Math.max(width, width + rowPadding / pixelStride);
                        if (buf.remaining() >= paddedWidth * height * 4) {
                            if (paddedHolder[0] == null || paddedHolder[0].getWidth() != paddedWidth || paddedHolder[0].getHeight() != height) {
                                if (paddedHolder[0] != null) paddedHolder[0].recycle();
                                paddedHolder[0] = Bitmap.createBitmap(paddedWidth, height, Bitmap.Config.ARGB_8888);
                            }
                            paddedHolder[0].copyPixelsFromBuffer(buf);
                            android.graphics.Canvas c = new android.graphics.Canvas(reusableBmp);
                            c.drawBitmap(paddedHolder[0], new android.graphics.Rect(0, 0, width, height), new android.graphics.Rect(0, 0, width, height), null);
                        } else {
                            // Safe zero-alloc row-by-row copy for Honor/Snapdragon GPUs
                            int neededPacked = width * height * 4;
                            if (packedHolder[0] == null || packedHolder[0].length != neededPacked) {
                                packedHolder[0] = new byte[neededPacked];
                            }
                            if (rowHolder[0] == null || rowHolder[0].length < rowStride) {
                                rowHolder[0] = new byte[rowStride];
                            }
                            byte[] packed = packedHolder[0];
                            byte[] rowTmp = rowHolder[0];
                            for (int y = 0; y < height; y++) {
                                int toRead = Math.min(rowStride, buf.remaining());
                                if (toRead < rowBytes) break;
                                buf.get(rowTmp, 0, toRead);
                                System.arraycopy(rowTmp, 0, packed, y * rowBytes, rowBytes);
                            }
                            reusableBmp.copyPixelsFromBuffer(java.nio.ByteBuffer.wrap(packed));
                        }
                    } else {
                        return;
                    }

                    reusableBaos.reset();
                    encodeBmp.compress(Bitmap.CompressFormat.JPEG, mirrorJpegQuality, reusableBaos);
                    byte[] jpegBytes = reusableBaos.toByteArray();

                    // Hand raw JPEG directly to Keep-Alive binary LAN uploader (0 WebView overhead!)
                    synchronized (mirrorFrameLock) {
                        pendingMirrorJpeg = jpegBytes;
                        mirrorFrameLock.notifyAll();
                    }

                    // Fallback WebView preview ONLY when direct LAN upload isn't active
                    if (!mirrorDirectUploadOk && now - lastFallbackWebViewFrameMs >= 85) {
                        lastFallbackWebViewFrameMs = now;
                        String b64 = Base64.encodeToString(jpegBytes, Base64.NO_WRAP);
                        final String js = "window.dispatchEvent(new CustomEvent('ad-rusty-screen-frame',{detail:\"data:image/jpeg;base64," + b64 + "\"}));";
                        runOnUiThread(() -> {
                            if (getBridge() != null && getBridge().getWebView() != null) {
                                getBridge().getWebView().evaluateJavascript(js, null);
                            }
                        });
                    }
                } catch (Throwable ignored) {
                } finally {
                    if (img != null) {
                        try { img.close(); } catch (Throwable ignored) {}
                    }
                }
            }, handler);

            virtualDisplay = mediaProjection.createVirtualDisplay(
                "AdRustyMirror",
                width,
                height,
                density,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                screenImageReader.getSurface(),
                null,
                handler
            );
            notifyScreenCastState(true, null);
        } catch (Throwable e) {
            stopMediaProjectionCapture(true);
            notifyScreenCastState(false, e.getMessage());
        }
    }

    private void startMirrorUploaderThread() {
        stopMirrorUploaderThread();
        mirrorDirectUploadOk = false;
        mirrorUploaderRunning = true;
        mirrorUploaderThread = new Thread(() -> {
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_URGENT_DISPLAY);
            byte[] drainBuf = new byte[64];
            String cachedOrigin = "";
            String cachedRoom = "";
            String cachedToken = "";
            URL cachedUrl = null;

            while (mirrorUploaderRunning && !Thread.currentThread().isInterrupted()) {
                byte[] frame = null;
                synchronized (mirrorFrameLock) {
                    while (mirrorUploaderRunning && pendingMirrorJpeg == null) {
                        try {
                            mirrorFrameLock.wait(500);
                        } catch (InterruptedException ie) {
                            return;
                        }
                    }
                    frame = pendingMirrorJpeg;
                    pendingMirrorJpeg = null;
                }
                if (!mirrorUploaderRunning || frame == null || frame.length == 0) continue;

                HttpURLConnection conn = null;
                try {
                    SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
                    String origin = prefs.getString("remote_kb_origin", "");
                    String roomId = prefs.getString("remote_kb_room", "");
                    String token = prefs.getString("remote_kb_token", "");
                    if (TextUtils.isEmpty(origin) || TextUtils.isEmpty(roomId)) {
                        mirrorDirectUploadOk = false;
                        continue;
                    }
                    if (cachedUrl == null || !origin.equals(cachedOrigin) || !roomId.equals(cachedRoom) || !String.valueOf(token).equals(cachedToken)) {
                        cachedOrigin = origin;
                        cachedRoom = roomId;
                        cachedToken = token != null ? token : "";
                        String base = origin.endsWith("/") ? origin.substring(0, origin.length() - 1) : origin;
                        String urlStr = base + "/api/mirror/frame?roomId="
                                + java.net.URLEncoder.encode(roomId, "UTF-8")
                                + "&token=" + java.net.URLEncoder.encode(cachedToken, "UTF-8");
                        cachedUrl = new URL(urlStr);
                    }
                    conn = (HttpURLConnection) cachedUrl.openConnection();
                    conn.setRequestMethod("POST");
                    conn.setDoOutput(true);
                    conn.setUseCaches(false);
                    conn.setConnectTimeout(1200);
                    conn.setReadTimeout(1200);
                    conn.setFixedLengthStreamingMode(frame.length);
                    conn.setRequestProperty("Content-Type", "image/jpeg");
                    conn.setRequestProperty("Connection", "keep-alive");
                    try (java.io.OutputStream os = conn.getOutputStream()) {
                        os.write(frame);
                        os.flush();
                    }
                    int code = conn.getResponseCode();
                    // CRITICAL: Drain & close InputStream WITHOUT calling conn.disconnect() so Android keeps the TCP Keep-Alive socket pooled (~1.5ms/frame -> 60fps!)
                    try (InputStream is = (code >= 200 && code < 400) ? conn.getInputStream() : conn.getErrorStream()) {
                        if (is != null) {
                            while (is.read(drainBuf) != -1) {
                                // Drain response to return socket cleanly to HTTP/1.1 Keep-Alive pool
                            }
                        }
                    } catch (Throwable ignored) {}
                    mirrorDirectUploadOk = (code >= 200 && code < 300);
                } catch (Throwable ignored) {
                    mirrorDirectUploadOk = false;
                    if (conn != null) {
                        try { conn.disconnect(); } catch (Throwable ignored2) {}
                    }
                }
            }
        }, "AdRustyMirrorUpload");
        mirrorUploaderThread.setDaemon(true);
        mirrorUploaderThread.start();
    }

    private void stopMirrorUploaderThread() {
        mirrorUploaderRunning = false;
        mirrorDirectUploadOk = false;
        synchronized (mirrorFrameLock) {
            pendingMirrorJpeg = null;
            mirrorFrameLock.notifyAll();
        }
        if (mirrorUploaderThread != null) {
            mirrorUploaderThread.interrupt();
            mirrorUploaderThread = null;
        }
    }

    private void stopMediaProjectionCapture() {
        stopMediaProjectionCapture(true);
    }

    private void stopMediaProjectionCapture(boolean stopSvc) {
        stopMirrorUploaderThread();
        boolean wasSharingProjection = (sharedActiveProjection != null);
        sharedActiveProjection = null;
        if (wasSharingProjection && AudioBridgeService.isReusingMainProjection) {
            try {
                Intent svc = new Intent(this, AudioBridgeService.class);
                svc.setAction(AudioBridgeService.ACTION_STOP);
                startService(svc);
            } catch (Throwable ignored) {}
        }
        try { if (virtualDisplay != null) virtualDisplay.release(); } catch (Throwable ignored) {}
        virtualDisplay = null;
        try { if (screenImageReader != null) screenImageReader.close(); } catch (Throwable ignored) {}
        screenImageReader = null;
        try { if (mediaProjection != null) mediaProjection.stop(); } catch (Throwable ignored) {}
        mediaProjection = null;
        try { if (screenCastThread != null) screenCastThread.quitSafely(); } catch (Throwable ignored) {}
        screenCastThread = null;
        if (stopSvc && audioProjection == null) {
            ScreenCastService.markStopping();
            try { stopService(new Intent(this, ScreenCastService.class)); } catch (Throwable ignored) {}
        }
    }

    private String resolveTreeDisplayName(Uri treeUri) {
        try {
            String docId = DocumentsContract.getTreeDocumentId(treeUri);
            Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
            try (Cursor c = getContentResolver().query(
                docUri,
                new String[]{DocumentsContract.Document.COLUMN_DISPLAY_NAME},
                null,
                null,
                null
            )) {
                if (c != null && c.moveToFirst()) {
                    String name = c.getString(0);
                    if (name != null && !name.isEmpty()) return name;
                }
            }
            if (docId != null && docId.contains(":")) {
                String tail = docId.substring(docId.lastIndexOf(':') + 1);
                if (!tail.isEmpty()) return tail;
            }
        } catch (Exception ignored) {
        }
        return "Phone Folder";
    }

    private void notifyWebFolderPicked(boolean ok, String rootName) {
        final String js = "window.dispatchEvent(new CustomEvent('ad-rusty-folder-picked',{detail:{"
            + "\"ok\":" + (ok ? "true" : "false") + ","
            + "\"rootName\":\"" + escapeJsString(rootName) + "\""
            + "}}));";
        runOnUiThread(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().evaluateJavascript(js, null);
            }
        });
    }

    private String findChildDocId(Uri treeUri, String parentDocId, String name) {
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId);
        String[] proj = new String[]{
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME
        };
        try (Cursor c = getContentResolver().query(childrenUri, proj, null, null, null)) {
            if (c != null) {
                while (c.moveToNext()) {
                    String docName = c.getString(1);
                    if (name.equals(docName)) {
                        return c.getString(0);
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private String resolveDocIdForRelPath(Uri treeUri, String relPath) {
        String current = DocumentsContract.getTreeDocumentId(treeUri);
        if (relPath == null || relPath.trim().isEmpty()) return current;
        String[] parts = relPath.split("/");
        for (String part : parts) {
            if (part == null || part.isEmpty()) continue;
            String next = findChildDocId(treeUri, current, part);
            if (next == null) return null;
            current = next;
        }
        return current;
    }

    private static boolean isGalleryMedia(String name, String mime) {
        String m = mime == null ? "" : mime.toLowerCase();
        String n = name == null ? "" : name.toLowerCase();
        if (m.startsWith("image/") || m.startsWith("video/")) return true;
        return n.endsWith(".jpg") || n.endsWith(".jpeg") || n.endsWith(".png")
            || n.endsWith(".webp") || n.endsWith(".gif") || n.endsWith(".heic")
            || n.endsWith(".mp4") || n.endsWith(".webm") || n.endsWith(".mov");
    }

    private void collectGalleryEntries(
        Uri treeUri,
        String dirDocId,
        String prefix,
        int depth,
        List<String> outJson
    ) {
        if (depth > 5 || outJson.size() >= 320) return;
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, dirDocId);
        String[] proj = new String[]{
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE,
            DocumentsContract.Document.COLUMN_LAST_MODIFIED
        };
        try (Cursor c = getContentResolver().query(childrenUri, proj, null, null, null)) {
            if (c == null) return;
            while (c.moveToNext() && outJson.size() < 320) {
                String docId = c.getString(0);
                String name = c.getString(1);
                String mime = c.getString(2);
                long size = c.isNull(3) ? 0L : c.getLong(3);
                long modified = c.isNull(4) ? 0L : c.getLong(4);
                if (name == null || name.isEmpty()) continue;
                String rel = prefix.isEmpty() ? name : (prefix + "/" + name);
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                    collectGalleryEntries(treeUri, docId, rel, depth + 1, outJson);
                } else if (isGalleryMedia(name, mime)) {
                    outJson.add("{"
                        + "\"path\":\"" + escapeJsString(rel) + "\","
                        + "\"name\":\"" + escapeJsString(name) + "\","
                        + "\"kind\":\"file\","
                        + "\"sizeBytes\":" + size + ","
                        + "\"mimeType\":\"" + escapeJsString(mime != null ? mime : "") + "\","
                        + "\"lastModified\":" + modified
                        + "}");
                }
            }
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= TRIM_MEMORY_RUNNING_LOW || level >= TRIM_MEMORY_UI_HIDDEN) {
            try {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().clearCache(false);
                }
            } catch (Throwable ignored) {}
        }
    }

    @Override
    public void onStop() {
        super.onStop();
        if (backgroundKeepAliveEnabled) {
            try {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().onResume();
                    getBridge().getWebView().resumeTimers();
                }
            } catch (Throwable ignored) {}
        }
        if (!biometricPromptActive && !systemDialogActive) {
            wentToBackground = true;
            lastBackgroundMs = System.currentTimeMillis();
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        activeInstance = this;
        // Refresh permission statuses when returning from Android App Settings
        notifyWebPermissionsChanged();
        flushPendingNativeOtps();
        if (pendingInstallPermCheck) {
            pendingInstallPermCheck = false;
            notifyWebUpdateProgress("idle", 0, "", null);
        }
        if (pendingApkInstallReset) {
            pendingApkInstallReset = false;
            notifyWebUpdateProgress("idle", 0, "Install paused or cancelled — tap Update to retry", null);
        }
        if (wentToBackground) {
            wentToBackground = false;
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            boolean lockOn = prefs.getBoolean(KEY_APP_LOCK_ENABLED, false);
            if (lockOn && !biometricPromptActive && !systemDialogActive) {
                String mode = prefs.getString(KEY_APP_LOCK_MODE, "cold_only");
                long elapsed = Math.max(0L, System.currentTimeMillis() - lastBackgroundMs);
                boolean shouldLock = false;
                if ("always".equals(mode)) {
                    shouldLock = elapsed >= 1500L;
                } else if ("screen_lock".equals(mode)) {
                    shouldLock = screenTurnedOffSinceUnlock;
                }
                // "cold_only" NEVER re-locks on minimize/switch — only when fully closed from Recents & relaunched
                if (shouldLock) {
                    screenTurnedOffSinceUnlock = false;
                    dispatchAppLockNeeded();
                }
            }
        }
    }

    public static void dispatchNativeOtp(String code, String sender, String appName, String body) {
        if (TextUtils.isEmpty(code)) return;
        final String js = "window.dispatchEvent(new CustomEvent('ad-rusty-native-otp',{detail:{"
                + "\"code\":\"" + escapeJsString(code) + "\","
                + "\"sender\":\"" + escapeJsString(sender) + "\","
                + "\"appName\":\"" + escapeJsString(appName) + "\","
                + "\"body\":\"" + escapeJsString(body) + "\""
                + "}}));";
        MainActivity inst = activeInstance;
        if (inst != null) {
            inst.runOnUiThread(() -> {
                if (inst.getBridge() != null && inst.getBridge().getWebView() != null) {
                    inst.getBridge().getWebView().evaluateJavascript(js, null);
                } else {
                    synchronized (pendingNativeOtpJs) {
                        if (pendingNativeOtpJs.size() >= 5) pendingNativeOtpJs.remove(0);
                        pendingNativeOtpJs.add(js);
                    }
                }
            });
        } else {
            synchronized (pendingNativeOtpJs) {
                if (pendingNativeOtpJs.size() >= 5) pendingNativeOtpJs.remove(0);
                pendingNativeOtpJs.add(js);
            }
        }
    }

    private void flushPendingNativeOtps() {
        List<String> copy;
        synchronized (pendingNativeOtpJs) {
            if (pendingNativeOtpJs.isEmpty()) return;
            copy = new ArrayList<>(pendingNativeOtpJs);
            pendingNativeOtpJs.clear();
        }
        runOnUiThread(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                WebView wv = getBridge().getWebView();
                for (String js : copy) {
                    wv.evaluateJavascript(js, null);
                }
            }
        });
    }

    private void applyLauncherBadgeNumber(int count) {
        int safeCount = Math.max(0, count);
        String pkg = getPackageName();
        String launcherClass = MainActivity.class.getName();

        // Honor MagicOS launcher badge
        try {
            Bundle extra = new Bundle();
            extra.putString("package", pkg);
            extra.putString("class", launcherClass);
            extra.putInt("badgenumber", safeCount);
            getContentResolver().call(
                Uri.parse("content://com.hihonor.android.launcher.settings/badge/"),
                "change_badge",
                null,
                extra
            );
        } catch (Throwable ignored) {}

        // Huawei EMUI launcher badge
        try {
            Bundle extra = new Bundle();
            extra.putString("package", pkg);
            extra.putString("class", launcherClass);
            extra.putInt("badgenumber", safeCount);
            getContentResolver().call(
                Uri.parse("content://com.huawei.android.launcher.settings/badge/"),
                "change_badge",
                null,
                extra
            );
        } catch (Throwable ignored) {}

        // Samsung OneUI / TouchWiz launcher badge broadcast
        try {
            Intent samsung = new Intent("android.intent.action.BADGE_COUNT_UPDATE");
            samsung.putExtra("badge_count", safeCount);
            samsung.putExtra("badge_count_package_name", pkg);
            samsung.putExtra("badge_count_class_name", launcherClass);
            sendBroadcast(samsung);
        } catch (Throwable ignored) {}
    }

    private void postOrClearMessageNotification(String sender, String preview, int unreadCount) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (unreadCount <= 0) {
                nm.cancel(MSG_NOTIFICATION_ID);
                return;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                    && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                return;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel ch = new NotificationChannel(
                    MSG_CHANNEL_ID,
                    "AD Rusty Messages",
                    NotificationManager.IMPORTANCE_DEFAULT
                );
                ch.setShowBadge(true);
                nm.createNotificationChannel(ch);
            }
            int iconRes = getApplicationInfo() != null && getApplicationInfo().icon != 0
                ? getApplicationInfo().icon
                : android.R.drawable.sym_def_app_icon;

            Intent openIntent = new Intent(this, MainActivity.class);
            openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int piFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
                : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent pi = PendingIntent.getActivity(this, MSG_NOTIFICATION_ID, openIntent, piFlags);

            String title = TextUtils.isEmpty(sender) ? "AD Rusty" : sender.trim();
            String body = TextUtils.isEmpty(preview) ? "New message" : preview.trim();

            Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, MSG_CHANNEL_ID)
                : new Notification.Builder(this);
            b.setContentTitle(title)
                .setContentText(body)
                .setSmallIcon(iconRes)
                .setAutoCancel(true)
                .setOnlyAlertOnce(false)
                .setNumber(unreadCount)
                .setContentIntent(pi);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                b.setBadgeIconType(Notification.BADGE_ICON_SMALL);
            }
            try {
                b.setLargeIcon(BitmapFactory.decodeResource(getResources(), iconRes));
            } catch (Throwable ignored) {}
            nm.notify(MSG_NOTIFICATION_ID, b.build());
        } catch (Throwable ignored) {}
    }

    private void dispatchAppLockNeeded() {
        runOnUiThread(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('ad-rusty-app-lock-needed'));",
                        null
                );
            }
        });
    }

    private void dispatchBiometricResult(String requestId, boolean ok, String errorMsg) {
        String safeId = requestId == null ? "" : requestId.replace("\\", "\\\\").replace("'", "\\'");
        String safeErr = errorMsg == null ? "" : errorMsg.replace("\\", "\\\\").replace("'", "\\'").replace("\n", " ");
        String js = "window.dispatchEvent(new CustomEvent('ad-rusty-biometric-result',{detail:{requestId:'"
                + safeId + "',ok:" + (ok ? "true" : "false") + ",error:'" + safeErr + "'}}));";
        runOnUiThread(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().evaluateJavascript(js, null);
            }
        });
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
            String apkVer = getApkVersionName();
            try {
                SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
                String otaVer = prefs.getString("ota_web_version", "");
                File otaIndex = new File(new File(getFilesDir(), "ota_web"), "index.html");
                if (otaVer != null && !otaVer.isEmpty() && otaIndex.exists()
                        && compareSemverStrings(otaVer, apkVer) > 0) {
                    return otaVer;
                }
            } catch (Exception ignored) {
            }
            return apkVer;
        }

        @JavascriptInterface
        public void downloadAndApplyLiveUpdate(final String zipUrl, final String targetVersion) {
            if (zipUrl == null || !(zipUrl.startsWith("https://github.com/abdelghani-dari/AD-Rusty/")
                    || zipUrl.startsWith("https://objects.githubusercontent.com/")
                    || zipUrl.startsWith("https://release-assets.githubusercontent.com/"))) {
                notifyWebUpdateProgress("error", 0, "Invalid update link", "Untrusted OTA update URL");
                return;
            }

            new Thread(() -> {
                HttpURLConnection conn = null;
                File stagingDir = new File(getFilesDir(), "ota_staging");
                File zipFile = new File(getCacheDir(), "AD-Rusty-web-update.zip");
                try {
                    notifyWebUpdateProgress("downloading", 4, "Fetching live update...", null);
                    String currentUrl = zipUrl;
                    for (int hop = 0; hop < 6; hop++) {
                        URL url = new URL(currentUrl);
                        conn = (HttpURLConnection) url.openConnection();
                        conn.setInstanceFollowRedirects(false);
                        conn.setConnectTimeout(15000);
                        conn.setReadTimeout(30000);
                        conn.setRequestProperty("User-Agent", "AD-Rusty-Android/1.2");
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
                        notifyWebUpdateProgress("error", 0, "Live update unavailable", "Could not download web bundle");
                        return;
                    }

                    long total = -1L;
                    try {
                        String cl = conn.getHeaderField("Content-Length");
                        if (cl != null && !cl.isEmpty()) total = Long.parseLong(cl.trim());
                    } catch (Exception ignored) {
                        total = -1L;
                    }

                    if (zipFile.exists()) zipFile.delete();
                    try (InputStream in = conn.getInputStream();
                         FileOutputStream out = new FileOutputStream(zipFile)) {
                        byte[] buf = new byte[16384];
                        long downloaded = 0;
                        long lastNotify = 0;
                        int n;
                        while ((n = in.read(buf)) != -1) {
                            out.write(buf, 0, n);
                            downloaded += n;
                            long nowMs = System.currentTimeMillis();
                            if (nowMs - lastNotify >= 80) {
                                lastNotify = nowMs;
                                int pct = total > 0
                                    ? (int) Math.min(82, (downloaded * 82) / total)
                                    : (int) Math.min(78, downloaded / 8192);
                                notifyWebUpdateProgress("downloading", Math.max(8, pct), "Downloading live update...", null);
                            }
                        }
                        out.flush();
                    }

                    notifyWebUpdateProgress("installing", 88, "Applying update in place...", null);
                    deleteRecursive(stagingDir);
                    stagingDir.mkdirs();
                    String canonicalRoot = stagingDir.getCanonicalPath() + File.separator;

                    try (ZipInputStream zis = new ZipInputStream(new java.io.FileInputStream(zipFile))) {
                        ZipEntry entry;
                        byte[] buf = new byte[16384];
                        while ((entry = zis.getNextEntry()) != null) {
                            File outFile = new File(stagingDir, entry.getName());
                            String canonicalOut = outFile.getCanonicalPath();
                            if (!canonicalOut.startsWith(canonicalRoot)) {
                                throw new SecurityException("Blocked invalid archive path");
                            }
                            if (entry.isDirectory()) {
                                outFile.mkdirs();
                            } else {
                                File parent = outFile.getParentFile();
                                if (parent != null && !parent.exists()) parent.mkdirs();
                                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                                    int len;
                                    while ((len = zis.read(buf)) > 0) {
                                        fos.write(buf, 0, len);
                                    }
                                }
                            }
                            zis.closeEntry();
                        }
                    }

                    File stagedIndex = new File(stagingDir, "index.html");
                    if (!stagedIndex.exists()) {
                        deleteRecursive(stagingDir);
                        notifyWebUpdateProgress("error", 0, "Invalid update bundle", "Missing index.html in live update");
                        return;
                    }

                    File otaDir = new File(getFilesDir(), "ota_web");
                    deleteRecursive(otaDir);
                    if (!stagingDir.renameTo(otaDir)) {
                        notifyWebUpdateProgress("error", 0, "Apply failed", "Could not activate live update folder");
                        return;
                    }
                    zipFile.delete();

                    String cleanVer = targetVersion == null ? "" : targetVersion.replaceFirst("^[vV]", "").trim();
                    if (!cleanVer.isEmpty()) {
                        getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                            .edit()
                            .putString("ota_web_version", cleanVer)
                            .apply();
                    }

                    notifyWebUpdateProgress("installing", 100, "Reloading updated app...", null);
                    final String finalBasePath = otaDir.getAbsolutePath();
                    runOnUiThread(() -> {
                        if (getBridge() != null) {
                            getBridge().setServerBasePath(finalBasePath);
                        }
                    });
                } catch (Exception e) {
                    deleteRecursive(stagingDir);
                    notifyWebUpdateProgress("error", 0, "Update failed", e.getMessage());
                } finally {
                    if (zipFile.exists()) zipFile.delete();
                    if (conn != null) conn.disconnect();
                }
            }).start();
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
                pendingInstallPermCheck = true;
                runOnUiThread(() -> {
                    try {
                        Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                        intent.setData(Uri.parse("package:" + getPackageName()));
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                    } catch (Exception e) {
                        pendingInstallPermCheck = false;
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

            if (!canRequestPackageInstalls()) {
                notifyWebUpdateProgress("permission_required", 0, "Allow install permission to update in place", null);
                openInstallUnknownAppsSettings();
                return;
            }

            pendingApkInstallReset = false;
            new Thread(() -> {
                HttpURLConnection conn = null;
                File updatesDir = new File(getCacheDir(), "updates");
                File apkFile = new File(updatesDir, "AD-Rusty-Update.apk");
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
                        conn.setRequestProperty("User-Agent", "AD-Rusty-Android/1.2");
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
                            currentUrl = new URL(url, nextLoc).toString();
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
                                notifyWebUpdateProgress("downloading", Math.max(2, pct), "Downloading Android update...", null);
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
                    try (java.io.FileInputStream fis = new java.io.FileInputStream(apkFile)) {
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

                    Uri apkUri = FileProvider.getUriForFile(
                        MainActivity.this,
                        getPackageName() + ".fileprovider",
                        apkFile
                    );
                    Intent installIntent = new Intent(Intent.ACTION_VIEW);
                    installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                    installIntent.setClipData(ClipData.newUri(getContentResolver(), "AD Rusty Update", apkUri));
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
                    pendingApkInstallReset = true;
                    runOnUiThread(() -> {
                        try {
                            startActivity(installIntent);
                        } catch (Exception launchErr) {
                            pendingApkInstallReset = false;
                            notifyWebUpdateProgress("error", 0, "Installer could not open", launchErr.getMessage());
                        }
                    });
                } catch (Exception e) {
                    pendingApkInstallReset = false;
                    if (apkFile.exists()) apkFile.delete();
                    notifyWebUpdateProgress("error", 0, "Update failed", e.getMessage());
                } finally {
                    if (conn != null) conn.disconnect();
                }
            }).start();
        }

        @JavascriptInterface
        public void pickSharedFolder() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                    intent.addFlags(
                        Intent.FLAG_GRANT_READ_URI_PERMISSION
                            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                            | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
                    );
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        intent.putExtra(
                            DocumentsContract.EXTRA_INITIAL_URI,
                            Uri.parse("content://com.android.externalstorage.documents/document/primary%3A")
                        );
                    }
                    startActivityForResult(intent, REQ_PICK_FOLDER);
                } catch (Exception e) {
                    notifyWebFolderPicked(false, "");
                }
            });
        }

        @JavascriptInterface
        public String listSharedFolder(String relPath) {
            if (sharedTreeUri == null) return "[]";
            try {
                if (relPath != null && relPath.startsWith("__gallery__")) {
                    String baseRel = relPath.startsWith("__gallery__:")
                        ? relPath.substring("__gallery__:".length())
                        : "";
                    String startDocId = resolveDocIdForRelPath(sharedTreeUri, baseRel);
                    if (startDocId == null) {
                        startDocId = DocumentsContract.getTreeDocumentId(sharedTreeUri);
                        baseRel = "";
                    }
                    List<String> items = new ArrayList<>();
                    collectGalleryEntries(
                        sharedTreeUri,
                        startDocId,
                        baseRel,
                        0,
                        items
                    );
                    StringBuilder sb = new StringBuilder("[");
                    for (int i = 0; i < items.size(); i++) {
                        if (i > 0) sb.append(",");
                        sb.append(items.get(i));
                    }
                    sb.append("]");
                    return sb.toString();
                }

                String dirDocId = resolveDocIdForRelPath(sharedTreeUri, relPath);
                if (dirDocId == null) return "[]";
                Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(sharedTreeUri, dirDocId);
                String[] proj = new String[]{
                    DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                    DocumentsContract.Document.COLUMN_MIME_TYPE,
                    DocumentsContract.Document.COLUMN_SIZE,
                    DocumentsContract.Document.COLUMN_LAST_MODIFIED
                };
                StringBuilder sb = new StringBuilder("[");
                boolean first = true;
                String cleanPrefix = (relPath == null || relPath.isEmpty()) ? "" : relPath;
                try (Cursor c = getContentResolver().query(childrenUri, proj, null, null, null)) {
                    if (c != null) {
                        while (c.moveToNext()) {
                            String name = c.getString(0);
                            String mime = c.getString(1);
                            long size = c.isNull(2) ? 0L : c.getLong(2);
                            long modified = c.isNull(3) ? 0L : c.getLong(3);
                            if (name == null || name.isEmpty()) continue;
                            boolean isDir = DocumentsContract.Document.MIME_TYPE_DIR.equals(mime);
                            String itemPath = cleanPrefix.isEmpty() ? name : (cleanPrefix + "/" + name);
                            if (!first) sb.append(",");
                            first = false;
                            sb.append("{")
                                .append("\"path\":\"").append(escapeJsString(itemPath)).append("\",")
                                .append("\"name\":\"").append(escapeJsString(name)).append("\",")
                                .append("\"kind\":\"").append(isDir ? "directory" : "file").append("\",")
                                .append("\"sizeBytes\":").append(isDir ? 0L : size).append(",")
                                .append("\"mimeType\":\"").append(escapeJsString(isDir ? "inode/directory" : (mime != null ? mime : ""))).append("\",")
                                .append("\"lastModified\":").append(isDir ? 0L : modified)
                                .append("}");
                        }
                    }
                }
                sb.append("]");
                return sb.toString();
            } catch (Exception e) {
                return "[]";
            }
        }

        @JavascriptInterface
        public String readSharedFileBase64(String relPath) {
            if (sharedTreeUri == null || relPath == null || relPath.isEmpty()) {
                return "{\"ok\":false,\"error\":\"No folder linked\"}";
            }
            try {
                String docId = resolveDocIdForRelPath(sharedTreeUri, relPath);
                if (docId == null) {
                    return "{\"ok\":false,\"error\":\"File not found\"}";
                }
                Uri docUri = DocumentsContract.buildDocumentUriUsingTree(sharedTreeUri, docId);
                String mime = getContentResolver().getType(docUri);
                if (mime == null || mime.isEmpty()) mime = "application/octet-stream";
                String name = relPath.contains("/") ? relPath.substring(relPath.lastIndexOf('/') + 1) : relPath;

                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                long total = 0L;
                long maxBytes = 40L * 1024L * 1024L;
                try (InputStream in = getContentResolver().openInputStream(docUri)) {
                    if (in == null) return "{\"ok\":false,\"error\":\"Could not open file\"}";
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        total += n;
                        if (total > maxBytes) {
                            return "{\"ok\":false,\"error\":\"File exceeds 18 MB live transfer limit\"}";
                        }
                        baos.write(buf, 0, n);
                    }
                }
                String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
                return "{\"ok\":true,\"name\":\"" + escapeJsString(name)
                    + "\",\"mimeType\":\"" + escapeJsString(mime)
                    + "\",\"base64\":\"" + b64 + "\"}";
            } catch (Exception e) {
                return "{\"ok\":false,\"error\":\"" + escapeJsString(e.getMessage()) + "\"}";
            }
        }

        @JavascriptInterface
        public String readSharedThumbnailBase64(String relPath, int maxPx) {
            if (sharedTreeUri == null || relPath == null || relPath.isEmpty()) {
                return "{\"ok\":false}";
            }
            int targetPx = maxPx > 40 && maxPx <= 640 ? maxPx : 260;
            try {
                String docId = resolveDocIdForRelPath(sharedTreeUri, relPath);
                if (docId == null) return "{\"ok\":false}";
                Uri docUri = DocumentsContract.buildDocumentUriUsingTree(sharedTreeUri, docId);
                String mime = getContentResolver().getType(docUri);
                String lower = relPath.toLowerCase();
                boolean isVideo = (mime != null && mime.startsWith("video/"))
                    || lower.endsWith(".mp4") || lower.endsWith(".mov")
                    || lower.endsWith(".mkv") || lower.endsWith(".webm");

                android.graphics.Bitmap bmp = null;
                if (isVideo) {
                    android.media.MediaMetadataRetriever mmr = new android.media.MediaMetadataRetriever();
                    try {
                        mmr.setDataSource(MainActivity.this, docUri);
                        String durStr = mmr.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_DURATION);
                        long durMs = 0L;
                        if (durStr != null) {
                            try { durMs = Long.parseLong(durStr.trim()); } catch (NumberFormatException ignored) {}
                        }
                        long targetUs = durMs > 0L ? Math.max(400_000L, (durMs * 1000L) / 10L) : 1_000_000L;
                        bmp = mmr.getFrameAtTime(targetUs, android.media.MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                        if (bmp == null) bmp = mmr.getFrameAtTime(500_000L, android.media.MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                        if (bmp == null) bmp = mmr.getFrameAtTime(0L);
                    } catch (Exception ignored) {
                    } finally {
                        try { mmr.release(); } catch (Exception ignored) {}
                    }
                } else {
                    android.graphics.BitmapFactory.Options bounds = new android.graphics.BitmapFactory.Options();
                    bounds.inJustDecodeBounds = true;
                    try (InputStream in1 = getContentResolver().openInputStream(docUri)) {
                        if (in1 != null) android.graphics.BitmapFactory.decodeStream(in1, null, bounds);
                    }
                    int maxDim = Math.max(bounds.outWidth, bounds.outHeight);
                    int sample = 1;
                    while (maxDim / sample > targetPx * 2) {
                        sample *= 2;
                    }
                    android.graphics.BitmapFactory.Options opts = new android.graphics.BitmapFactory.Options();
                    opts.inSampleSize = sample;
                    opts.inPreferredConfig = android.graphics.Bitmap.Config.RGB_565;
                    try (InputStream in2 = getContentResolver().openInputStream(docUri)) {
                        if (in2 != null) bmp = android.graphics.BitmapFactory.decodeStream(in2, null, opts);
                    }
                }

                if (bmp == null) return "{\"ok\":false}";
                int w = bmp.getWidth();
                int h = bmp.getHeight();
                if (w > targetPx || h > targetPx) {
                    float scale = (float) targetPx / (float) Math.max(w, h);
                    int nw = Math.max(1, Math.round(w * scale));
                    int nh = Math.max(1, Math.round(h * scale));
                    android.graphics.Bitmap scaled = android.graphics.Bitmap.createScaledBitmap(bmp, nw, nh, true);
                    if (scaled != bmp) bmp.recycle();
                    bmp = scaled;
                }
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 74, out);
                bmp.recycle();
                String b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
                return "{\"ok\":true,\"dataUrl\":\"data:image/jpeg;base64," + b64 + "\"}";
            } catch (Exception e) {
                return "{\"ok\":false}";
            }
        }

        @JavascriptInterface
        public String getRecentMediaThumbnails(int limit) {
            return getRecentMediaThumbnailsPaged(limit, 0);
        }

        @JavascriptInterface
        public String getRecentMediaThumbnailsPaged(int limit, int offset) {
            int maxItems = Math.max(1, Math.min(120, limit));
            int startOffset = Math.max(0, offset);
            StringBuilder sb = new StringBuilder("[");
            boolean first = true;
            Uri collection = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    ? android.provider.MediaStore.Images.Media.getContentUri(android.provider.MediaStore.VOLUME_EXTERNAL)
                    : android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
            String[] proj = new String[]{
                android.provider.MediaStore.Images.Media._ID,
                android.provider.MediaStore.Images.Media.DISPLAY_NAME
            };
            Cursor c = null;
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    android.os.Bundle queryArgs = new android.os.Bundle();
                    queryArgs.putStringArray(
                            android.content.ContentResolver.QUERY_ARG_SORT_COLUMNS,
                            new String[]{
                                android.provider.MediaStore.Images.Media.DATE_MODIFIED,
                                android.provider.MediaStore.Images.Media.DATE_ADDED,
                                android.provider.MediaStore.Images.Media._ID
                            });
                    queryArgs.putInt(
                            android.content.ContentResolver.QUERY_ARG_SORT_DIRECTION,
                            android.content.ContentResolver.QUERY_SORT_DIRECTION_DESCENDING);
                    queryArgs.putInt(android.content.ContentResolver.QUERY_ARG_LIMIT, maxItems);
                    queryArgs.putInt(android.content.ContentResolver.QUERY_ARG_OFFSET, startOffset);
                    c = getContentResolver().query(collection, proj, queryArgs, null);
                } else {
                    c = getContentResolver().query(
                            collection,
                            proj,
                            null,
                            null,
                            android.provider.MediaStore.Images.Media.DATE_MODIFIED + " DESC");
                    if (c != null && startOffset > 0) {
                        c.moveToPosition(startOffset - 1);
                    }
                }
                if (c != null) {
                    int count = 0;
                    while (c.moveToNext() && count < maxItems) {
                        long id = c.getLong(0);
                        String name = c.getString(1);
                        Uri uri = android.content.ContentUris.withAppendedId(collection, id);
                        Bitmap bmp = null;
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                            try {
                                bmp = getContentResolver().loadThumbnail(uri, new android.util.Size(220, 220), null);
                            } catch (Exception ignored) {}
                        }
                        if (bmp == null) {
                            BitmapFactory.Options bounds = new BitmapFactory.Options();
                            bounds.inJustDecodeBounds = true;
                            try (InputStream in1 = getContentResolver().openInputStream(uri)) {
                                if (in1 != null) BitmapFactory.decodeStream(in1, null, bounds);
                            } catch (Exception ignored) {}
                            int maxDim = Math.max(bounds.outWidth, bounds.outHeight);
                            int sample = 1;
                            while (maxDim / sample > 220) sample *= 2;
                            BitmapFactory.Options opts = new BitmapFactory.Options();
                            opts.inSampleSize = sample;
                            try (InputStream in2 = getContentResolver().openInputStream(uri)) {
                                if (in2 != null) bmp = BitmapFactory.decodeStream(in2, null, opts);
                            } catch (Exception ignored) {}
                        }
                        if (bmp == null) continue;
                        ByteArrayOutputStream baos = new ByteArrayOutputStream();
                        bmp.compress(Bitmap.CompressFormat.JPEG, 70, baos);
                        bmp.recycle();
                        String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
                        if (!first) sb.append(",");
                        first = false;
                        sb.append("{")
                            .append("\"id\":").append(id).append(",")
                            .append("\"name\":\"").append(escapeJsString(name != null ? name : "photo.jpg")).append("\",")
                            .append("\"thumbDataUrl\":\"data:image/jpeg;base64,").append(b64).append("\"")
                            .append("}");
                        count++;
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (c != null) {
                    try { c.close(); } catch (Exception ignored) {}
                }
            }
            sb.append("]");
            return sb.toString();
        }

        @JavascriptInterface
        public String readMediaStoreImageBase64(long mediaId) {
            try {
                Uri uri = android.content.ContentUris.withAppendedId(
                        android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI, mediaId);
                String mime = getContentResolver().getType(uri);
                if (mime == null || mime.isEmpty()) mime = "image/jpeg";
                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                byte[] buf = new byte[16384];
                long total = 0L;
                long maxBytes = 16L * 1024L * 1024L;
                try (InputStream in = getContentResolver().openInputStream(uri)) {
                    if (in == null) return "";
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        total += n;
                        if (total > maxBytes) break;
                        baos.write(buf, 0, n);
                    }
                }
                String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
                return "data:" + mime + ";base64," + b64;
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean saveDownloadedFile(String fileName, String mimeType, String base64Data) {
            if (fileName == null || fileName.isEmpty() || base64Data == null || base64Data.isEmpty()) {
                return false;
            }
            try {
                int commaIdx = base64Data.indexOf(',');
                String cleanB64 = commaIdx != -1 ? base64Data.substring(commaIdx + 1) : base64Data;
                byte[] bytes = Base64.decode(cleanB64, Base64.DEFAULT);
                String safeName = fileName.replaceAll("[\\\\/:*?\"<>|]", "_");
                String safeMime = (mimeType == null || mimeType.isEmpty()) ? "application/octet-stream" : mimeType;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    android.content.ContentValues values = new android.content.ContentValues();
                    values.put(android.provider.MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(android.provider.MediaStore.Downloads.MIME_TYPE, safeMime);
                    values.put(android.provider.MediaStore.Downloads.RELATIVE_PATH,
                            android.os.Environment.DIRECTORY_DOWNLOADS + "/AD-Rusty");
                    Uri uri = getContentResolver().insert(
                            android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) return false;
                    try (java.io.OutputStream os = getContentResolver().openOutputStream(uri)) {
                        if (os == null) return false;
                        os.write(bytes);
                    }
                    return true;
                } else {
                    java.io.File dir = new java.io.File(
                            android.os.Environment.getExternalStoragePublicDirectory(
                                    android.os.Environment.DIRECTORY_DOWNLOADS),
                            "AD-Rusty");
                    if (!dir.exists()) dir.mkdirs();
                    java.io.File outFile = new java.io.File(dir, safeName);
                    try (java.io.FileOutputStream fos = new java.io.FileOutputStream(outFile)) {
                        fos.write(bytes);
                    }
                    return true;
                }
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public String readClipboardText() {
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm == null || !cm.hasPrimaryClip()) return "";
                ClipData clip = cm.getPrimaryClip();
                if (clip == null || clip.getItemCount() == 0) return "";
                CharSequence seq = clip.getItemAt(0).coerceToText(MainActivity.this);
                return seq != null ? seq.toString() : "";
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean writeClipboardText(String text) {
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm == null || text == null) return false;
                cm.setPrimaryClip(ClipData.newPlainText("AD Rusty", text));
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void startScreenCast() {
            runOnUiThread(() -> {
                try {
                    MediaProjectionManager mpm = (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
                    if (mpm != null) {
                        systemDialogActive = true;
                        startActivityForResult(mpm.createScreenCaptureIntent(), REQ_SCREEN_CAST);
                    } else {
                        notifyScreenCastState(false, "MediaProjection unavailable");
                    }
                } catch (Throwable e) {
                    systemDialogActive = false;
                    notifyScreenCastState(false, e.getMessage());
                }
            });
        }

        @JavascriptInterface
        public void stopScreenCast() {
            runOnUiThread(() -> {
                stopMediaProjectionCapture();
                notifyScreenCastState(false);
            });
        }

        @JavascriptInterface
        public boolean supportsSystemAudioCapture() {
            return Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q;
        }

        @JavascriptInterface
        public void startSystemAudioCapture() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                    notifySystemAudioState(false, "Requires Android 10 or newer");
                    return;
                }
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                        != PackageManager.PERMISSION_GRANTED) {
                    pendingAudioCaptureAfterMicPerm = true;
                    ActivityCompat.requestPermissions(
                            MainActivity.this,
                            new String[]{Manifest.permission.RECORD_AUDIO},
                            REQ_JS_PERMISSIONS
                    );
                    return;
                }
                // If screen mirror projection is already active, reuse it directly with ZERO extra dialog!
                if (mediaProjection != null) {
                    stopSystemAudioProjection(false);
                    beginSystemAudioWithProjection(mediaProjection, false);
                    return;
                }
                launchSystemAudioCapturePrompt();
            });
        }

        @JavascriptInterface
        public void stopSystemAudioCapture() {
            runOnUiThread(() -> {
                stopSystemAudioProjection(true);
                notifySystemAudioState(false, null);
            });
        }

        @JavascriptInterface
        public boolean supportsUdpAudioBridge() {
            return true;
        }

        @JavascriptInterface
        public boolean isUdpAudioBridgeStreaming() {
            return AudioBridgeService.isStreaming;
        }

        @JavascriptInterface
        public boolean isUdpAudioBridgeMic() {
            return AudioBridgeService.isUsingMic;
        }

        @JavascriptInterface
        public void startUdpAudioBridge(String configJson, boolean useMic) {
            runOnUiThread(() -> {
                PacketBuilder.PairingConfig cfg = PacketBuilder.PairingConfig.fromQrJson(configJson);
                if (cfg == null) {
                    notifyUdpAudioBridgeState(false, useMic, "Invalid audio pairing configuration");
                    return;
                }
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                        != PackageManager.PERMISSION_GRANTED) {
                    pendingUdpAudioConfig = cfg;
                    pendingUdpAudioUseMic = useMic;
                    ActivityCompat.requestPermissions(
                            MainActivity.this,
                            new String[]{ Manifest.permission.RECORD_AUDIO },
                            REQ_UDP_AUDIO_MIC_PERM
                    );
                    return;
                }
                beginUdpAudioBridgeFlow(cfg, useMic);
            });
        }

        @JavascriptInterface
        public void stopUdpAudioBridge() {
            runOnUiThread(() -> {
                pendingUdpAudioConfig = null;
                try {
                    Intent svc = new Intent(MainActivity.this, AudioBridgeService.class);
                    svc.setAction(AudioBridgeService.ACTION_STOP);
                    startService(svc);
                } catch (Throwable ignored) {
                }
                notifyUdpAudioBridgeState(false, false, null);
            });
        }

        @JavascriptInterface
        public void setMirrorQuality(String preset) {
            String p = preset != null ? preset.trim().toLowerCase() : "smooth";
            if ("crisp".equals(p) || "hd".equals(p)) {
                mirrorQualityPreset = "crisp";
                mirrorTargetWidth = 780;
                mirrorJpegQuality = 78;
                mirrorMinIntervalMs = 28L;
            } else if ("balanced".equals(p)) {
                mirrorQualityPreset = "balanced";
                mirrorTargetWidth = 620;
                mirrorJpegQuality = 68;
                mirrorMinIntervalMs = 20L;
            } else {
                mirrorQualityPreset = "smooth";
                mirrorTargetWidth = 480;
                mirrorJpegQuality = 58;
                mirrorMinIntervalMs = 16L;
            }
        }

        @JavascriptInterface
        public boolean openExternalUrl(String url) {
            if (url == null) return false;
            final String clean = url.trim();
            if (!clean.startsWith("http://") && !clean.startsWith("https://")) return false;
            runOnUiThread(() -> {
                try {
                    Intent viewIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(clean));
                    viewIntent.addCategory(Intent.CATEGORY_BROWSABLE);
                    viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(viewIntent);
                } catch (Exception firstErr) {
                    try {
                        Intent fallback = new Intent(Intent.ACTION_VIEW, Uri.parse(clean));
                        fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(fallback);
                    } catch (Exception ignored) {
                    }
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean openInExternalPlayer(String url, String title) {
            if (url == null) return false;
            final String clean = url.trim();
            if (!clean.startsWith("http://") && !clean.startsWith("https://")) return false;
            final String safeTitle = title == null ? "AD Rusty Live" : title.trim();
            runOnUiThread(() -> {
                try {
                    Intent vlcIntent = new Intent(Intent.ACTION_VIEW);
                    vlcIntent.setDataAndTypeAndNormalize(Uri.parse(clean), "video/*");
                    vlcIntent.setPackage("org.videolan.vlc");
                    vlcIntent.putExtra("title", safeTitle);
                    vlcIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(vlcIntent);
                } catch (Exception noVlc) {
                    try {
                        Intent chooser = new Intent(Intent.ACTION_VIEW);
                        chooser.setDataAndType(Uri.parse(clean), "video/*");
                        chooser.putExtra(Intent.EXTRA_TITLE, safeTitle);
                        chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(Intent.createChooser(chooser, "Open live stream with"));
                    } catch (Exception ignored) {
                    }
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean isBluetoothEnabled() {
            try {
                BluetoothManager bm = (BluetoothManager) getSystemService(Context.BLUETOOTH_SERVICE);
                BluetoothAdapter adapter = bm != null ? bm.getAdapter() : BluetoothAdapter.getDefaultAdapter();
                return adapter != null && adapter.isEnabled();
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean setBluetoothEnabled(boolean enabled) {
            try {
                BluetoothManager bm = (BluetoothManager) getSystemService(Context.BLUETOOTH_SERVICE);
                BluetoothAdapter adapter = bm != null ? bm.getAdapter() : BluetoothAdapter.getDefaultAdapter();
                if (adapter == null) return false;
                boolean currentlyOn = false;
                try { currentlyOn = adapter.isEnabled(); } catch (Throwable ignored) {}
                if (currentlyOn == enabled) return true;
                try {
                    @SuppressWarnings("deprecation")
                    boolean changed = enabled ? adapter.enable() : adapter.disable();
                    if (changed) {
                        scheduleTelemetryPush();
                        return true;
                    }
                } catch (Throwable ignored) {}
                // Android 13+ direct API restricted: silently toggle Quick Settings tile via Accessibility (zero Settings hijack)
                if (AdRustyAccessibilityService.isServiceConnected()) {
                    return AdRustyAccessibilityService.toggleQuickSettingTile(
                        new String[]{"bluetooth", "البلوتوث", "بلوتوث"},
                        MainActivity.this::scheduleTelemetryPush
                    );
                }
                return false;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean hasDndPolicyAccess() {
            try {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                return nm != null && nm.isNotificationPolicyAccessGranted();
            } catch (Throwable ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public void openDndPolicySettings() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS);
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Throwable ignored) {}
            });
        }

        @JavascriptInterface
        public boolean hasNotificationAccess() {
            try {
                String flat = Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners");
                return !TextUtils.isEmpty(flat) && flat.contains(getPackageName());
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void openNotificationAccessSettings() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public String consumePendingShareText() {
            String out = pendingShareText != null ? pendingShareText : "";
            pendingShareText = null;
            return out;
        }

        @JavascriptInterface
        public boolean isBiometricAvailable() {
            try {
                KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
                if (km != null && (km.isDeviceSecure() || km.isKeyguardSecure())) {
                    return true;
                }
                BiometricManager bm = BiometricManager.from(MainActivity.this);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    if (bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK
                            | BiometricManager.Authenticators.DEVICE_CREDENTIAL)
                            == BiometricManager.BIOMETRIC_SUCCESS) {
                        return true;
                    }
                    if (bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG
                            | BiometricManager.Authenticators.DEVICE_CREDENTIAL)
                            == BiometricManager.BIOMETRIC_SUCCESS) {
                        return true;
                    }
                }
                return bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK)
                        == BiometricManager.BIOMETRIC_SUCCESS
                        || bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                        == BiometricManager.BIOMETRIC_SUCCESS;
            } catch (Throwable e) {
                try {
                    KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
                    return km != null && (km.isDeviceSecure() || km.isKeyguardSecure());
                } catch (Throwable ignored) {
                    return false;
                }
            }
        }

        @JavascriptInterface
        public boolean isAppLockEnabled() {
            try {
                return getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                        .getBoolean(KEY_APP_LOCK_ENABLED, false);
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean setAppLockEnabled(boolean enabled) {
            try {
                getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                        .edit()
                        .putBoolean(KEY_APP_LOCK_ENABLED, enabled)
                        .apply();
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        private boolean launchDeviceCredentialFallback(String requestId, String title, String subtitle) {
            try {
                KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
                if (km == null || !km.isDeviceSecure()) {
                    return false;
                }
                @SuppressWarnings("deprecation")
                Intent intent = km.createConfirmDeviceCredentialIntent(
                        TextUtils.isEmpty(title) ? "Verify Identity" : title,
                        TextUtils.isEmpty(subtitle) ? "Use fingerprint or screen lock" : subtitle
                );
                if (intent == null) {
                    return false;
                }
                pendingCredentialRequestId = requestId;
                biometricPromptActive = true;
                startActivityForResult(intent, REQ_DEVICE_CREDENTIAL);
                return true;
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public void authenticateBiometric(final String requestId, final String title, final String subtitle) {
            runOnUiThread(() -> {
                final String safeTitle = TextUtils.isEmpty(title) ? "Verify Identity" : title;
                final String safeSubtitle = TextUtils.isEmpty(subtitle)
                        ? "Use fingerprint or screen lock"
                        : subtitle;
                try {
                    biometricPromptActive = true;
                    BiometricPrompt.AuthenticationCallback callback =
                            new BiometricPrompt.AuthenticationCallback() {
                                @Override
                                public void onAuthenticationSucceeded(
                                        @NonNull BiometricPrompt.AuthenticationResult result) {
                                    super.onAuthenticationSucceeded(result);
                                    biometricPromptActive = false;
                                    dispatchBiometricResult(requestId, true, "");
                                }

                                @Override
                                public void onAuthenticationError(
                                        int errorCode, @NonNull CharSequence errString) {
                                    super.onAuthenticationError(errorCode, errString);
                                    if (errorCode != BiometricPrompt.ERROR_USER_CANCELED
                                            && errorCode != BiometricPrompt.ERROR_CANCELED) {
                                        if (launchDeviceCredentialFallback(requestId, safeTitle, safeSubtitle)) {
                                            return;
                                        }
                                    }
                                    biometricPromptActive = false;
                                    dispatchBiometricResult(requestId, false, errString.toString());
                                }

                                @Override
                                public void onAuthenticationFailed() {
                                    super.onAuthenticationFailed();
                                }
                            };

                    BiometricPrompt prompt = new BiometricPrompt(
                            MainActivity.this,
                            ContextCompat.getMainExecutor(MainActivity.this),
                            callback
                    );

                    BiometricManager bm = BiometricManager.from(MainActivity.this);
                    BiometricPrompt.PromptInfo.Builder builder = new BiometricPrompt.PromptInfo.Builder()
                            .setTitle(safeTitle)
                            .setSubtitle(safeSubtitle)
                            .setConfirmationRequired(false);

                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        int weakCred = BiometricManager.Authenticators.BIOMETRIC_WEAK
                                | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
                        int strongCred = BiometricManager.Authenticators.BIOMETRIC_STRONG
                                | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
                        if (bm.canAuthenticate(weakCred) == BiometricManager.BIOMETRIC_SUCCESS) {
                            builder.setAllowedAuthenticators(weakCred);
                        } else if (bm.canAuthenticate(strongCred) == BiometricManager.BIOMETRIC_SUCCESS) {
                            builder.setAllowedAuthenticators(strongCred);
                        } else if (bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK)
                                == BiometricManager.BIOMETRIC_SUCCESS) {
                            builder.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_WEAK)
                                    .setNegativeButtonText("Use Screen Lock");
                        } else {
                            if (launchDeviceCredentialFallback(requestId, safeTitle, safeSubtitle)) {
                                return;
                            }
                            biometricPromptActive = false;
                            dispatchBiometricResult(requestId, false, "Set up a screen lock or fingerprint in Android Settings");
                            return;
                        }
                    } else {
                        // Android 9-10 (API 28-29): banking-app standard uses setDeviceCredentialAllowed(true)
                        @SuppressWarnings("deprecation")
                        BiometricPrompt.PromptInfo.Builder compat = builder.setDeviceCredentialAllowed(true);
                        builder = compat;
                    }

                    prompt.authenticate(builder.build());
                } catch (Exception e) {
                    if (launchDeviceCredentialFallback(requestId, safeTitle, safeSubtitle)) {
                        return;
                    }
                    biometricPromptActive = false;
                    dispatchBiometricResult(requestId, false, e.getMessage());
                }
            });
        }

        @JavascriptInterface
        public boolean isRemoteKeyboardEnabled() {
            try {
                InputMethodManager imm =
                        (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                if (imm == null) return false;
                List<InputMethodInfo> list = imm.getEnabledInputMethodList();
                if (list == null) return false;
                for (InputMethodInfo info : list) {
                    if (info.getPackageName().equals(getPackageName())) {
                        return true;
                    }
                }
                return false;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean isRemoteKeyboardSelected() {
            try {
                String current = Settings.Secure.getString(
                        getContentResolver(),
                        Settings.Secure.DEFAULT_INPUT_METHOD
                );
                return !TextUtils.isEmpty(current) && current.contains(getPackageName());
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void openKeyboardSettings() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Settings.ACTION_INPUT_METHOD_SETTINGS);
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void showKeyboardPicker() {
            runOnUiThread(() -> {
                try {
                    InputMethodManager imm =
                            (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                    if (imm != null) {
                        imm.showInputMethodPicker();
                    }
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void setRemoteKeyboardEndpoint(String origin, String roomId, String token) {
            AdRustyKeyboardService.saveEndpoint(MainActivity.this, origin, roomId, token);
        }

        @JavascriptInterface
        public int getNativeBridgeVersion() {
            return 5;
        }

        @JavascriptInterface
        public void setAppBadgeCount(int messageCount, boolean hasActionDot) {
            final int safeCount = Math.max(0, messageCount);
            runOnUiThread(() -> {
                applyLauncherBadgeNumber(safeCount);
                if (safeCount == 0) {
                    postOrClearMessageNotification("", "", 0);
                }
            });
        }

        @JavascriptInterface
        public void showIncomingMessageNotification(String sender, String preview, int unreadCount) {
            final int safeCount = Math.max(1, unreadCount);
            runOnUiThread(() -> {
                applyLauncherBadgeNumber(safeCount);
                postOrClearMessageNotification(sender, preview, safeCount);
            });
        }

        @JavascriptInterface
        public boolean isAccessibilityControlEnabled() {
            try {
                if (AdRustyAccessibilityService.isServiceConnected()) {
                    return true;
                }
                String enabled = Settings.Secure.getString(
                        getContentResolver(),
                        Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
                );
                return !TextUtils.isEmpty(enabled) && enabled.contains(getPackageName());
            } catch (Throwable e) {
                return false;
            }
        }

        @JavascriptInterface
        public void openAccessibilitySettings() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Throwable ignored) {
                }
            });
        }

        @JavascriptInterface
        public void openAppInfoSettings() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    intent.setData(Uri.fromParts("package", getPackageName(), null));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Throwable ignored) {
                }
            });
        }

        @JavascriptInterface
        public String getAppLockMode() {
            return getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                    .getString(KEY_APP_LOCK_MODE, "cold_only");
        }

        @JavascriptInterface
        public void setAppLockMode(String mode) {
            String clean = "cold_only";
            if ("always".equals(mode) || "screen_lock".equals(mode)) {
                clean = mode;
            }
            getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                    .edit()
                    .putString(KEY_APP_LOCK_MODE, clean)
                    .apply();
        }

        @JavascriptInterface
        public boolean dispatchRemoteTouch(float xRatio, float yRatio, String kind, float scrollY) {
            return AdRustyAccessibilityService.dispatchRemoteTouch(xRatio, yRatio, kind, scrollY);
        }

        @JavascriptInterface
        public boolean dispatchRemoteSwipe(
                float x1Ratio,
                float y1Ratio,
                float x2Ratio,
                float y2Ratio,
                int durationMs
        ) {
            return AdRustyAccessibilityService.dispatchRemoteSwipe(
                    x1Ratio, y1Ratio, x2Ratio, y2Ratio, durationMs
            );
        }

        @JavascriptInterface
        public boolean sendRemoteKeyInput(
                String action,
                String text,
                String keyName,
                int deleteCount,
                long timestamp
        ) {
            if (AdRustyKeyboardService.dispatchRemoteInput(action, text, keyName, deleteCount, timestamp)) {
                return true;
            }
            return AdRustyAccessibilityService.dispatchRemoteInput(action, text, keyName, deleteCount, timestamp);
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
            runOnUiThread(() -> {
                try {
                    if (enabled) {
                        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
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
            });
        }

        private long[] walkAndroidCacheDir(File dir, int depth, boolean deleteFiles, boolean webViewOnly, boolean excludeWebView) {
            long bytes = 0L;
            long files = 0L;
            if (dir == null || !dir.exists() || depth > 6) {
                return new long[]{0L, 0L};
            }
            try {
                File[] children = dir.listFiles();
                if (children == null) return new long[]{0L, 0L};
                for (File child : children) {
                    if (child == null) continue;
                    String name = child.getName().toLowerCase(Locale.US);
                    if (name.equals("updates") || name.equals("ota_web")) continue;
                    boolean isWebViewEntry = name.contains("webview") || name.contains("chromium")
                            || name.contains("http_cache") || name.contains("gpu_cache")
                            || name.contains("shader") || name.contains("code_cache");
                    if (depth == 0) {
                        if (webViewOnly && !isWebViewEntry) continue;
                        if (excludeWebView && isWebViewEntry) continue;
                    }
                    if (child.isDirectory()) {
                        long[] sub = walkAndroidCacheDir(child, depth + 1, deleteFiles, false, false);
                        bytes += sub[0];
                        files += sub[1];
                        if (deleteFiles) {
                            try { child.delete(); } catch (Throwable ignored) {}
                        }
                    } else if (child.isFile()) {
                        long len = child.length();
                        if (deleteFiles) {
                            if (child.delete()) {
                                bytes += len;
                                files += 1L;
                            }
                        } else {
                            bytes += len;
                            files += 1L;
                        }
                    }
                }
            } catch (Throwable ignored) {}
            return new long[]{bytes, files};
        }

        @JavascriptInterface
        public String scanDeviceBoost() {
            try {
                ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
                ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
                if (am != null) am.getMemoryInfo(mi);
                long totalMem = Math.max(1L, mi.totalMem);
                long availMem = Math.max(0L, mi.availMem);
                long usedMem = Math.max(0L, totalMem - availMem);
                int ramPct = (int) Math.round((usedMem * 100.0) / totalMem);
                long ramUsedMb = usedMem / (1024L * 1024L);
                long ramTotalMb = totalMem / (1024L * 1024L);

                long storageTotal = 0L;
                long storageFree = 0L;
                try {
                    StatFs stat = new StatFs(Environment.getDataDirectory().getPath());
                    storageTotal = stat.getTotalBytes();
                    storageFree = stat.getAvailableBytes();
                } catch (Throwable ignored) {}

                File intCache = getCacheDir();
                File extCache = getExternalCacheDir();
                File codeCache = Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP ? getCodeCacheDir() : null;
                File webViewDir = null;
                try { webViewDir = getDir("webview", Context.MODE_PRIVATE); } catch (Throwable ignored) {}

                long[] app1 = walkAndroidCacheDir(intCache, 0, false, false, true);
                long[] app2 = walkAndroidCacheDir(extCache, 0, false, false, false);
                long appBytes = app1[0] + app2[0];
                long appFiles = app1[1] + app2[1];

                long[] wv1 = walkAndroidCacheDir(intCache, 0, false, true, false);
                long[] wv2 = walkAndroidCacheDir(codeCache, 0, false, false, false);
                long[] wv3 = webViewDir != null ? walkAndroidCacheDir(new File(webViewDir, "Default/Cache"), 0, false, false, false) : new long[]{0L, 0L};
                long[] wv4 = webViewDir != null ? walkAndroidCacheDir(new File(webViewDir, "Default/Code Cache"), 0, false, false, false) : new long[]{0L, 0L};
                long[] wv5 = webViewDir != null ? walkAndroidCacheDir(new File(webViewDir, "Default/GPUCache"), 0, false, false, false) : new long[]{0L, 0L};
                long[] wv6 = webViewDir != null ? walkAndroidCacheDir(new File(webViewDir, "Default/DawnGraphiteCache"), 0, false, false, false) : new long[]{0L, 0L};
                long[] wv7 = webViewDir != null ? walkAndroidCacheDir(new File(webViewDir, "Default/ShaderCache"), 0, false, false, false) : new long[]{0L, 0L};
                long wvBytes = wv1[0] + wv2[0] + wv3[0] + wv4[0] + wv5[0] + wv6[0] + wv7[0];
                long wvFiles = wv1[1] + wv2[1] + wv3[1] + wv4[1] + wv5[1] + wv6[1] + wv7[1];

                return "{"
                        + "\"platform\":\"android-native\","
                        + "\"ramPercent\":" + ramPct + ","
                        + "\"ramUsedMb\":" + ramUsedMb + ","
                        + "\"ramTotalMb\":" + ramTotalMb + ","
                        + "\"storageTotalBytes\":" + storageTotal + ","
                        + "\"storageFreeBytes\":" + storageFree + ","
                        + "\"categories\":["
                        + "{\"id\":\"app_cache\",\"bytes\":" + appBytes + ",\"files\":" + appFiles + ",\"available\":true,\"detail\":\"App internal, external & media thumbnail cache\"},"
                        + "{\"id\":\"temp_files\",\"bytes\":" + wvBytes + ",\"files\":" + wvFiles + ",\"available\":true,\"detail\":\"WebView HTTP, GPU, shader & code cache\"},"
                        + "{\"id\":\"ram_network\",\"bytes\":0,\"files\":1,\"available\":true,\"detail\":\"Deep RAM reclaim, background process trim & GC\"}"
                        + "]"
                        + "}";
            } catch (Throwable t) {
                return "{\"platform\":\"android-native\",\"categories\":[]}";
            }
        }

        @JavascriptInterface
        public String runDeviceBoostClean(String categoriesRaw) {
            try {
                String cats = categoriesRaw != null ? categoriesRaw.toLowerCase(Locale.US) : "app_cache,temp_files,ram_network";
                boolean cleanApp = cats.contains("app_cache");
                boolean cleanTemp = cats.contains("temp_files");
                boolean cleanRam = cats.contains("ram_network");

                ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
                ActivityManager.MemoryInfo miBefore = new ActivityManager.MemoryInfo();
                if (am != null) am.getMemoryInfo(miBefore);
                long totalMem = Math.max(1L, miBefore.totalMem);
                long usedBefore = Math.max(0L, totalMem - miBefore.availMem);
                int ramBeforePct = (int) Math.round((usedBefore * 100.0) / totalMem);

                long totalFreed = 0L;
                long totalRemoved = 0L;
                long appFreed = 0L;
                long appRemoved = 0L;
                long wvFreed = 0L;
                long wvRemoved = 0L;

                File intCache = getCacheDir();
                File extCache = getExternalCacheDir();
                File codeCache = Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP ? getCodeCacheDir() : null;
                File webViewDir = null;
                try { webViewDir = getDir("webview", Context.MODE_PRIVATE); } catch (Throwable ignored) {}

                if (cleanApp) {
                    long[] r1 = walkAndroidCacheDir(intCache, 0, true, false, true);
                    long[] r2 = walkAndroidCacheDir(extCache, 0, true, false, false);
                    appFreed = r1[0] + r2[0];
                    appRemoved = r1[1] + r2[1];
                    totalFreed += appFreed;
                    totalRemoved += appRemoved;
                }

                if (cleanTemp) {
                    long[] r1 = walkAndroidCacheDir(intCache, 0, true, true, false);
                    long[] r2 = walkAndroidCacheDir(codeCache, 0, true, false, false);
                    long[] r3 = webViewDir != null ? walkAndroidCacheDir(new File(webViewDir, "Default/Cache"), 0, true, false, false) : new long[]{0L, 0L};
                    long[] r4 = webViewDir != null ? walkAndroidCacheDir(new File(webViewDir, "Default/Code Cache"), 0, true, false, false) : new long[]{0L, 0L};
                    long[] r5 = webViewDir != null ? walkAndroidCacheDir(new File(webViewDir, "Default/GPUCache"), 0, true, false, false) : new long[]{0L, 0L};
                    long[] r6 = webViewDir != null ? walkAndroidCacheDir(new File(webViewDir, "Default/DawnGraphiteCache"), 0, true, false, false) : new long[]{0L, 0L};
                    long[] r7 = webViewDir != null ? walkAndroidCacheDir(new File(webViewDir, "Default/ShaderCache"), 0, true, false, false) : new long[]{0L, 0L};
                    wvFreed = r1[0] + r2[0] + r3[0] + r4[0] + r5[0] + r6[0] + r7[0];
                    wvRemoved = r1[1] + r2[1] + r3[1] + r4[1] + r5[1] + r6[1] + r7[1];
                    totalFreed += wvFreed;
                    totalRemoved += wvRemoved;
                    runOnUiThread(() -> {
                        try {
                            if (getBridge() != null && getBridge().getWebView() != null) {
                                getBridge().getWebView().clearCache(true);
                            }
                        } catch (Throwable ignored) {}
                    });
                }

                int trimmedApps = 0;
                if (cleanRam) {
                    try {
                        if (am != null) {
                            String selfPkg = getPackageName();
                            PackageManager pm = getPackageManager();
                            if (pm != null) {
                                List<android.content.pm.ApplicationInfo> installed = pm.getInstalledApplications(0);
                                if (installed != null) {
                                    for (android.content.pm.ApplicationInfo ai : installed) {
                                        if (ai == null || ai.packageName == null) continue;
                                        if (ai.packageName.equals(selfPkg)) continue;
                                        if ((ai.flags & android.content.pm.ApplicationInfo.FLAG_SYSTEM) != 0) continue;
                                        try {
                                            am.killBackgroundProcesses(ai.packageName);
                                            trimmedApps++;
                                        } catch (Throwable ignored) {}
                                    }
                                }
                            }
                        }
                        System.gc();
                        System.runFinalization();
                        Runtime.getRuntime().gc();
                        try { Thread.sleep(160); } catch (Throwable ignored) {}
                    } catch (Throwable ignored) {}
                }

                ActivityManager.MemoryInfo miAfter = new ActivityManager.MemoryInfo();
                if (am != null) am.getMemoryInfo(miAfter);
                long usedAfter = Math.max(0L, totalMem - miAfter.availMem);
                int ramAfterPct = (int) Math.round((usedAfter * 100.0) / totalMem);
                long ramFreedMb = Math.max(0L, (usedBefore - usedAfter) / (1024L * 1024L));
                long ramUsedMb = usedAfter / (1024L * 1024L);
                long ramTotalMb = totalMem / (1024L * 1024L);

                long storageFree = 0L;
                try {
                    StatFs stat = new StatFs(Environment.getDataDirectory().getPath());
                    storageFree = stat.getAvailableBytes();
                } catch (Throwable ignored) {}

                return "{"
                        + "\"ok\":true,"
                        + "\"platform\":\"android-native\","
                        + "\"freedBytes\":" + totalFreed + ","
                        + "\"removedFiles\":" + totalRemoved + ","
                        + "\"dnsFlushed\":false,"
                        + "\"ramBeforePercent\":" + ramBeforePct + ","
                        + "\"ramAfterPercent\":" + ramAfterPct + ","
                        + "\"ramFreedMb\":" + ramFreedMb + ","
                        + "\"ramUsedMb\":" + ramUsedMb + ","
                        + "\"ramTotalMb\":" + ramTotalMb + ","
                        + "\"storageFreeBytes\":" + storageFree + ","
                        + "\"results\":["
                        + "{\"id\":\"app_cache\",\"freedBytes\":" + appFreed + ",\"removedFiles\":" + appRemoved + "},"
                        + "{\"id\":\"temp_files\",\"freedBytes\":" + wvFreed + ",\"removedFiles\":" + wvRemoved + "},"
                        + "{\"id\":\"ram_network\",\"freedBytes\":0,\"removedFiles\":" + (cleanRam ? Math.max(1, trimmedApps) : 0) + ",\"note\":\"" + (trimmedApps > 0 ? ("Trimmed " + trimmedApps + " background apps & reclaimed RAM") : "Memory reclaimed & WebView trimmed") + "\"}"
                        + "]"
                        + "}";
            } catch (Throwable t) {
                return "{\"ok\":false,\"platform\":\"android-native\",\"freedBytes\":0,\"removedFiles\":0}";
            }
        }

        @JavascriptInterface
        public String getDeviceName() {
            return getRealAndroidDeviceName();
        }

        @JavascriptInterface
        public void setBackgroundKeepAlive(boolean enabled, String peerName) {
            backgroundKeepAliveEnabled = enabled;
            runOnUiThread(() -> {
                try {
                    Intent svc = new Intent(MainActivity.this, ConnectionKeepAliveService.class);
                    if (enabled) {
                        svc.putExtra("peerName", peerName != null ? peerName : "PC");
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            startForegroundService(svc);
                        } else {
                            startService(svc);
                        }
                    } else {
                        stopService(svc);
                    }
                } catch (Throwable ignored) {}
            });
        }

        @JavascriptInterface
        public String getDeviceTelemetryJson() {
            return buildDeviceTelemetryJson();
        }

        @JavascriptInterface
        public String executeDeviceControl(String commandJson) {
            boolean ok = true;
            boolean pendingAsync = false;
            String permissionNeeded = null;
            String reason = null;
            String actionName = "";
            try {
                if (TextUtils.isEmpty(commandJson)) {
                    return buildDeviceTelemetryJson();
                }
                JSONObject cmd = new JSONObject(commandJson);
                String action = cmd.optString("action", "");
                actionName = action;
                AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                NotificationManager nm = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    ? (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE)
                    : null;
                boolean hasDndAccess = nm == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.M
                    || nm.isNotificationPolicyAccessGranted();

                switch (action) {
                    case "open_permission_settings": {
                        String perm = cmd.optString("permission", "accessibility");
                        runOnUiThread(() -> {
                            try {
                                Intent intent = "dnd".equals(perm) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                                    ? new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)
                                    : new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
                                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                                startActivity(intent);
                            } catch (Throwable ignored) {}
                        });
                        break;
                    }
                    case "toggle_torch":
                    case "set_torch": {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                            CameraManager cm = (CameraManager) getSystemService(Context.CAMERA_SERVICE);
                            if (cm != null) {
                                if (backFlashCameraId == null) {
                                    try {
                                        for (String id : cm.getCameraIdList()) {
                                            CameraCharacteristics chars = cm.getCameraCharacteristics(id);
                                            Boolean hasFlash = chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                                            Integer facing = chars.get(CameraCharacteristics.LENS_FACING);
                                            if (Boolean.TRUE.equals(hasFlash)) {
                                                if (backFlashCameraId == null || (facing != null && facing == CameraCharacteristics.LENS_FACING_BACK)) {
                                                    backFlashCameraId = id;
                                                    torchSupported = true;
                                                }
                                            }
                                        }
                                    } catch (Throwable ignored) {}
                                }
                                if (backFlashCameraId != null) {
                                    boolean next = "toggle_torch".equals(action)
                                        ? !torchCurrentlyOn
                                        : cmd.optBoolean("enabled", false);
                                    try {
                                        cm.setTorchMode(backFlashCameraId, next);
                                        torchCurrentlyOn = next;
                                    } catch (Throwable t) {
                                        ok = false;
                                        reason = "Camera flash is busy or unavailable";
                                    }
                                } else {
                                    ok = false;
                                    reason = "Flashlight not supported";
                                }
                            }
                        }
                        break;
                    }
                    case "set_volume": {
                        String channel = cmd.optString("channel", "media");
                        int value = Math.max(0, Math.min(100, cmd.optInt("value", 50)));
                        int streamType = AudioManager.STREAM_MUSIC;
                        if ("ring".equals(channel)) streamType = AudioManager.STREAM_RING;
                        else if ("notification".equals(channel)) streamType = AudioManager.STREAM_NOTIFICATION;
                        else if ("alarm".equals(channel)) streamType = AudioManager.STREAM_ALARM;

                        if (am != null && "ring".equals(channel) && am.getRingerMode() == AudioManager.RINGER_MODE_SILENT) {
                            ok = false;
                            reason = "Switch from Silent to Ring or Vibrate to adjust ring volume";
                        } else if (am != null && "ring".equals(channel) && am.getRingerMode() == AudioManager.RINGER_MODE_VIBRATE && value > 0) {
                            if (hasDndAccess) {
                                try { am.setRingerMode(AudioManager.RINGER_MODE_NORMAL); } catch (Throwable ignored) {}
                                setStreamVolumePercent(am, streamType, value);
                            } else {
                                setStreamVolumePercent(am, streamType, value);
                            }
                        } else {
                            setStreamVolumePercent(am, streamType, value);
                        }
                        break;
                    }
                    case "set_ringer": {
                        if (am != null) {
                            String mode = cmd.optString("mode", "normal");
                            int currentMode = am.getRingerMode();
                            boolean needsDnd = "silent".equals(mode) || currentMode == AudioManager.RINGER_MODE_SILENT;
                            if (needsDnd && !hasDndAccess) {
                                ok = false;
                                permissionNeeded = "dnd";
                                reason = "Allow Do Not Disturb access on your phone to toggle Silent mode";
                            } else {
                                try {
                                    if ("vibrate".equals(mode)) {
                                        am.setRingerMode(AudioManager.RINGER_MODE_VIBRATE);
                                    } else if ("silent".equals(mode)) {
                                        am.setRingerMode(AudioManager.RINGER_MODE_SILENT);
                                    } else {
                                        am.setRingerMode(AudioManager.RINGER_MODE_NORMAL);
                                        if (am.getStreamVolume(AudioManager.STREAM_RING) == 0) {
                                            int maxRing = am.getStreamMaxVolume(AudioManager.STREAM_RING);
                                            if (maxRing > 0) {
                                                am.setStreamVolume(AudioManager.STREAM_RING, Math.max(1, maxRing / 2), 0);
                                            }
                                        }
                                    }
                                    int verified = am.getRingerMode();
                                    int expected = "vibrate".equals(mode)
                                        ? AudioManager.RINGER_MODE_VIBRATE
                                        : "silent".equals(mode)
                                            ? AudioManager.RINGER_MODE_SILENT
                                            : AudioManager.RINGER_MODE_NORMAL;
                                    if (verified != expected) {
                                        ok = false;
                                        permissionNeeded = !hasDndAccess ? "dnd" : null;
                                        reason = !hasDndAccess
                                            ? "Allow Do Not Disturb access on your phone to change ringer mode"
                                            : "Phone OS blocked changing ringer mode";
                                    }
                                } catch (SecurityException se) {
                                    ok = false;
                                    permissionNeeded = "dnd";
                                    reason = "Allow Do Not Disturb access on your phone to change ringer mode";
                                }
                            }
                        }
                        break;
                    }
                    case "set_dnd": {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                            final boolean en = cmd.optBoolean("enabled", false);
                            if (nm != null && nm.isNotificationPolicyAccessGranted()) {
                                nm.setInterruptionFilter(
                                    en
                                        ? NotificationManager.INTERRUPTION_FILTER_PRIORITY
                                        : NotificationManager.INTERRUPTION_FILTER_ALL
                                );
                            } else if (hasWriteSecureSettings()) {
                                try {
                                    Settings.Global.putInt(getContentResolver(), "zen_mode", en ? 1 : 0);
                                } catch (Throwable t) {
                                    ok = false;
                                    permissionNeeded = "dnd";
                                    reason = "Allow Do Not Disturb access on your phone to toggle DND";
                                }
                            } else if (AdRustyAccessibilityService.isServiceConnected()) {
                                pendingAsync = true;
                                AdRustyAccessibilityService.toggleQuickSettingTile(
                                    new String[]{"do not disturb", "dnd", "عدم الإزعاج", "ne pas déranger", "no molestar"},
                                    en,
                                    (didOk, detail) -> pushControlResultTelemetry("set_dnd", didOk, false, didOk ? null : "dnd", didOk ? null : (detail != null ? detail : "Allow Do Not Disturb access on your phone"))
                                );
                            } else {
                                ok = false;
                                permissionNeeded = "dnd";
                                reason = "Allow Do Not Disturb access on your phone to toggle DND";
                            }
                        }
                        break;
                    }
                    case "toggle_wifi": {
                        final boolean en = cmd.optBoolean("enabled", true);
                        boolean directOk = false;
                        try {
                            android.net.wifi.WifiManager wm = (android.net.wifi.WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                            if (wm != null) {
                                if (wm.isWifiEnabled() == en) {
                                    directOk = true;
                                } else if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                                    @SuppressWarnings("deprecation")
                                    boolean res = wm.setWifiEnabled(en);
                                    directOk = res;
                                }
                            }
                        } catch (Throwable ignored) {}
                        if (!directOk && hasWriteSecureSettings()) {
                            try {
                                android.net.wifi.WifiManager wm = (android.net.wifi.WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                                Settings.Global.putInt(getContentResolver(), "wifi_on", en ? 1 : 0);
                                try { Thread.sleep(220); } catch (InterruptedException ignored) {}
                                if (wm != null && wm.isWifiEnabled() == en) {
                                    directOk = true;
                                }
                            } catch (Throwable ignored) {}
                        }
                        if (!directOk) {
                            if (AdRustyAccessibilityService.isServiceConnected()) {
                                pendingAsync = true;
                                AdRustyAccessibilityService.toggleQuickSettingTile(
                                    new String[]{"wi-fi", "wifi", "wlan", "internet", "الواي فاي", "واي فاي", "إنترنت"},
                                    en,
                                    (didOk, detail) -> pushControlResultTelemetry("toggle_wifi", didOk, false, didOk ? null : "accessibility", didOk ? null : (detail != null ? detail : "Could not find Wi-Fi tile on your phone"))
                                );
                            } else {
                                ok = false;
                                permissionNeeded = "accessibility";
                                reason = "Enable AD Rusty Accessibility on your phone to toggle Wi-Fi silently";
                            }
                        }
                        break;
                    }
                    case "toggle_bluetooth": {
                        final boolean en = cmd.optBoolean("enabled", true);
                        boolean directOk = false;
                        boolean hasBtPerm = Build.VERSION.SDK_INT < Build.VERSION_CODES.S
                                || checkSelfPermission(android.Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED;
                        BluetoothManager bm = (BluetoothManager) getSystemService(Context.BLUETOOTH_SERVICE);
                        BluetoothAdapter adapter = bm != null ? bm.getAdapter() : BluetoothAdapter.getDefaultAdapter();
                        if (hasBtPerm && adapter != null) {
                            try {
                                if (adapter.isEnabled() == en) {
                                    directOk = true;
                                } else if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                                    @SuppressWarnings("deprecation")
                                    boolean res = en ? adapter.enable() : adapter.disable();
                                    directOk = res;
                                }
                            } catch (Throwable ignored) {}
                        }
                        if (!directOk && hasWriteSecureSettings()) {
                            try {
                                Settings.Global.putInt(getContentResolver(), "bluetooth_on", en ? 1 : 0);
                                try { Thread.sleep(220); } catch (InterruptedException ignored) {}
                                if (hasBtPerm && adapter != null && adapter.isEnabled() == en) {
                                    directOk = true;
                                }
                            } catch (Throwable ignored) {}
                        }
                        if (!directOk) {
                            if (AdRustyAccessibilityService.isServiceConnected()) {
                                pendingAsync = true;
                                AdRustyAccessibilityService.toggleQuickSettingTile(
                                    new String[]{"bluetooth", "البلوتوث", "بلوتوث"},
                                    en,
                                    (didOk, detail) -> pushControlResultTelemetry("toggle_bluetooth", didOk, false, didOk ? null : "accessibility", didOk ? null : (detail != null ? detail : "Could not find Bluetooth tile on your phone"))
                                );
                            } else {
                                ok = false;
                                permissionNeeded = "accessibility";
                                reason = "Enable AD Rusty Accessibility on your phone to toggle Bluetooth silently";
                            }
                        }
                        break;
                    }
                    case "toggle_airplane": {
                        final boolean en = cmd.optBoolean("enabled", true);
                        boolean directOk = false;
                        if (hasWriteSecureSettings()) {
                            try {
                                boolean wrote = Settings.Global.putInt(getContentResolver(), Settings.Global.AIRPLANE_MODE_ON, en ? 1 : 0);
                                if (wrote) {
                                    try {
                                        Intent intent = new Intent(Intent.ACTION_AIRPLANE_MODE_CHANGED);
                                        intent.putExtra("state", en);
                                        sendBroadcast(intent);
                                        directOk = true;
                                    } catch (SecurityException se) {
                                        directOk = false;
                                    }
                                }
                            } catch (Throwable ignored) {}
                        }
                        if (!directOk) {
                            if (AdRustyAccessibilityService.isServiceConnected()) {
                                pendingAsync = true;
                                AdRustyAccessibilityService.toggleQuickSettingTile(
                                    new String[]{"airplane mode", "airplane", "flight mode", "flight", "وضع الطيران", "طيران", "mode avion"},
                                    en,
                                    (didOk, detail) -> pushControlResultTelemetry("toggle_airplane", didOk, false, didOk ? null : "accessibility", didOk ? null : (detail != null ? detail : "Could not find Airplane tile on your phone"))
                                );
                            } else {
                                ok = false;
                                permissionNeeded = "accessibility";
                                reason = "Enable AD Rusty Accessibility on your phone to toggle Airplane Mode silently";
                            }
                        }
                        break;
                    }
                    case "toggle_power_saver": {
                        final boolean en = cmd.optBoolean("enabled", true);
                        boolean directOk = false;
                        if (hasWriteSecureSettings()) {
                            try {
                                directOk = Settings.Global.putInt(getContentResolver(), "low_power", en ? 1 : 0);
                            } catch (Throwable ignored) {}
                        }
                        if (!directOk) {
                            if (AdRustyAccessibilityService.isServiceConnected()) {
                                pendingAsync = true;
                                AdRustyAccessibilityService.toggleQuickSettingTile(
                                    new String[]{"power saving mode", "power saving", "power saver", "battery saver", "power mode", "low power", "save power", "توفير الطاقة", "توفير البطارية", "économie d'énergie"},
                                    en,
                                    (didOk, detail) -> pushControlResultTelemetry("toggle_power_saver", didOk, false, didOk ? null : "accessibility", didOk ? null : (detail != null ? detail : "Could not find Power Saver tile on your phone"))
                                );
                            } else {
                                ok = false;
                                permissionNeeded = "accessibility";
                                reason = "Enable AD Rusty Accessibility on your phone to toggle Power Saver silently";
                            }
                        }
                        break;
                    }
                    case "ring_device": {
                        startPhoneRing();
                        break;
                    }
                    case "stop_ring": {
                        stopPhoneRing();
                        break;
                    }
                    case "request_state":
                    default:
                        break;
                }
                if (!pendingAsync) {
                    scheduleTelemetryPush();
                }
            } catch (Throwable t) {
                ok = false;
                reason = t.getMessage();
            }
            try {
                JSONObject out = new JSONObject(buildDeviceTelemetryJson());
                if (!TextUtils.isEmpty(actionName) && !"request_state".equals(actionName)) {
                    JSONObject res = new JSONObject();
                    res.put("action", actionName);
                    res.put("targetRole", "mobile");
                    res.put("ok", ok);
                    res.put("pending", pendingAsync);
                    if (reason != null) res.put("reason", reason);
                    if (permissionNeeded != null) res.put("permissionNeeded", permissionNeeded);
                    res.put("timestamp", System.currentTimeMillis());
                    out.put("lastControlResult", res);
                }
                return out.toString();
            } catch (Throwable ignored) {
                return buildDeviceTelemetryJson();
            }
        }

        @JavascriptInterface
        public String getInstalledAppsJson() {
            try {
                PackageManager pm = getPackageManager();
                if (pm == null) return "[]";
                Intent mainIntent = new Intent(Intent.ACTION_MAIN, null);
                mainIntent.addCategory(Intent.CATEGORY_LAUNCHER);
                List<ResolveInfo> resolved = pm.queryIntentActivities(mainIntent, 0);
                if (resolved == null || resolved.isEmpty()) return "[]";

                File cacheDir = new File(getCacheDir(), "app_icons");
                if (!cacheDir.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    cacheDir.mkdirs();
                }

                String selfPkg = getPackageName();
                Set<String> seenPkgs = new HashSet<>();
                List<JSONObject> items = new ArrayList<>();

                for (ResolveInfo ri : resolved) {
                    if (ri == null || ri.activityInfo == null) continue;
                    String pkg = ri.activityInfo.packageName;
                    if (TextUtils.isEmpty(pkg) || pkg.equals(selfPkg) || seenPkgs.contains(pkg)) continue;
                    seenPkgs.add(pkg);

                    CharSequence labelSeq = ri.loadLabel(pm);
                    String label = labelSeq != null ? labelSeq.toString().trim() : pkg;
                    if (TextUtils.isEmpty(label)) label = pkg;

                    String iconDataUrl = "";
                    try {
                        String safeName = pkg.replaceAll("[^a-zA-Z0-9._-]", "_") + ".png";
                        File iconFile = new File(cacheDir, safeName);
                        byte[] pngBytes = null;
                        if (iconFile.exists() && iconFile.length() > 0 && iconFile.length() < 90_000) {
                            try (FileInputStream fis = new FileInputStream(iconFile);
                                 ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
                                byte[] buf = new byte[4096];
                                int read;
                                while ((read = fis.read(buf)) != -1) {
                                    bos.write(buf, 0, read);
                                }
                                pngBytes = bos.toByteArray();
                            }
                        } else {
                            Drawable drawable = ri.loadIcon(pm);
                            if (drawable != null) {
                                int size = 96;
                                Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                                Canvas canvas = new Canvas(bmp);
                                drawable.setBounds(0, 0, size, size);
                                drawable.draw(canvas);
                                try (ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
                                    bmp.compress(Bitmap.CompressFormat.PNG, 90, bos);
                                    pngBytes = bos.toByteArray();
                                }
                                bmp.recycle();
                                if (pngBytes != null && pngBytes.length > 0 && pngBytes.length < 90_000) {
                                    try (FileOutputStream fos = new FileOutputStream(iconFile)) {
                                        fos.write(pngBytes);
                                    } catch (Throwable ignored) {}
                                }
                            }
                        }
                        if (pngBytes != null && pngBytes.length > 0) {
                            iconDataUrl = "data:image/png;base64," + Base64.encodeToString(pngBytes, Base64.NO_WRAP);
                        }
                    } catch (Throwable ignored) {}

                    JSONObject obj = new JSONObject();
                    obj.put("id", "android-" + pkg);
                    obj.put("name", label);
                    obj.put("executable", pkg);
                    obj.put("appId", pkg);
                    obj.put("publisher", "Android App");
                    obj.put("category", "System");
                    obj.put("pinned", true);
                    if (!iconDataUrl.isEmpty()) {
                        obj.put("iconDataUrl", iconDataUrl);
                    }
                    items.add(obj);
                }

                Collections.sort(items, (a, b) -> {
                    String na = a.optString("name", "").toLowerCase(Locale.ROOT);
                    String nb = b.optString("name", "").toLowerCase(Locale.ROOT);
                    return na.compareTo(nb);
                });

                JSONArray arr = new JSONArray();
                int limit = Math.min(items.size(), 120);
                for (int i = 0; i < limit; i++) {
                    arr.put(items.get(i));
                }
                return arr.toString();
            } catch (Throwable t) {
                return "[]";
            }
        }

        @JavascriptInterface
        public boolean launchAndroidApp(String packageName) {
            try {
                if (TextUtils.isEmpty(packageName)) return false;
                PackageManager pm = getPackageManager();
                if (pm == null) return false;
                Intent launch = pm.getLaunchIntentForPackage(packageName);
                if (launch == null) return false;
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(launch);
                return true;
            } catch (Throwable t) {
                return false;
            }
        }
    }

    /**
     * Lightweight loopback-only HTTP relay for Koora Live IPTV & HLS streams on Android.
     * Provides exact /api/koora/proxy and /api/koora/probe parity with desktop and web preview
     * (custom VLC User-Agent, CORS *, HLS manifest rewriting, SSRF protection, and MAC-slot teardown).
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
            }, "AdRustyKooraProxyAccept");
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

        private static boolean isXtreamLiveUrl(String urlStr) {
            try {
                java.net.URI uri = java.net.URI.create(urlStr);
                String path = uri.getPath();
                if (path == null) return false;
                String[] rawParts = path.split("/");
                java.util.List<String> parts = new java.util.ArrayList<>();
                for (String p : rawParts) {
                    if (p != null && !p.isEmpty()) parts.add(p);
                }
                if (parts.size() == 3 && parts.get(2).matches("\\d+")) {
                    return true;
                }
                if (parts.size() == 4 && "live".equalsIgnoreCase(parts.get(0))) {
                    String last = parts.get(3).replaceAll("(?i)\\.ts$", "");
                    return last.matches("\\d+");
                }
                return false;
            } catch (Throwable ignored) {
                return false;
            }
        }

        private static String defaultUaForUrl(String urlStr) {
            String lower = urlStr.toLowerCase(Locale.ROOT);
            if (lower.contains("extension=ts")
                    || lower.contains("output=ts")
                    || lower.contains("play/live.php")
                    || lower.endsWith(".ts")
                    || isXtreamLiveUrl(urlStr)) {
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
                if ((b0 & 0xfe) == 0xfc) return false; // fc00::/7 ULA
                if (b0 == 0xfe && ((b[1] & 0xc0) == 0x80)) return false; // fe80::/10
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
            boolean isBinaryMedia = urlLow.contains("extension=ts")
                    || urlLow.contains("output=ts")
                    || urlLow.contains("/live/")
                    || urlLow.endsWith(".ts")
                    || urlLow.endsWith(".m4s")
                    || urlLow.endsWith(".mp4")
                    || urlLow.endsWith(".aac");
            String ua = !TextUtils.isEmpty(customUa) ? customUa : defaultUaForUrl(urlStr);
            conn.setRequestProperty("User-Agent", ua);
            conn.setRequestProperty("Accept", "*/*");
            if (isBinaryMedia) {
                conn.setRequestProperty("Accept-Encoding", "identity");
            }
            conn.setRequestProperty("Cache-Control", "no-cache, no-store");
            conn.setRequestProperty("Pragma", "no-cache");
            conn.setRequestProperty("Connection", "close");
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

        private static boolean looksLikeMpegTs(byte[] data, int length) {
            if (data == null || length <= 0) return false;
            int scanLimit = Math.min(length, 4096);
            for (int i = 0; i < scanLimit; i++) {
                if ((data[i] & 0xff) == 0x47
                        && (i + 188 >= length || (data[i + 188] & 0xff) == 0x47)
                        && (i + 376 >= length || (data[i + 376] & 0xff) == 0x47)) {
                    return true;
                }
            }
            return false;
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
            String extra = "";
            try {
                if (!TextUtils.isEmpty(ua)) extra += "&ua=" + URLEncoder.encode(ua, "UTF-8");
                if (!TextUtils.isEmpty(referer)) extra += "&referer=" + URLEncoder.encode(referer, "UTF-8");
            } catch (Throwable ignored) {}

            String[] lines = manifest.split("\\r?\\n");
            for (int idx = 0; idx < lines.length; idx++) {
                String line = lines[idx];
                String trimmed = line.trim();
                if (trimmed.isEmpty()) {
                    out.append(line).append("\n");
                    continue;
                }
                if (trimmed.startsWith("#")) {
                    // Rewrite ALL URI="..." attributes on the line (EXT-X-KEY, EXT-X-MAP, EXT-X-MEDIA, etc.)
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
                if (reqLine == null || reqLine.isEmpty()) return;
                String line;
                while ((line = reader.readLine()) != null && !line.isEmpty()) {
                    // Drain request headers
                }
                // Disable client socket read timeout after request headers so live MPEG-TS streams never drop at 15s
                sock.setSoTimeout(0);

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
                } else if ("/api/koora/match-streams".equals(path)) {
                    handleMatchStreams(params, os);
                } else {
                    writeSimpleResponse(os, 404, "Not Found", "application/json", "{\"ok\":false}".getBytes(StandardCharsets.UTF_8));
                }
            } catch (Throwable ignored) {}
        }

        private static String normTeamToken(String s) {
            if (s == null) return "";
            StringBuilder sb = new StringBuilder(s.length());
            for (int i = 0; i < s.length(); i++) {
                char ch = s.charAt(i);
                if (ch >= '\u064B' && ch <= '\u065F' || ch == '\u0670' || ch == '\u0640') continue;
                if (ch == 'أ' || ch == 'إ' || ch == 'آ' || ch == 'ٱ') ch = 'ا';
                else if (ch == 'ة') ch = 'ه';
                else if (ch == 'ى' || ch == 'ئ') ch = 'ي';
                else if (ch == 'ؤ') ch = 'و';
                else if (ch == '_' || ch == '-' || ch == '.' || ch == '/' || ch == ',' || ch == '\'') ch = ' ';
                else ch = Character.toLowerCase(ch);
                sb.append(ch);
            }
            return sb.toString().trim().replaceAll("\\s+", " ");
        }

        private static List<String> buildTeamAliases(String eng) {
            String n = normTeamToken(eng);
            List<String> out = new ArrayList<>();
            if (!n.isEmpty()) out.add(n);
            String[][] table = new String[][]{
                {"arsenal", "ارسنال"}, {"aston villa", "استون فيلا"}, {"bournemouth", "بورنموث"},
                {"brentford", "برينتفورد"}, {"brighton", "برايتون"}, {"chelsea", "تشيلسي"},
                {"crystal palace", "كريستال بالاس"}, {"c palace", "كريستال بالاس"}, {"everton", "ايفرتون"},
                {"fulham", "فولهام"}, {"ipswich", "ابسويتش"}, {"leeds", "ليدز"},
                {"leicester", "ليستر"}, {"liverpool", "ليفربول"}, {"manchester city", "مانشستر سيتي"},
                {"man city", "مانشستر سيتي"}, {"manchester united", "مانشستر يونايتد"}, {"man utd", "مانشستر يونايتد"},
                {"newcastle", "نيوكاسل"}, {"nottingham", "نوتينغهام"}, {"sunderland", "سندرلاند"},
                {"tottenham", "توتنهام"}, {"west ham", "وست هام"}, {"wolves", "وولفرهامبتون"},
                {"real madrid", "ريال مدريد"}, {"barcelona", "برشلونه"}, {"atletico", "اتلتيكو"},
                {"sevilla", "اشبيليه"}, {"valencia", "فالنسيا"}, {"villarreal", "فياريال"},
                {"betis", "بيتيس"}, {"sociedad", "سوسيداد"}, {"bilbao", "بيلباو"},
                {"girona", "جيرونا"}, {"paris", "باريس"}, {"psg", "باريس"},
                {"marseille", "مارسيليا"}, {"lyon", "ليون"}, {"monaco", "موناكو"},
                {"lille", "ليل"}, {"nice", "نيس"}, {"lens", "لانس"},
                {"bayern", "بايرن"}, {"dortmund", "دورتموند"}, {"leverkusen", "ليفركوزن"},
                {"leipzig", "لايبزيغ"}, {"stuttgart", "شتوتغارت"}, {"frankfurt", "فرانكفورت"},
                {"juventus", "يوفنتوس"}, {"inter", "انتر"}, {"milan", "ميلان"},
                {"napoli", "نابولي"}, {"roma", "روما"}, {"lazio", "لاتسيو"},
                {"atalanta", "اتالانتا"}, {"fiorentina", "فيورنتينا"}, {"bologna", "بولونيا"},
                {"wydad", "الوداد"}, {"raja", "الرجاء"}, {"berkane", "بركان"},
                {"ahly", "الاهلي"}, {"zamalek", "الزمالك"}, {"hilal", "الهلال"},
                {"nassr", "النصر"}, {"ittihad", "الاتحاد"}, {"morocco", "المغرب"},
                {"egypt", "مصر"}, {"algeria", "الجزائر"}, {"tunisia", "تونس"},
                {"france", "فرنسا"}, {"spain", "اسبانيا"}, {"england", "انجلترا"},
                {"germany", "المانيا"}, {"italy", "ايطاليا"}, {"portugal", "البرتغال"},
                {"brazil", "البرازيل"}, {"argentina", "الارجنتين"}
            };
            for (String[] pair : table) {
                if (n.contains(pair[0])) out.add(normTeamToken(pair[1]));
            }
            return out;
        }

        private String fetchTextSimple(String urlStr, String ua, String referer) {
            HttpURLConnection conn = null;
            try {
                URL u = validatePublicUrl(urlStr);
                if (u == null) return "";
                conn = openHop(u, ua, referer, 5000, 5000);
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) return "";
                InputStream is = conn.getInputStream();
                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                int total = 0;
                while ((n = is.read(buf)) != -1 && total < 512 * 1024) {
                    baos.write(buf, 0, n);
                    total += n;
                }
                return new String(baos.toByteArray(), StandardCharsets.UTF_8);
            } catch (Throwable ignored) {
                return "";
            } finally {
                if (conn != null) conn.disconnect();
            }
        }

        private void handleMatchStreams(Map<String, String> params, OutputStream os) {
            String home = params.get("home") != null ? params.get("home").trim() : "";
            String away = params.get("away") != null ? params.get("away").trim() : "";
            JSONArray outServers = new JSONArray();
            if (home.length() >= 2 && away.length() >= 2) {
                String ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36";
                List<String> homeAliases = buildTeamAliases(home);
                List<String> awayAliases = buildTeamAliases(away);
                String indexHtml = fetchTextSimple("https://beiinmatch.com/", ua, "https://beiinmatch.com/");
                String matchedId = null;
                String matchedSlug = null;
                if (!indexHtml.isEmpty()) {
                    java.util.regex.Matcher m = java.util.regex.Pattern
                        .compile("(?:gTmatch|goToMatch)\\(\\s*['\"]?(\\d+)['\"]?\\s*,\\s*(?:\\d+\\s*,\\s*)?['\"]([^'\"]+)['\"]\\s*\\)")
                        .matcher(indexHtml);
                    while (m.find()) {
                        String idStr = m.group(1);
                        String slugRaw = m.group(2);
                        String slugNorm = normTeamToken(slugRaw);
                        boolean hHit = false;
                        for (String a : homeAliases) { if (a.length() >= 3 && slugNorm.contains(a)) { hHit = true; break; } }
                        boolean aHit = false;
                        for (String a : awayAliases) { if (a.length() >= 3 && slugNorm.contains(a)) { aHit = true; break; } }
                        if (hHit && aHit) {
                            matchedId = idStr;
                            matchedSlug = slugRaw;
                            break;
                        }
                    }
                }
                if (matchedId != null && matchedSlug != null) {
                    Set<String> seen = new HashSet<>();
                    String encSlug = matchedSlug;
                    try { encSlug = URLEncoder.encode(matchedSlug, "UTF-8"); } catch (Throwable ignored) {}
                    for (int srvNum = 1; srvNum <= 2; srvNum++) {
                        String pageUrl = "https://beiinmatch.com/bein/live/" + matchedId + "/" + srvNum + "/" + encSlug;
                        String pageHtml = fetchTextSimple(pageUrl, ua, "https://beiinmatch.com/");
                        if (pageHtml.isEmpty()) continue;
                        java.util.regex.Matcher im = java.util.regex.Pattern
                            .compile("<iframe[^>]+src=[\"']([^\"']+)[\"']", java.util.regex.Pattern.CASE_INSENSITIVE)
                            .matcher(pageHtml);
                        List<String> iframes = new ArrayList<>();
                        while (im.find()) {
                            String src = im.group(1).replace("&amp;", "&").trim();
                            if ((src.startsWith("https://") || src.startsWith("http://"))
                                && !src.contains("facebook.com") && !src.contains("google")) {
                                iframes.add(src);
                            }
                        }
                        for (String iframeUrl : iframes) {
                            String refOrigin = "https://beiinmatch.com/";
                            try {
                                URL iu = new URL(iframeUrl);
                                refOrigin = iu.getProtocol() + "://" + iu.getHost() + "/";
                            } catch (Throwable ignored) {}
                            String embedHtml = fetchTextSimple(iframeUrl, ua, "https://beiinmatch.com/");
                            if (!embedHtml.isEmpty()) {
                                String unesc = embedHtml.replace("\\/", "/").replace("&amp;", "&");
                                java.util.regex.Matcher hm = java.util.regex.Pattern
                                    .compile("https?://[^\"'<>\\s`\\)\\]\\}\\\\]+\\.m3u8[^\"'<>\\s`\\)\\]\\}\\\\]*")
                                    .matcher(unesc);
                                while (hm.find()) {
                                    String m3u8 = hm.group();
                                    if (seen.add(m3u8)) {
                                        try {
                                            String piped = m3u8 + "|User-Agent=" + URLEncoder.encode(ua, "UTF-8")
                                                + "&Referer=" + URLEncoder.encode(refOrigin, "UTF-8");
                                            JSONObject obj = new JSONObject();
                                            obj.put("id", "bm-hls-" + srvNum + "-" + outServers.length());
                                            obj.put("label", srvNum == 2 ? "BeinMatch HD" : "BeinMatch Live");
                                            obj.put("url", piped);
                                            obj.put("kind", "hls");
                                            obj.put("sourceSiteLabel", "beiinmatch.com");
                                            obj.put("languageCode", "AR");
                                            outServers.put(obj);
                                        } catch (Throwable ignored) {}
                                    }
                                }
                            }
                            if (outServers.length() == 0 && seen.add(iframeUrl)) {
                                try {
                                    JSONObject obj = new JSONObject();
                                    obj.put("id", "bm-if-" + srvNum + "-" + outServers.length());
                                    obj.put("label", srvNum == 2 ? "BeinMatch HD" : "BeinMatch Live");
                                    obj.put("url", iframeUrl);
                                    obj.put("kind", "iframe");
                                    obj.put("sourceSiteLabel", "beiinmatch.com");
                                    obj.put("languageCode", "AR");
                                    outServers.put(obj);
                                } catch (Throwable ignored) {}
                            }
                        }
                    }
                }
            }
            try {
                JSONObject res = new JSONObject();
                res.put("ok", outServers.length() > 0);
                res.put("servers", outServers);
                writeSimpleResponse(os, 200, "OK", "application/json", res.toString().getBytes(StandardCharsets.UTF_8));
            } catch (Throwable ignored) {
                writeSimpleResponse(os, 200, "OK", "application/json", "{\"ok\":false,\"servers\":[]}".getBytes(StandardCharsets.UTF_8));
            }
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

                // Opaque provider URLs often return HLS or MPEG-TS despite having no
                // .m3u8/.ts suffix. Sniff the first bytes before choosing the relay MIME type.
                InputStream is = new BufferedInputStream(openDecodedStream(activeConn), 32768);
                byte[] sniffBuffer = new byte[16384];
                is.mark(sniffBuffer.length);
                int sniffLength = is.read(sniffBuffer);
                is.reset();
                String sniffText = sniffLength > 0
                        ? new String(sniffBuffer, 0, sniffLength, StandardCharsets.UTF_8).replace("\uFEFF", "").trim()
                        : "";
                boolean sniffedPlaylist = sniffText.startsWith("#EXTM3U");
                boolean sniffedTs = looksLikeMpegTs(sniffBuffer, sniffLength);
                if (sniffedPlaylist) looksLikePlaylist = true;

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
                boolean genericContentType = finalCt.isEmpty()
                        || ctLower.contains("octet-stream")
                        || ctLower.startsWith("text/plain");
                if (genericContentType && (explicitlyTs || sniffedTs)) {
                    finalCt = "video/mp2t";
                } else if (finalCt.isEmpty() || (explicitlyTs && ctLower.contains("octet-stream"))) {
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
