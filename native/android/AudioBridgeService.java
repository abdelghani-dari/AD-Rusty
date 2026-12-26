package com.adrusty.companion;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioPlaybackCaptureConfiguration;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.Process;
import android.os.SystemClock;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.util.concurrent.atomic.AtomicBoolean;

public class AudioBridgeService extends Service {
    public static final String ACTION_START = "local.audiobridge.START";
    public static final String ACTION_STOP = "local.audiobridge.STOP";
    public static final String EXTRA_CONFIG = "extra_config";
    public static final String EXTRA_USE_MIC = "extra_use_mic";
    public static final String EXTRA_PROJECTION_RESULT_CODE = "extra_proj_code";
    public static final String EXTRA_PROJECTION_DATA = "extra_proj_data";
    public static final String EXTRA_REUSE_MAIN_PROJECTION = "extra_reuse_main_projection";

    private static final String CHANNEL_ID = "audio_bridge_silent_v2";
    private static final int NOTIFICATION_ID = 48720;

    public static volatile boolean isStreaming = false;
    public static volatile boolean isUsingMic = false;
    public static volatile boolean isReusingMainProjection = false;

    private final AtomicBoolean running = new AtomicBoolean(false);
    private Thread workerThread = null;
    private MediaProjection mediaProjection = null;
    private boolean ownsProjection = false;
    private WifiManager.WifiLock wifiLock = null;
    private PowerManager.WakeLock wakeLock = null;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    @SuppressWarnings("deprecation")
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        String action = intent.getAction();
        if (ACTION_STOP.equals(action)) {
            stopPipeline();
            stopSelf();
            return START_NOT_STICKY;
        }
        if (ACTION_START.equals(action)) {
            PacketBuilder.PairingConfig config =
                    (PacketBuilder.PairingConfig) intent.getSerializableExtra(EXTRA_CONFIG);
            if (config == null) {
                stopSelf();
                return START_NOT_STICKY;
            }
            boolean useMic = intent.getBooleanExtra(EXTRA_USE_MIC, false);
            boolean reuseMain = intent.getBooleanExtra(EXTRA_REUSE_MAIN_PROJECTION, false);
            int projCode = intent.getIntExtra(EXTRA_PROJECTION_RESULT_CODE, Activity.RESULT_CANCELED);
            Intent projData = intent.getParcelableExtra(EXTRA_PROJECTION_DATA);
            startForegroundCompat(config, useMic, reuseMain);
            stopPipeline();
            startPipeline(config, useMic, projCode, projData, reuseMain);
        }
        return START_NOT_STICKY;
    }

    private void startForegroundCompat(PacketBuilder.PairingConfig config, boolean useMic, boolean reuseMain) {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "Audio Stream",
                    NotificationManager.IMPORTANCE_MIN
            );
            channel.setShowBadge(false);
            channel.enableLights(false);
            channel.enableVibration(false);
            channel.setSound(null, null);
            channel.setLockscreenVisibility(Notification.VISIBILITY_SECRET);
            nm.createNotificationChannel(channel);
        }

        int appIcon = (getApplicationInfo() != null && getApplicationInfo().icon != 0)
                ? getApplicationInfo().icon
                : android.R.drawable.stat_sys_headset;
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);
        Intent stopIntent = new Intent(this, AudioBridgeService.class);
        stopIntent.setAction(ACTION_STOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
                | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent stopPi = PendingIntent.getService(this, 48721, stopIntent, piFlags);

        builder.setContentTitle("AD Rusty Audio")
                .setContentText((useMic ? "Mic" : "System") + " · " + config.ip)
                .setSmallIcon(appIcon)
                .setNumber(0)
                .setOnlyAlertOnce(true)
                .setOngoing(true)
                .addAction(android.R.drawable.ic_media_pause, "Stop", stopPi);
        try {
            builder.setLargeIcon(BitmapFactory.decodeResource(getResources(), appIcon));
        } catch (Throwable ignored) {
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            builder.setBadgeIconType(Notification.BADGE_ICON_NONE);
        }
        Notification notification = builder.build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            int fgsType = (useMic || reuseMain)
                    ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                    : ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION;
            startForeground(NOTIFICATION_ID, notification, fgsType);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    @SuppressWarnings("deprecation")
    private void acquireLocks() {
        try {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null && wifiLock == null) {
                int mode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                        ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                        : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                wifiLock = wm.createWifiLock(mode, "AudioBridge:LowLatencyWifi");
                wifiLock.setReferenceCounted(false);
                wifiLock.acquire();
            }
        } catch (Throwable ignored) {
        }
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null && wakeLock == null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "AudioBridge:Wake");
                wakeLock.setReferenceCounted(false);
                wakeLock.acquire(4L * 60L * 60L * 1000L);
            }
        } catch (Throwable ignored) {
        }
    }

    private void releaseLocks() {
        try {
            if (wifiLock != null && wifiLock.isHeld()) {
                wifiLock.release();
            }
        } catch (Throwable ignored) {
        }
        wifiLock = null;
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Throwable ignored) {
        }
        wakeLock = null;
    }

    @SuppressLint("MissingPermission")
    private void startPipeline(
            final PacketBuilder.PairingConfig config,
            final boolean useMic,
            int projCode,
            Intent projData,
            boolean reuseMain
    ) {
        final int channelMask = (config.channels == 1)
                ? AudioFormat.CHANNEL_IN_MONO
                : AudioFormat.CHANNEL_IN_STEREO;

        AudioFormat audioFormat = new AudioFormat.Builder()
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setSampleRate(config.sampleRate)
                .setChannelMask(channelMask)
                .build();

        final int framesPerPacket = config.sampleRate / 200; // 5 ms = 240 frames
        final int pcmChunkBytes = framesPerPacket * config.channels * 2;
        int minBuf = AudioRecord.getMinBufferSize(
                config.sampleRate,
                channelMask,
                AudioFormat.ENCODING_PCM_16BIT
        );
        if (minBuf < 0) {
            minBuf = pcmChunkBytes * 4;
        }
        final int recordBufferBytes = Math.max(minBuf * 2, pcmChunkBytes * 8);

        final AudioRecord audioRecord;
        try {
            if (useMic) {
                audioRecord = new AudioRecord.Builder()
                        .setAudioSource(MediaRecorder.AudioSource.MIC)
                        .setAudioFormat(audioFormat)
                        .setBufferSizeInBytes(recordBufferBytes)
                        .build();
            } else {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                    stopSelf();
                    return;
                }
                MediaProjection projection = null;
                if (reuseMain && MainActivity.sharedActiveProjection != null) {
                    projection = MainActivity.sharedActiveProjection;
                    ownsProjection = false;
                    isReusingMainProjection = true;
                } else {
                    if (projData == null) {
                        stopSelf();
                        return;
                    }
                    MediaProjectionManager mpm =
                            (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
                    if (mpm == null) {
                        stopSelf();
                        return;
                    }
                    projection = mpm.getMediaProjection(projCode, projData);
                    if (projection == null) {
                        stopSelf();
                        return;
                    }
                    projection.registerCallback(new MediaProjection.Callback() {
                        @Override
                        public void onStop() {
                            stopPipeline();
                            MainActivity.notifyUdpAudioBridgeStoppedFromService();
                            stopSelf();
                        }
                    }, new Handler(Looper.getMainLooper()));
                    ownsProjection = true;
                    isReusingMainProjection = false;
                }
                mediaProjection = projection;

                AudioPlaybackCaptureConfiguration captureConfig =
                        new AudioPlaybackCaptureConfiguration.Builder(projection)
                                .addMatchingUsage(AudioAttributes.USAGE_MEDIA)
                                .addMatchingUsage(AudioAttributes.USAGE_GAME)
                                .addMatchingUsage(AudioAttributes.USAGE_UNKNOWN)
                                .build();

                audioRecord = new AudioRecord.Builder()
                        .setAudioFormat(audioFormat)
                        .setBufferSizeInBytes(recordBufferBytes)
                        .setAudioPlaybackCaptureConfig(captureConfig)
                        .build();
            }
        } catch (Throwable ignored) {
            stopPipeline();
            stopSelf();
            return;
        }

        if (audioRecord.getState() != AudioRecord.STATE_INITIALIZED) {
            try {
                audioRecord.release();
            } catch (Throwable ignored) {
            }
            stopPipeline();
            stopSelf();
            return;
        }

        acquireLocks();
        running.set(true);
        isStreaming = true;
        isUsingMic = useMic;

        workerThread = new Thread(() -> {
            Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO);
            int tokenHash = PacketBuilder.fnv1a32(config.token);
            byte sourceFlag = useMic
                    ? PacketBuilder.FLAG_MICROPHONE
                    : PacketBuilder.FLAG_SYSTEM_PLAYBACK;
            byte[] packetBuf = new byte[PacketBuilder.HEADER_SIZE + pcmChunkBytes];
            DatagramSocket socket = null;
            int seq = 0;
            try {
                InetAddress targetAddr = InetAddress.getByName(config.ip);
                DatagramPacket datagram = new DatagramPacket(packetBuf, packetBuf.length, targetAddr, config.port);
                socket = new DatagramSocket();
                socket.setTrafficClass(0xB8); // DSCP EF
                socket.setSendBufferSize(131_072);

                audioRecord.startRecording();
                while (running.get()) {
                    int bytesRead = audioRecord.read(
                            packetBuf,
                            PacketBuilder.HEADER_SIZE,
                            pcmChunkBytes,
                            AudioRecord.READ_BLOCKING
                    );
                    if (bytesRead <= 0) {
                        continue;
                    }
                    int tsUs = (int) (SystemClock.elapsedRealtimeNanos() / 1000L);
                    PacketBuilder.writeHeader(
                            packetBuf,
                            tokenHash,
                            seq++,
                            tsUs,
                            config.channels,
                            sourceFlag,
                            bytesRead
                    );
                    datagram.setLength(PacketBuilder.HEADER_SIZE + bytesRead);
                    socket.send(datagram);
                }
            } catch (Throwable ignored) {
            } finally {
                isStreaming = false;
                try {
                    audioRecord.stop();
                } catch (Throwable ignored) {
                }
                try {
                    audioRecord.release();
                } catch (Throwable ignored) {
                }
                if (socket != null) {
                    try {
                        socket.close();
                    } catch (Throwable ignored) {
                    }
                }
                releaseLocks();
            }
        }, "audio-udp-tx");
        workerThread.start();
    }

    private void stopPipeline() {
        boolean wasActive = running.getAndSet(false) || isStreaming || mediaProjection != null;
        isStreaming = false;
        Thread wt = workerThread;
        workerThread = null;
        if (wt != null) {
            try {
                wt.join(300);
            } catch (InterruptedException ignored) {
            }
        }
        MediaProjection mp = mediaProjection;
        boolean shouldStopMp = ownsProjection;
        mediaProjection = null;
        ownsProjection = false;
        isReusingMainProjection = false;
        if (mp != null && shouldStopMp) {
            try {
                mp.stop();
            } catch (Throwable ignored) {
            }
        }
        releaseLocks();
        if (wasActive) {
            MainActivity.notifyUdpAudioBridgeStoppedFromService();
        }
    }

    @Override
    public void onDestroy() {
        stopPipeline();
        MainActivity.notifyUdpAudioBridgeStoppedFromService();
        super.onDestroy();
    }
}
