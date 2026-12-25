package com.adrusty.companion;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.inputmethodservice.InputMethodService;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;

/**
 * Built-in Android InputMethodService allowing real-time PC -> Phone typing
 * directly into any Android application (WhatsApp, Chrome, Notes, etc.),
 * including when AD Rusty is completely in the background via native long-polling.
 */
public class AdRustyKeyboardService extends InputMethodService {
    private static final String PREFS_NAME = "ad_rusty_perm_prefs";
    private static final String KEY_KB_ORIGIN = "remote_kb_origin";
    private static final String KEY_KB_ROOM = "remote_kb_room";
    private static final String KEY_KB_TOKEN = "remote_kb_token";

    private static volatile AdRustyKeyboardService activeInstance = null;
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static volatile long lastProcessedTimestamp = 0L;

    private volatile boolean pollingActive = false;
    private Thread pollThread = null;
    private volatile HttpURLConnection activeConn = null;

    public static boolean hasActiveInputConnection() {
        AdRustyKeyboardService svc = activeInstance;
        if (svc == null) return false;
        try {
            return svc.getCurrentInputConnection() != null;
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static synchronized boolean claimEventTimestamp(long ts) {
        if (ts <= 0) return true;
        if (ts == lastProcessedTimestamp) {
            return false;
        }
        lastProcessedTimestamp = ts;
        return true;
    }

    public static void saveEndpoint(Context ctx, String origin, String roomId, String token) {
        if (ctx == null) return;
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit()
                    .putString(KEY_KB_ORIGIN, origin != null ? origin.trim() : "")
                    .putString(KEY_KB_ROOM, roomId != null ? roomId.trim() : "")
                    .putString(KEY_KB_TOKEN, token != null ? token.trim() : "")
                    .apply();
            AdRustyKeyboardService svc = activeInstance;
            if (svc != null && svc.getCurrentInputConnection() != null) {
                svc.restartPoller();
            }
            AdRustyAccessibilityService.notifyEndpointUpdated();
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        activeInstance = this;
    }

    @Override
    public void onDestroy() {
        stopPoller();
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.onDestroy();
    }

    @Override
    public void onStartInput(EditorInfo attribute, boolean restarting) {
        super.onStartInput(attribute, restarting);
        startPoller();
    }

    @Override
    public void onStartInputView(EditorInfo info, boolean restarting) {
        super.onStartInputView(info, restarting);
        startPoller();
    }

    @Override
    public void onFinishInput() {
        stopPoller();
        super.onFinishInput();
    }

    private synchronized void restartPoller() {
        stopPoller();
        startPoller();
    }

    private synchronized void startPoller() {
        if (pollingActive && pollThread != null && pollThread.isAlive()) {
            return;
        }
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        final String origin = prefs.getString(KEY_KB_ORIGIN, "");
        final String roomId = prefs.getString(KEY_KB_ROOM, "");
        final String token = prefs.getString(KEY_KB_TOKEN, "");
        if (TextUtils.isEmpty(origin) || TextUtils.isEmpty(roomId) || TextUtils.isEmpty(token)) {
            return;
        }

        pollingActive = true;
        pollThread = new Thread(this::runPollLoop, "ad-rusty-kb-poll");
        pollThread.setDaemon(true);
        pollThread.start();
    }

    private synchronized void stopPoller() {
        pollingActive = false;
        HttpURLConnection conn = activeConn;
        activeConn = null;
        if (conn != null) {
            try {
                conn.disconnect();
            } catch (Exception ignored) {
            }
        }
        if (pollThread != null) {
            pollThread.interrupt();
            pollThread = null;
        }
    }

    private void runPollLoop() {
        long seq = -1L;
        String activeRoom = "";
        while (pollingActive && !Thread.currentThread().isInterrupted()) {
            HttpURLConnection conn = null;
            try {
                SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                String rawOrigin = prefs.getString(KEY_KB_ORIGIN, "");
                String roomId = prefs.getString(KEY_KB_ROOM, "");
                String token = prefs.getString(KEY_KB_TOKEN, "");
                if (TextUtils.isEmpty(rawOrigin) || TextUtils.isEmpty(roomId) || TextUtils.isEmpty(token)) {
                    Thread.sleep(1500);
                    continue;
                }
                if (!roomId.equals(activeRoom)) {
                    activeRoom = roomId;
                    seq = -1L;
                }
                String base = rawOrigin.endsWith("/") ? rawOrigin.substring(0, rawOrigin.length() - 1) : rawOrigin;
                String qRoom = URLEncoder.encode(roomId, "UTF-8");
                String qToken = URLEncoder.encode(token, "UTF-8");
                String urlStr = seq < 0
                        ? base + "/api/keyboard/poll?roomId=" + qRoom + "&token=" + qToken
                        : base + "/api/keyboard/poll?roomId=" + qRoom + "&token=" + qToken + "&after=" + seq;

                conn = (HttpURLConnection) new URL(urlStr).openConnection();
                activeConn = conn;
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(4000);
                conn.setReadTimeout(22000);
                conn.setUseCaches(false);

                int code = conn.getResponseCode();
                if (code == 200) {
                    StringBuilder sb = new StringBuilder();
                    try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream()))) {
                        String line;
                        while ((line = br.readLine()) != null) {
                            sb.append(line);
                        }
                    }
                    JSONObject obj = new JSONObject(sb.toString());
                    if (obj.has("seq")) {
                        seq = obj.optLong("seq", seq < 0 ? 0L : seq);
                    }
                    JSONArray events = obj.optJSONArray("events");
                    if (events != null && events.length() > 0) {
                        for (int i = 0; i < events.length(); i++) {
                            JSONObject ev = events.optJSONObject(i);
                            if (ev == null) continue;
                            final long ts = ev.optLong("timestamp", 0L);
                            // Skip ONLY if live foreground WebSocket bridge or AccessibilityService already committed this exact timestamp
                            if (ts > 0 && !claimEventTimestamp(ts)) {
                                continue;
                            }
                            final String action = ev.optString("action", "text");
                            final String text = ev.optString("text", "");
                            final String keyName = ev.optString("key", "");
                            final int deleteCount = ev.optInt("deleteCount", 0);
                            MAIN_HANDLER.post(() -> applyInput(action, text, keyName, deleteCount));
                        }
                    }
                } else {
                    Thread.sleep(1200);
                }
            } catch (Exception e) {
                if (!pollingActive) break;
                try {
                    Thread.sleep(1000);
                } catch (InterruptedException ie) {
                    break;
                }
            } finally {
                if (conn != null) {
                    try {
                        conn.disconnect();
                    } catch (Exception ignored) {
                    }
                }
                if (activeConn == conn) {
                    activeConn = null;
                }
            }
        }
    }

    @Override
    public View onCreateInputView() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.HORIZONTAL);
        root.setGravity(Gravity.CENTER_VERTICAL);
        root.setBackgroundColor(Color.parseColor("#12131A"));
        int padH = dp(14);
        int padV = dp(10);
        root.setPadding(padH, padV, padH, padV);

        LinearLayout infoCol = new LinearLayout(this);
        infoCol.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams infoParams =
                new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        infoCol.setLayoutParams(infoParams);

        TextView title = new TextView(this);
        title.setText("AD Rusty Remote Keyboard");
        title.setTextColor(Color.parseColor("#F4F4F5"));
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        infoCol.addView(title);

        TextView sub = new TextView(this);
        sub.setText("Ready · Type on your PC");
        sub.setTextColor(Color.parseColor("#A1A1AA"));
        sub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        infoCol.addView(sub);

        root.addView(infoCol);

        Button switchBtn = new Button(this);
        switchBtn.setText("Switch");
        switchBtn.setAllCaps(false);
        switchBtn.setTextColor(Color.WHITE);
        switchBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        switchBtn.setBackgroundColor(Color.parseColor("#EA580C"));
        int btnPadH = dp(12);
        int btnPadV = dp(6);
        switchBtn.setPadding(btnPadH, btnPadV, btnPadH, btnPadV);
        switchBtn.setOnClickListener(v -> {
            try {
                InputMethodManager imm =
                        (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                if (imm != null) {
                    imm.showInputMethodPicker();
                }
            } catch (Exception ignored) {
            }
        });
        root.addView(switchBtn);

        return root;
    }

    private int dp(int value) {
        return Math.round(
                TypedValue.applyDimension(
                        TypedValue.COMPLEX_UNIT_DIP,
                        value,
                        getResources().getDisplayMetrics()
                )
        );
    }

    public static boolean dispatchRemoteInput(
            final String action,
            final String text,
            final String keyName,
            final int deleteCount,
            final long timestamp
    ) {
        final AdRustyKeyboardService svc = activeInstance;
        if (svc == null) {
            return false;
        }
        try {
            if (svc.getCurrentInputConnection() == null) {
                return false;
            }
        } catch (Exception e) {
            return false;
        }
        if (timestamp > 0 && !claimEventTimestamp(timestamp)) {
            return true;
        }
        MAIN_HANDLER.post(() -> svc.applyInput(action, text, keyName, deleteCount));
        return true;
    }

    private void applyInput(String action, String text, String keyName, int deleteCount) {
        InputConnection ic = getCurrentInputConnection();
        if (ic == null) return;

        if ("backspace".equals(action)) {
            int count = Math.max(1, Math.min(64, deleteCount > 0 ? deleteCount : 1));
            CharSequence selected = ic.getSelectedText(0);
            if (!TextUtils.isEmpty(selected)) {
                ic.commitText("", 1);
                if (count > 1) {
                    ic.deleteSurroundingText(count - 1, 0);
                }
            } else {
                ic.deleteSurroundingText(count, 0);
            }
            return;
        }

        if ("text".equals(action)) {
            if (deleteCount > 0) {
                ic.deleteSurroundingText(Math.min(64, deleteCount), 0);
            }
            if (text != null && !text.isEmpty()) {
                ic.commitText(text, 1);
            }
            return;
        }

        if ("combo".equals(action) && keyName != null) {
            String lower = keyName.toLowerCase();
            if ("select_all".equals(lower)) {
                ic.performContextMenuAction(android.R.id.selectAll);
                return;
            }
            if ("copy".equals(lower)) {
                ic.performContextMenuAction(android.R.id.copy);
                return;
            }
            if ("paste".equals(lower)) {
                ic.performContextMenuAction(android.R.id.paste);
                return;
            }
            if ("cut".equals(lower)) {
                ic.performContextMenuAction(android.R.id.cut);
                return;
            }
            if ("undo".equals(lower)) {
                ic.performContextMenuAction(android.R.id.undo);
                return;
            }
        }

        if (keyName == null || keyName.isEmpty()) return;

        switch (keyName) {
            case "Enter": {
                EditorInfo ei = getCurrentInputEditorInfo();
                int imeAction = ei != null ? (ei.imeOptions & EditorInfo.IME_MASK_ACTION) : 0;
                boolean isMultiLine =
                        ei != null && (ei.inputType & EditorInfo.TYPE_TEXT_FLAG_MULTI_LINE) != 0;
                if (!isMultiLine && imeAction != EditorInfo.IME_ACTION_NONE
                        && imeAction != EditorInfo.IME_ACTION_UNSPECIFIED) {
                    ic.performEditorAction(imeAction);
                } else {
                    ic.commitText("\n", 1);
                }
                break;
            }
            case "Space":
            case " ":
                ic.commitText(" ", 1);
                break;
            case "Backspace": {
                CharSequence sel = ic.getSelectedText(0);
                if (!TextUtils.isEmpty(sel)) {
                    ic.commitText("", 1);
                } else {
                    ic.deleteSurroundingText(1, 0);
                }
                break;
            }
            case "Delete":
                ic.deleteSurroundingText(0, 1);
                break;
            case "Tab":
                sendDownUpKeyEvents(KeyEvent.KEYCODE_TAB);
                break;
            case "Escape":
                sendDownUpKeyEvents(KeyEvent.KEYCODE_ESCAPE);
                break;
            case "ArrowUp":
                sendDownUpKeyEvents(KeyEvent.KEYCODE_DPAD_UP);
                break;
            case "ArrowDown":
                sendDownUpKeyEvents(KeyEvent.KEYCODE_DPAD_DOWN);
                break;
            case "ArrowLeft":
                sendDownUpKeyEvents(KeyEvent.KEYCODE_DPAD_LEFT);
                break;
            case "ArrowRight":
                sendDownUpKeyEvents(KeyEvent.KEYCODE_DPAD_RIGHT);
                break;
            case "Home":
                sendDownUpKeyEvents(KeyEvent.KEYCODE_MOVE_HOME);
                break;
            case "End":
                sendDownUpKeyEvents(KeyEvent.KEYCODE_MOVE_END);
                break;
            default:
                if (text != null && !text.isEmpty()) {
                    ic.commitText(text, 1);
                }
                break;
        }
    }
}
