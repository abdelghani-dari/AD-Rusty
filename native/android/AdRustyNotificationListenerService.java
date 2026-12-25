package com.adrusty.companion;

import android.app.Notification;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.text.TextUtils;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Listens for incoming SMS / authenticator / email notifications containing one-time
 * verification codes (OTP / 2FA) and relays them directly to AD Rusty's WebView so
 * they appear immediately on the paired PC.
 */
public class AdRustyNotificationListenerService extends NotificationListenerService {
    private static final Pattern OTP_KEYWORD_PATTERN = Pattern.compile(
        "(?i)\\b(otp|code|verify|verification|passcode|pin|2fa|mfa|security|login|sign[\\s-]?in|auth|token|confirm|one[\\s-]?time|v[eé]rification|connexion|c[oó]digo|رمز|كود|التحقق|تحقق|تأكيد|دخول)\\b"
    );
    private static final Pattern OTP_GROUPED_PATTERN = Pattern.compile(
        "(?<![A-Za-z0-9])(\\d{3}[\\s-]\\d{3}|\\d{4}[\\s-]\\d{4})(?![A-Za-z0-9])"
    );
    private static final Pattern OTP_DIGITS_PATTERN = Pattern.compile(
        "(?<![A-Za-z0-9])(\\d{4,8})(?![A-Za-z0-9])"
    );

    private static volatile String lastOtpCode = "";
    private static volatile long lastOtpTimestampMs = 0L;

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        try {
            String pkg = sbn.getPackageName();
            if (TextUtils.isEmpty(pkg) || pkg.equals(getPackageName())) {
                return;
            }
            Notification notification = sbn.getNotification();
            if (notification == null) return;
            if ((notification.flags & Notification.FLAG_ONGOING_EVENT) != 0) {
                return;
            }
            if ((notification.flags & Notification.FLAG_GROUP_SUMMARY) != 0) {
                return;
            }

            Bundle extras = notification.extras;
            if (extras == null) return;

            String title = safeCharSeq(extras.getCharSequence(Notification.EXTRA_TITLE));
            String text = safeCharSeq(extras.getCharSequence(Notification.EXTRA_TEXT));
            String bigText = safeCharSeq(extras.getCharSequence(Notification.EXTRA_BIG_TEXT));
            String subText = safeCharSeq(extras.getCharSequence(Notification.EXTRA_SUB_TEXT));

            String body = !bigText.isEmpty() ? bigText : text;
            String combined = (title + " " + body + " " + subText).trim();
            if (combined.length() < 4) return;

            String code = extractOtpCode(combined);
            if (code == null) return;

            long now = System.currentTimeMillis();
            if (code.equals(lastOtpCode) && (now - lastOtpTimestampMs) < 25000L) {
                return;
            }
            lastOtpCode = code;
            lastOtpTimestampMs = now;

            String appName = resolveAppLabel(pkg);
            String sender = !title.isEmpty() ? title : appName;
            String preview = !body.isEmpty() ? body : title;
            if (preview.length() > 220) {
                preview = preview.substring(0, 220);
            }

            MainActivity.dispatchNativeOtp(code, sender, appName, preview);
        } catch (Throwable ignored) {
        }
    }

    private String resolveAppLabel(String pkg) {
        try {
            PackageManager pm = getPackageManager();
            ApplicationInfo ai = pm.getApplicationInfo(pkg, 0);
            CharSequence label = pm.getApplicationLabel(ai);
            if (!TextUtils.isEmpty(label)) {
                return label.toString().trim();
            }
        } catch (Throwable ignored) {
        }
        return pkg;
    }

    private static String safeCharSeq(CharSequence cs) {
        return cs == null ? "" : cs.toString().trim();
    }

    private static boolean isLikelyYear(String digits) {
        if (digits.length() != 4) return false;
        try {
            int val = Integer.parseInt(digits);
            return val >= 1900 && val <= 2099;
        } catch (NumberFormatException e) {
            return false;
        }
    }

    private static String extractOtpCode(String text) {
        if (TextUtils.isEmpty(text)) return null;
        boolean hasKeyword = OTP_KEYWORD_PATTERN.matcher(text).find();

        // Check grouped codes like "123-456" or "123 456"
        Matcher gm = OTP_GROUPED_PATTERN.matcher(text);
        if (gm.find()) {
            String normalized = gm.group(1).replaceAll("[\\s-]+", "");
            if (normalized.length() >= 6 && normalized.length() <= 8) {
                if (hasKeyword || normalized.length() == 6) {
                    return normalized;
                }
            }
        }

        // Check contiguous 4-8 digit codes when an OTP/security keyword is present
        if (hasKeyword) {
            Matcher dm = OTP_DIGITS_PATTERN.matcher(text);
            String fallbackFourDigit = null;
            while (dm.find()) {
                String candidate = dm.group(1);
                if (isLikelyYear(candidate)) continue;
                // Prefer 6-digit OTPs immediately
                if (candidate.length() == 6) {
                    return candidate;
                }
                if (candidate.length() >= 5 && candidate.length() <= 8) {
                    return candidate;
                }
                if (candidate.length() == 4 && fallbackFourDigit == null) {
                    fallbackFourDigit = candidate;
                }
            }
            if (fallbackFourDigit != null) {
                return fallbackFourDigit;
            }
        }

        // Fallback: short standalone 6-digit code message (e.g. "G-123456" or "Your code: 492018")
        String lower = text.toLowerCase(Locale.ROOT);
        if (lower.startsWith("g-") || lower.contains("g-")) {
            Matcher gCode = Pattern.compile("(?i)\\bg-(\\d{6})\\b").matcher(text);
            if (gCode.find()) {
                return gCode.group(1);
            }
        }

        return null;
    }
}
