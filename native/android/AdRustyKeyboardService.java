package com.adrusty.companion;

import android.content.Context;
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

/**
 * Built-in Android InputMethodService allowing real-time PC -> Phone typing
 * directly into any Android application (WhatsApp, Chrome, Notes, etc.).
 */
public class AdRustyKeyboardService extends InputMethodService {
    private static volatile AdRustyKeyboardService activeInstance = null;
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());

    @Override
    public void onCreate() {
        super.onCreate();
        activeInstance = this;
    }

    @Override
    public void onDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.onDestroy();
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
        sub.setText("Type on your PC to enter text here");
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
            final int deleteCount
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
