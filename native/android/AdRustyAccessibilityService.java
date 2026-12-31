package com.adrusty.companion;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Path;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;

/**
 * Built-in Android AccessibilityService enabling:
 * 1) Seamless PC -> Phone live typing in ANY Android app (WhatsApp, Chrome, Notes, etc.)
 *    without switching the phone's default keyboard.
 * 2) Remote touch & scroll gestures when mirroring the phone screen to the PC.
 */
public class AdRustyAccessibilityService extends AccessibilityService {
    private static final String PREFS_NAME = "ad_rusty_perm_prefs";
    private static final String KEY_KB_ORIGIN = "remote_kb_origin";
    private static final String KEY_KB_ROOM = "remote_kb_room";
    private static final String KEY_KB_TOKEN = "remote_kb_token";

    private static volatile AdRustyAccessibilityService activeInstance = null;
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());

    private volatile boolean pollingActive = false;
    private Thread pollThread = null;
    private volatile HttpURLConnection activeConn = null;

    public static boolean isServiceConnected() {
        return activeInstance != null;
    }

    public static void notifyEndpointUpdated() {
        AdRustyAccessibilityService svc = activeInstance;
        if (svc != null) {
            svc.restartPoller();
        }
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        activeInstance = this;
        startPoller();
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        // Events keep accessibility window tree fresh; no heavy processing required here.
    }

    @Override
    public void onInterrupt() {
    }

    @Override
    public void onDestroy() {
        stopPoller();
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.onDestroy();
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
        pollThread = new Thread(this::runPollLoop, "ad-rusty-a11y-kb-poll");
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
            } catch (Throwable ignored) {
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
                            // If AD Rusty's dedicated IME is currently active, let IME handle it directly
                            if (AdRustyKeyboardService.hasActiveInputConnection()) {
                                continue;
                            }
                            // Only handle external apps via Accessibility; AD Rusty's own WebView handles internal DOM inputs
                            if (isOwnAppInForeground()) {
                                continue;
                            }
                            final long ts = ev.optLong("timestamp", 0L);
                            if (ts > 0 && !AdRustyKeyboardService.claimEventTimestamp(ts)) {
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
                    } catch (Throwable ignored) {
                    }
                }
                if (activeConn == conn) {
                    activeConn = null;
                }
            }
        }
    }

    private boolean isOwnAppInForeground() {
        try {
            AccessibilityNodeInfo root = getRootInActiveWindow();
            if (root == null) return false;
            CharSequence pkg = root.getPackageName();
            boolean own = pkg != null && getPackageName().equals(pkg.toString());
            root.recycle();
            return own;
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static boolean dispatchRemoteInput(
            final String action,
            final String text,
            final String keyName,
            final int deleteCount,
            final long timestamp
    ) {
        final AdRustyAccessibilityService svc = activeInstance;
        if (svc == null) {
            return false;
        }
        // Let AD Rusty's own WebView DOM handle typing when AD Rusty itself is in foreground
        if (svc.isOwnAppInForeground()) {
            return false;
        }
        if (timestamp > 0 && !AdRustyKeyboardService.claimEventTimestamp(timestamp)) {
            return true;
        }
        MAIN_HANDLER.post(() -> svc.applyInput(action, text, keyName, deleteCount));
        return true;
    }

    private AccessibilityNodeInfo findEditableTargetNode() {
        try {
            AccessibilityNodeInfo focused = findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
            if (focused != null) {
                if (focused.isEditable()) {
                    return focused;
                }
                focused.recycle();
            }
        } catch (Throwable ignored) {
        }

        AccessibilityNodeInfo root = null;
        try {
            root = getRootInActiveWindow();
            if (root == null) return null;
            AccessibilityNodeInfo found = findFocusedEditableRecursive(root, true);
            if (found == null) {
                found = findFocusedEditableRecursive(root, false);
            }
            return found;
        } catch (Throwable ignored) {
            return null;
        } finally {
            if (root != null) {
                try {
                    root.recycle();
                } catch (Throwable ignored) {
                }
            }
        }
    }

    private AccessibilityNodeInfo findFocusedEditableRecursive(AccessibilityNodeInfo node, boolean requireFocused) {
        if (node == null) return null;
        if (node.isEditable() && node.isVisibleToUser() && (!requireFocused || node.isFocused())) {
            return AccessibilityNodeInfo.obtain(node);
        }
        int count = node.getChildCount();
        for (int i = 0; i < count; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child == null) continue;
            AccessibilityNodeInfo match = findFocusedEditableRecursive(child, requireFocused);
            child.recycle();
            if (match != null) return match;
        }
        return null;
    }

    private void applyInput(String action, String text, String keyName, int deleteCount) {
        if ("Escape".equals(keyName)) {
            try {
                performGlobalAction(GLOBAL_ACTION_BACK);
            } catch (Throwable ignored) {
            }
            return;
        }

        AccessibilityNodeInfo node = findEditableTargetNode();
        if (node == null) return;
        try {
            if ("combo".equals(action) && keyName != null) {
                String lower = keyName.toLowerCase();
                if ("copy".equals(lower)) {
                    node.performAction(AccessibilityNodeInfo.ACTION_COPY);
                    return;
                }
                if ("paste".equals(lower)) {
                    node.performAction(AccessibilityNodeInfo.ACTION_PASTE);
                    return;
                }
                if ("cut".equals(lower)) {
                    node.performAction(AccessibilityNodeInfo.ACTION_CUT);
                    return;
                }
                if ("select_all".equals(lower)) {
                    String current = readNodeText(node);
                    Bundle sel = new Bundle();
                    sel.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, 0);
                    sel.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, current.length());
                    node.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, sel);
                    return;
                }
            }

            if ("Enter".equals(keyName)) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    boolean handled = node.performAction(
                            AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.getId()
                    );
                    if (handled) return;
                }
                replaceSelectionText(node, "\n", 0);
                return;
            }

            if ("backspace".equals(action) || "Backspace".equals(keyName)) {
                int count = Math.max(1, Math.min(64, deleteCount > 0 ? deleteCount : 1));
                replaceSelectionText(node, "", count);
                return;
            }

            if ("Delete".equals(keyName)) {
                deleteForward(node);
                return;
            }

            if ("Space".equals(keyName) || " ".equals(keyName)) {
                replaceSelectionText(node, " ", 0);
                return;
            }

            if ("text".equals(action)) {
                replaceSelectionText(node, text != null ? text : "", Math.max(0, Math.min(64, deleteCount)));
                return;
            }

            if ("ArrowLeft".equals(keyName) || "ArrowRight".equals(keyName)
                    || "Home".equals(keyName) || "End".equals(keyName)) {
                String current = readNodeText(node);
                int pos = node.getTextSelectionStart();
                if (pos < 0 || pos > current.length()) pos = current.length();
                if ("ArrowLeft".equals(keyName)) pos = Math.max(0, pos - 1);
                else if ("ArrowRight".equals(keyName)) pos = Math.min(current.length(), pos + 1);
                else if ("Home".equals(keyName)) pos = 0;
                else if ("End".equals(keyName)) pos = current.length();
                Bundle sel = new Bundle();
                sel.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, pos);
                sel.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, pos);
                node.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, sel);
                return;
            }

            if (text != null && !text.isEmpty()) {
                replaceSelectionText(node, text, 0);
            }
        } catch (Throwable ignored) {
        } finally {
            try {
                node.recycle();
            } catch (Throwable ignored) {
            }
        }
    }

    private String readNodeText(AccessibilityNodeInfo node) {
        CharSequence raw = node.getText();
        boolean isHint = false;
        CharSequence hint = null;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                isHint = node.isShowingHintText();
                hint = node.getHintText();
            } catch (Throwable ignored) {
            }
        }
        if (raw == null || isHint) return "";
        String s = raw.toString();
        if (hint != null && s.equals(hint.toString())) return "";
        return s;
    }

    private void replaceSelectionText(AccessibilityNodeInfo node, String insert, int deleteBefore) {
        String current = readNodeText(node);
        int selStart = node.getTextSelectionStart();
        int selEnd = node.getTextSelectionEnd();
        if (selStart < 0 || selStart > current.length()) selStart = current.length();
        if (selEnd < 0 || selEnd > current.length()) selEnd = selStart;
        if (selStart > selEnd) {
            int tmp = selStart;
            selStart = selEnd;
            selEnd = tmp;
        }

        int cutStart = selStart;
        if (selEnd > selStart) {
            if (deleteBefore > 1) {
                cutStart = Math.max(0, selStart - (deleteBefore - 1));
            }
        } else if (deleteBefore > 0) {
            cutStart = Math.max(0, selStart - deleteBefore);
        }

        String safeInsert = insert != null ? insert : "";
        String updated = current.substring(0, cutStart) + safeInsert + current.substring(selEnd);
        int nextCaret = cutStart + safeInsert.length();

        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, updated);
        node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);

        Bundle sel = new Bundle();
        sel.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, nextCaret);
        sel.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, nextCaret);
        node.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, sel);
    }

    private void deleteForward(AccessibilityNodeInfo node) {
        String current = readNodeText(node);
        int selStart = node.getTextSelectionStart();
        int selEnd = node.getTextSelectionEnd();
        if (selStart < 0 || selStart > current.length()) selStart = current.length();
        if (selEnd < 0 || selEnd > current.length()) selEnd = selStart;
        if (selStart > selEnd) {
            int tmp = selStart;
            selStart = selEnd;
            selEnd = tmp;
        }
        if (selEnd == selStart && selEnd < current.length()) {
            selEnd = selEnd + 1;
        }
        if (selEnd <= selStart) return;

        String updated = current.substring(0, selStart) + current.substring(selEnd);
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, updated);
        node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);

        Bundle sel = new Bundle();
        sel.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, selStart);
        sel.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, selStart);
        node.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, sel);
    }

    public static boolean dispatchRemoteTouch(
            final float xRatio,
            final float yRatio,
            final String kind,
            final float scrollY
    ) {
        final AdRustyAccessibilityService svc = activeInstance;
        if (svc == null) return false;
        MAIN_HANDLER.post(() -> svc.performRemoteGesture(xRatio, yRatio, kind, scrollY));
        return true;
    }

    public static boolean dispatchRemoteSwipe(
            final float x1Ratio,
            final float y1Ratio,
            final float x2Ratio,
            final float y2Ratio,
            final int durationMs
    ) {
        final AdRustyAccessibilityService svc = activeInstance;
        if (svc == null) return false;
        MAIN_HANDLER.post(() -> svc.performRemoteSwipe(x1Ratio, y1Ratio, x2Ratio, y2Ratio, durationMs));
        return true;
    }

    private void performRemoteSwipe(
            float x1Ratio,
            float y1Ratio,
            float x2Ratio,
            float y2Ratio,
            int durationMs
    ) {
        try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
            WindowManager wm = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
            if (wm == null) return;
            DisplayMetrics dm = new DisplayMetrics();
            wm.getDefaultDisplay().getRealMetrics(dm);
            float w = Math.max(1f, dm.widthPixels);
            float h = Math.max(1f, dm.heightPixels);
            float x1 = Math.max(2f, Math.min(w - 2f, x1Ratio * w));
            float y1 = Math.max(2f, Math.min(h - 2f, y1Ratio * h));
            float x2 = Math.max(2f, Math.min(w - 2f, x2Ratio * w));
            float y2 = Math.max(2f, Math.min(h - 2f, y2Ratio * h));
            int dur = Math.max(45, Math.min(900, durationMs));
            Path path = new Path();
            path.moveTo(x1, y1);
            path.lineTo(x2, y2);
            GestureDescription gesture = new GestureDescription.Builder()
                    .addStroke(new GestureDescription.StrokeDescription(path, 0, dur))
                    .build();
            dispatchGesture(gesture, null, null);
        } catch (Throwable ignored) {
        }
    }

    private void performRemoteGesture(float xRatio, float yRatio, String kind, float scrollY) {
        try {
            if ("back".equals(kind)) {
                performGlobalAction(GLOBAL_ACTION_BACK);
                return;
            }
            if ("home".equals(kind)) {
                performGlobalAction(GLOBAL_ACTION_HOME);
                return;
            }
            if ("recents".equals(kind)) {
                performGlobalAction(GLOBAL_ACTION_RECENTS);
                return;
            }
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;

            WindowManager wm = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
            if (wm == null) return;
            DisplayMetrics dm = new DisplayMetrics();
            wm.getDefaultDisplay().getRealMetrics(dm);
            float w = Math.max(1f, dm.widthPixels);
            float h = Math.max(1f, dm.heightPixels);
            float x = Math.max(2f, Math.min(w - 2f, xRatio * w));
            float y = Math.max(2f, Math.min(h - 2f, yRatio * h));

            if ("wheel".equals(kind) || "scroll".equals(kind)) {
                float delta = Math.max(-460f, Math.min(460f, -scrollY * 1.55f));
                if (Math.abs(delta) < 12f) delta = scrollY >= 0 ? -200f : 200f;
                float endY = Math.max(2f, Math.min(h - 2f, y + delta));
                Path path = new Path();
                path.moveTo(x, y);
                path.lineTo(x, endY);
                GestureDescription gesture = new GestureDescription.Builder()
                        .addStroke(new GestureDescription.StrokeDescription(path, 0, 120))
                        .build();
                dispatchGesture(gesture, null, null);
                return;
            }

            if ("click".equals(kind) || "tap".equals(kind) || "down".equals(kind)) {
                Path path = new Path();
                path.moveTo(x, y);
                GestureDescription gesture = new GestureDescription.Builder()
                        .addStroke(new GestureDescription.StrokeDescription(path, 0, 32))
                        .build();
                dispatchGesture(gesture, null, null);
            }
        } catch (Throwable ignored) {
        }
    }

    public interface ToggleCallback {
        void onResult(boolean ok, String detail);
    }

    /**
     * Silently toggles a Quick Settings / Control Center tile (Wi-Fi, Bluetooth, DND, Airplane, Power Saver)
     * directly on Android 10-16 without opening Settings:
     * - Checks standard Quick Settings (page 1 & page 2), then falls back to top-right split Control Center
     *   pull-down (Honor MagicOS, Huawei EMUI, Xiaomi HyperOS, OneUI).
     * - Uses 2-pass word-boundary then substring matching + desired-state guard.
     * - Clicks via ACTION_CLICK first, falling back to real dispatchGesture center-tap for custom OEM capsules.
     * - Reports honest boolean result so callers revert immediately if a tile wasn't found.
     */
    public static boolean toggleQuickSettingTile(
            final String[] matchTokens,
            final Boolean desiredEnabled,
            final ToggleCallback callback
    ) {
        final AdRustyAccessibilityService svc = activeInstance;
        if (svc == null || matchTokens == null || matchTokens.length == 0) {
            return false;
        }
        MAIN_HANDLER.post(() -> {
            try {
                svc.performGlobalAction(GLOBAL_ACTION_QUICK_SETTINGS);
                MAIN_HANDLER.postDelayed(() -> {
                    int outcome = svc.tryClickQuickTileWithState(matchTokens, desiredEnabled);
                    if (outcome != 0) {
                        svc.dismissShadeAndReport(outcome == 1, outcome == 2, null, callback);
                        return;
                    }
                    // Try Quick Settings page 2
                    svc.performRemoteSwipe(0.84f, 0.28f, 0.14f, 0.28f, 220);
                    MAIN_HANDLER.postDelayed(() -> {
                        int outcome2 = svc.tryClickQuickTileWithState(matchTokens, desiredEnabled);
                        if (outcome2 != 0) {
                            svc.dismissShadeAndReport(outcome2 == 1, outcome2 == 2, null, callback);
                            return;
                        }
                        // Collapse and try Honor MagicOS / HyperOS / OneUI top-right split Control Center pull-down
                        svc.collapseShade();
                        MAIN_HANDLER.postDelayed(() -> {
                            svc.performRemoteSwipe(0.86f, 0.01f, 0.86f, 0.44f, 240);
                            MAIN_HANDLER.postDelayed(() -> {
                                int ccOutcome = svc.tryClickQuickTileWithState(matchTokens, desiredEnabled);
                                if (ccOutcome != 0) {
                                    svc.dismissShadeAndReport(ccOutcome == 1, ccOutcome == 2, null, callback);
                                    return;
                                }
                                svc.performRemoteSwipe(0.84f, 0.30f, 0.14f, 0.30f, 220);
                                MAIN_HANDLER.postDelayed(() -> {
                                    int ccOutcome2 = svc.tryClickQuickTileWithState(matchTokens, desiredEnabled);
                                    svc.dismissShadeAndReport(
                                            ccOutcome2 == 1,
                                            ccOutcome2 == 2,
                                            ccOutcome2 == 0 ? "Tile not visible in Quick Settings or Control Center" : null,
                                            callback
                                    );
                                }, 420);
                            }, 460);
                        }, 300);
                    }, 400);
                }, 460);
            } catch (Throwable t) {
                if (callback != null) {
                    MAIN_HANDLER.post(() -> callback.onResult(false, "Quick Settings toggle failed"));
                }
            }
        });
        return true;
    }

    // Backwards-compatible overload
    public static boolean toggleQuickSettingTile(final String[] matchTokens, final Runnable onDone) {
        return toggleQuickSettingTile(matchTokens, null, (ok, detail) -> {
            if (onDone != null) onDone.run();
        });
    }

    private void collapseShade() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                performGlobalAction(GLOBAL_ACTION_DISMISS_NOTIFICATION_SHADE);
            } else {
                performGlobalAction(GLOBAL_ACTION_BACK);
            }
        } catch (Throwable ignored) {
            try { performGlobalAction(GLOBAL_ACTION_BACK); } catch (Throwable ignored2) {}
        }
    }

    private void dismissShadeAndReport(
            final boolean didClick,
            final boolean alreadyMatched,
            final String failDetail,
            final ToggleCallback callback
    ) {
        MAIN_HANDLER.postDelayed(() -> {
            collapseShade();
            if (callback != null) {
                final boolean ok = didClick || alreadyMatched;
                MAIN_HANDLER.postDelayed(
                        () -> callback.onResult(ok, ok ? null : failDetail),
                        didClick ? 560 : 200
                );
                if (didClick) {
                    MAIN_HANDLER.postDelayed(() -> callback.onResult(true, null), 1400);
                }
            }
        }, didClick ? 360 : 120);
    }

    /**
     * Returns: 1 = clicked tile, 2 = already in desired state, 0 = not found.
     */
    private int tryClickQuickTileWithState(String[] matchTokens, Boolean desiredEnabled) {
        try {
            java.util.List<android.view.accessibility.AccessibilityWindowInfo> windows = getWindows();
            // Pass 1: exact / word-boundary match across all interactive windows (avoids hitting "Wi-Fi Hotspot")
            if (windows != null) {
                for (android.view.accessibility.AccessibilityWindowInfo win : windows) {
                    if (win == null) continue;
                    AccessibilityNodeInfo root = win.getRoot();
                    if (root == null) continue;
                    try {
                        int res = searchAndClickTileNode(root, matchTokens, desiredEnabled, true);
                        if (res != 0) return res;
                    } finally {
                        try { root.recycle(); } catch (Throwable ignored) {}
                    }
                }
                // Pass 2: substring fallback
                for (android.view.accessibility.AccessibilityWindowInfo win : windows) {
                    if (win == null) continue;
                    AccessibilityNodeInfo root = win.getRoot();
                    if (root == null) continue;
                    try {
                        int res = searchAndClickTileNode(root, matchTokens, desiredEnabled, false);
                        if (res != 0) return res;
                    } finally {
                        try { root.recycle(); } catch (Throwable ignored) {}
                    }
                }
            }
            AccessibilityNodeInfo activeRoot = getRootInActiveWindow();
            if (activeRoot != null) {
                try {
                    int res = searchAndClickTileNode(activeRoot, matchTokens, desiredEnabled, true);
                    if (res != 0) return res;
                    return searchAndClickTileNode(activeRoot, matchTokens, desiredEnabled, false);
                } finally {
                    try { activeRoot.recycle(); } catch (Throwable ignored) {}
                }
            }
        } catch (Throwable ignored) {
        }
        return 0;
    }

    private static boolean tokenMatchesText(String hay, String token, boolean strict) {
        if (hay.isEmpty() || token.isEmpty()) return false;
        if (hay.equals(token)) return true;
        if (!strict) return hay.contains(token);
        // Word-boundary or comma/newline separated match (e.g. "wi-fi, on")
        int idx = hay.indexOf(token);
        while (idx >= 0) {
            boolean startOk = idx == 0 || !Character.isLetterOrDigit(hay.charAt(idx - 1));
            int end = idx + token.length();
            boolean endOk = end == hay.length() || !Character.isLetterOrDigit(hay.charAt(end));
            if (startOk && endOk) return true;
            idx = hay.indexOf(token, idx + 1);
        }
        return false;
    }

    private static Boolean inferTileEnabled(AccessibilityNodeInfo node, String desc, String stateDesc) {
        try {
            if (node.isCheckable()) return node.isChecked();
        } catch (Throwable ignored) {}
        String combined = (stateDesc + " " + desc).toLowerCase(java.util.Locale.ROOT);
        if (combined.contains(", on") || combined.endsWith(" on") || combined.contains("enabled")
                || combined.contains("active") || combined.contains("مفعل") || combined.contains("قيد التشغيل")) {
            return true;
        }
        if (combined.contains(", off") || combined.endsWith(" off") || combined.contains("disabled")
                || combined.contains("معطل") || combined.contains("متوقف")) {
            return false;
        }
        return null;
    }

    private boolean tapNodeCenter(AccessibilityNodeInfo node) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false;
        try {
            android.graphics.Rect rect = new android.graphics.Rect();
            node.getBoundsInScreen(rect);
            if (rect.width() <= 4 || rect.height() <= 4) return false;
            float cx = rect.exactCenterX();
            float cy = rect.exactCenterY();
            if (cx <= 2f || cy <= 2f) return false;
            Path path = new Path();
            path.moveTo(cx, cy);
            GestureDescription gesture = new GestureDescription.Builder()
                    .addStroke(new GestureDescription.StrokeDescription(path, 0, 50))
                    .build();
            return dispatchGesture(gesture, null, null);
        } catch (Throwable ignored) {
            return false;
        }
    }

    private int searchAndClickTileNode(
            AccessibilityNodeInfo node,
            String[] matchTokens,
            Boolean desiredEnabled,
            boolean strict
    ) {
        if (node == null) return 0;
        try {
            String desc = node.getContentDescription() != null
                    ? node.getContentDescription().toString().toLowerCase(java.util.Locale.ROOT)
                    : "";
            String text = node.getText() != null
                    ? node.getText().toString().toLowerCase(java.util.Locale.ROOT)
                    : "";
            String stateDesc = "";
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && node.getStateDescription() != null) {
                stateDesc = node.getStateDescription().toString().toLowerCase(java.util.Locale.ROOT);
            }
            // Skip own app window nodes so we never click our own UI
            CharSequence pkg = node.getPackageName();
            if (pkg != null && getPackageName().equals(pkg.toString())) {
                return 0;
            }
            boolean hit = false;
            for (String tok : matchTokens) {
                if (tok == null || tok.isEmpty()) continue;
                String low = tok.toLowerCase(java.util.Locale.ROOT);
                if (tokenMatchesText(desc, low, strict)
                        || tokenMatchesText(text, low, strict)
                        || tokenMatchesText(stateDesc, low, strict)) {
                    // Reject obvious false positives for Wi-Fi
                    if ((low.equals("wi-fi") || low.equals("wifi"))
                            && (desc.contains("hotspot") || text.contains("hotspot")
                                    || desc.contains("calling") || text.contains("calling"))) {
                        continue;
                    }
                    hit = true;
                    break;
                }
            }
            if (hit) {
                AccessibilityNodeInfo target = node;
                int climb = 0;
                while (target != null && !target.isClickable() && climb < 7) {
                    target = target.getParent();
                    climb++;
                }
                if (desiredEnabled != null) {
                    Boolean curState = inferTileEnabled(target != null ? target : node, desc, stateDesc);
                    if (curState != null && curState.booleanValue() == desiredEnabled.booleanValue()) {
                        return 2;
                    }
                }
                if (target != null && target.isClickable()) {
                    if (target.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                        return 1;
                    }
                    if (tapNodeCenter(target)) {
                        return 1;
                    }
                }
                if (tapNodeCenter(node)) {
                    return 1;
                }
            }
            int count = node.getChildCount();
            for (int i = 0; i < count; i++) {
                AccessibilityNodeInfo child = node.getChild(i);
                if (child == null) continue;
                int found = searchAndClickTileNode(child, matchTokens, desiredEnabled, strict);
                try { child.recycle(); } catch (Throwable ignored) {}
                if (found != 0) {
                    return found;
                }
            }
        } catch (Throwable ignored) {
        }
        return 0;
    }
}
