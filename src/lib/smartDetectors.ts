import type { HandoffKind } from '../types/rusty';

export interface ParsedHandoffInput {
  url: string;
  title: string;
  kind: HandoffKind;
  timestampSec?: number;
}

export function formatSecondsClock(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function parseClockToSeconds(raw: string): number | undefined {
  const clean = raw.trim().toLowerCase();
  if (!clean) return undefined;
  if (/^\d+s?$/.test(clean)) {
    const n = parseInt(clean, 10);
    return Number.isFinite(n) && n > 0 ? n : undefined;
  }
  // Support 1h2m3s style
  const hms = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(clean);
  if (hms && (hms[1] || hms[2] || hms[3])) {
    const total =
      (parseInt(hms[1] || '0', 10) || 0) * 3600 +
      (parseInt(hms[2] || '0', 10) || 0) * 60 +
      (parseInt(hms[3] || '0', 10) || 0);
    return total > 0 ? total : undefined;
  }
  // Support mm:ss or hh:mm:ss
  const parts = clean.split(':').map((p) => parseInt(p, 10));
  if (parts.every((n) => Number.isFinite(n) && n >= 0)) {
    if (parts.length === 2) {
      const total = parts[0] * 60 + parts[1];
      return total > 0 ? total : undefined;
    }
    if (parts.length === 3) {
      const total = parts[0] * 3600 + parts[1] * 60 + parts[2];
      return total > 0 ? total : undefined;
    }
  }
  return undefined;
}

export function extractFirstUrl(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/https?:\/\/[^\s<>"']+/i);
  if (match) return match[0].replace(/[),.;]+$/, '');
  if (/^(www\.|youtu\.be\/|youtube\.com\/|maps\.google\.|maps\.app\.goo\.gl\/)/i.test(trimmed)) {
    const token = trimmed.split(/\s+/)[0];
    return `https://${token}`;
  }
  return null;
}

export function isYouTubeUrl(url: string): boolean {
  try {
    const u = new URL(url);
    const h = u.hostname.toLowerCase();
    return h === 'youtu.be' || h.endsWith('youtube.com');
  } catch {
    return false;
  }
}

export function applyYouTubeTimestamp(url: string, timestampSec?: number): string {
  if (!timestampSec || timestampSec <= 0 || !isYouTubeUrl(url)) return url;
  try {
    const u = new URL(url);
    u.searchParams.set('t', `${Math.round(timestampSec)}s`);
    return u.toString();
  } catch {
    return url;
  }
}

export function parseHandoffInput(rawInput: string, overrideTitle?: string, overrideTimestamp?: string): ParsedHandoffInput | null {
  const extracted = extractFirstUrl(rawInput);
  if (!extracted) return null;

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(extracted);
  } catch {
    return null;
  }

  const host = parsedUrl.hostname.toLowerCase().replace(/^www\./, '');
  const pathLower = parsedUrl.pathname.toLowerCase();

  let kind: HandoffKind = 'link';
  let timestampSec: number | undefined;

  if (host === 'youtu.be' || host.endsWith('youtube.com')) {
    kind = 'youtube';
    const tParam = parsedUrl.searchParams.get('t') || parsedUrl.searchParams.get('start') || '';
    timestampSec = parseClockToSeconds(tParam);
  } else if (
    host === 'maps.app.goo.gl' ||
    host.startsWith('maps.google.') ||
    (host.includes('google.') && pathLower.startsWith('/maps'))
  ) {
    kind = 'maps';
  } else if (pathLower.endsWith('.pdf') || parsedUrl.search.toLowerCase().includes('.pdf')) {
    kind = 'pdf';
  } else if (/\.(docx?|xlsx?|pptx?|zip|apk|mp4|png|jpe?g)$/i.test(pathLower)) {
    kind = 'file';
  } else if (pathLower.length > 2 && pathLower !== '/') {
    kind = 'article';
  }

  const overrideSec = overrideTimestamp ? parseClockToSeconds(overrideTimestamp) : undefined;
  const finalSec = overrideSec ?? timestampSec;
  const finalUrl = kind === 'youtube' && finalSec ? applyYouTubeTimestamp(parsedUrl.toString(), finalSec) : parsedUrl.toString();

  // Derive a clean human title if none provided
  const textWithoutUrl = rawInput.replace(extracted, '').trim().replace(/^[-–—:|]+|[-–—:|]+$/g, '').trim();
  let title = (overrideTitle || '').trim() || textWithoutUrl;

  if (!title) {
    if (kind === 'youtube') {
      title = finalSec ? `YouTube Video (${formatSecondsClock(finalSec)})` : 'YouTube Video';
    } else if (kind === 'maps') {
      const placeMatch = /\/maps\/place\/([^/]+)/i.exec(parsedUrl.pathname);
      title = placeMatch
        ? decodeURIComponent(placeMatch[1].replace(/\+/g, ' '))
        : 'Google Maps Location';
    } else if (kind === 'pdf') {
      const file = decodeURIComponent(parsedUrl.pathname.split('/').pop() || 'Document.pdf');
      title = file;
    } else {
      const seg = parsedUrl.pathname
        .split('/')
        .filter(Boolean)
        .pop();
      title = seg
        ? `${host} · ${decodeURIComponent(seg).replace(/[-_]+/g, ' ').slice(0, 64)}`
        : host;
    }
  }

  return {
    url: finalUrl,
    title: title.slice(0, 140),
    kind,
    timestampSec: finalSec,
  };
}

/**
 * Extracts a 4-to-8 digit OTP / 2FA verification code locally from SMS or app notification text.
 * Rejects common non-OTP numbers like prices, years, or phone numbers.
 */
export function extractOtpCode(rawText: string): string | null {
  const text = (rawText || '').trim();
  if (!text) return null;

  // Direct standalone code (e.g. user typed/pasted just "482910" or "G-482910")
  const standalone = /^(?:G-)?(\d{4,8})$/i.exec(text.replace(/\s+/g, ''));
  if (standalone) {
    return text.toUpperCase().startsWith('G-') ? `G-${standalone[1]}` : standalone[1];
  }

  // Google-style G-XXXXXX code
  const gMatch = /\bG-(\d{6})\b/i.exec(text);
  if (gMatch) return `G-${gMatch[1]}`;

  // Keyword-anchored code: "code is 482910", "OTP: 482 910", "verification code 482910", "pin 8492"
  const anchored =
    /(?:code|otp|pin|passcode|token|verify|verification|security|login|auth|password|2fa|confirm|one[- ]time)[^0-9\n]{0,28}\b(\d{3}[\s-]?\d{3}|\d{4,8})\b/i.exec(
      text
    );
  if (anchored) {
    return anchored[1].replace(/[\s-]+/g, '');
  }

  // Reverse anchor: "482910 is your verification code"
  const reverse =
    /\b(\d{3}[\s-]?\d{3}|\d{4,8})\b[^.\n]{0,36}(?:is your|verification|security|login|otp|code|passcode|valid for|expires)/i.exec(
      text
    );
  if (reverse) {
    return reverse[1].replace(/[\s-]+/g, '');
  }

  // Fallback: 6-digit standalone number (most universal 2FA length) not preceded by currency/year context
  const sixDigit = /(?<![$€£+\d])(\d{6})(?!\d)/.exec(text);
  if (sixDigit) return sixDigit[1];

  return null;
}
