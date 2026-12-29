import type { PeerRole } from '../types/rusty';
import { getAndroidRealDeviceName } from './nativePermissions';

const DEVICE_NAME_STORAGE_KEY = 'ad_rusty_custom_device_name_v1';
const DEVICE_UID_STORAGE_KEY = 'ad_rusty_device_uid_v1';

export function getStableDeviceUid(): string {
  try {
    const existing = (localStorage.getItem(DEVICE_UID_STORAGE_KEY) || '').trim();
    if (/^[a-f0-9]{24,48}$/i.test(existing)) {
      return existing.toLowerCase();
    }
  } catch {
    // Ignore storage read failure
  }
  let generated = '';
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      generated = Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below
  }
  if (!generated) {
    generated = `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}${Math.random().toString(16).slice(2)}`
      .replace(/[^a-f0-9]/gi, '')
      .slice(0, 32)
      .padEnd(32, '0');
  }
  try {
    localStorage.setItem(DEVICE_UID_STORAGE_KEY, generated);
  } catch {
    // Ignore quota failure
  }
  return generated;
}

const MODEL_BRAND_MAP: Array<[RegExp, string]> = [
  [/^SM-S928/i, 'Samsung Galaxy S24 Ultra'],
  [/^SM-S926/i, 'Samsung Galaxy S24+'],
  [/^SM-S921/i, 'Samsung Galaxy S24'],
  [/^SM-S918/i, 'Samsung Galaxy S23 Ultra'],
  [/^SM-S911/i, 'Samsung Galaxy S23'],
  [/^SM-S908/i, 'Samsung Galaxy S22 Ultra'],
  [/^SM-A556/i, 'Samsung Galaxy A55'],
  [/^SM-A546/i, 'Samsung Galaxy A54'],
  [/^SM-F956/i, 'Samsung Galaxy Z Fold6'],
  [/^SM-F741/i, 'Samsung Galaxy Z Flip6'],
  [/^SM-/i, 'Samsung Galaxy'],
  [/Pixel\s?[0-9a-zA-Z\s]+/i, 'Google Pixel'],
  [/Redmi\s?[0-9a-zA-Z\s]+/i, 'Xiaomi Redmi'],
  [/POCO\s?[0-9a-zA-Z\s]+/i, 'POCO'],
  [/Xiaomi|Mi\s?\d/i, 'Xiaomi'],
  [/OnePlus|CPH\d+|LE\d+|NE\d+/i, 'OnePlus'],
  [/Nothing|A063|A065|A142/i, 'Nothing Phone'],
  [/Moto|XT\d+/i, 'Motorola'],
  [/iPhone/i, 'Apple iPhone'],
  [/iPad/i, 'Apple iPad'],
];

function prettifyModel(rawModel: string): string {
  const trimmed = rawModel.trim();
  if (!trimmed) return '';
  for (const [pattern, friendly] of MODEL_BRAND_MAP) {
    if (pattern.test(trimmed)) {
      if (friendly === 'Google Pixel' || friendly === 'Xiaomi Redmi' || friendly === 'POCO') {
        return trimmed.length <= 28 ? trimmed : friendly;
      }
      if (friendly.startsWith('Samsung Galaxy ')) return friendly;
      return `${friendly} (${trimmed})`.slice(0, 32);
    }
  }
  return trimmed.slice(0, 32);
}

export function getSavedCustomDeviceName(): string {
  try {
    return (localStorage.getItem(DEVICE_NAME_STORAGE_KEY) || '').trim().slice(0, 36);
  } catch {
    return '';
  }
}

export function saveCustomDeviceName(name: string): void {
  try {
    const clean = name.trim().slice(0, 36);
    if (clean) localStorage.setItem(DEVICE_NAME_STORAGE_KEY, clean);
    else localStorage.removeItem(DEVICE_NAME_STORAGE_KEY);
  } catch {
    // Ignore storage quota
  }
}

export async function detectDeviceIdentity(role: PeerRole): Promise<{
  name: string;
  brand: string;
}> {
  const custom = getSavedCustomDeviceName();

  // 1. On native Android APK, read Settings.Global.DEVICE_NAME / Build.MODEL (zero extra permissions)
  if (role === 'mobile') {
    const nativeAndroidName = getAndroidRealDeviceName();
    if (nativeAndroidName) {
      return {
        name: custom || nativeAndroidName,
        brand: nativeAndroidName,
      };
    }
  }

  // 2. On Windows Desktop / local host, prefer actual OS computer name from /api/device/telemetry
  if (role === 'pc' && typeof fetch === 'function') {
    try {
      const controller = new AbortController();
      const t = window.setTimeout(() => controller.abort(), 1200);
      const res = await fetch('/api/device/telemetry', { signal: controller.signal });
      window.clearTimeout(t);
      if (res.ok) {
        const data = (await res.json()) as { deviceName?: string; manufacturer?: string };
        const hostName = String(data.deviceName || '').trim().slice(0, 42);
        if (hostName && !/^localhost$/i.test(hostName)) {
          return {
            name: custom || hostName,
            brand: data.manufacturer ? `${data.manufacturer} · ${hostName}` : hostName,
          };
        }
      }
    } catch {
      // Fall through to browser UA detection
    }
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const uaData = (
    navigator as Navigator & {
      userAgentData?: {
        platform?: string;
        mobile?: boolean;
        getHighEntropyValues?: (hints: string[]) => Promise<{
          model?: string;
          platform?: string;
          platformVersion?: string;
          architecture?: string;
        }>;
      };
    }
  ).userAgentData;

  let detectedBrand = role === 'mobile' ? 'Android Phone' : 'Windows PC';

  try {
    if (uaData?.getHighEntropyValues) {
      const hi = await uaData.getHighEntropyValues(['model', 'platform', 'platformVersion']);
      if (hi.model && hi.model.trim()) {
        detectedBrand = prettifyModel(hi.model);
      } else if (hi.platform) {
        if (/windows/i.test(hi.platform)) {
          const major = Number.parseInt((hi.platformVersion || '0').split('.')[0], 10);
          detectedBrand = major >= 13 ? 'Windows 11 PC' : 'Windows PC';
        } else if (/mac/i.test(hi.platform)) {
          detectedBrand = 'Apple Mac';
        } else if (/android/i.test(hi.platform)) {
          detectedBrand = 'Android Phone';
        } else if (/linux/i.test(hi.platform)) {
          detectedBrand = 'Linux Workstation';
        }
      }
    }
  } catch {
    // Fall back to User-Agent parsing
  }

  // User-Agent fallback heuristics
  if (detectedBrand === 'Android Phone' || detectedBrand === 'Windows PC') {
    const androidMatch = ua.match(/Android\s[\d.]+;\s([^;)]+?)(?:\sBuild\/|\))/i);
    if (androidMatch && androidMatch[1] && androidMatch[1].trim().toUpperCase() !== 'K') {
      detectedBrand = prettifyModel(androidMatch[1]);
    } else if (/iPhone/i.test(ua)) {
      detectedBrand = 'Apple iPhone';
    } else if (/iPad/i.test(ua)) {
      detectedBrand = 'Apple iPad';
    } else if (/Windows NT 10\.0/i.test(ua)) {
      detectedBrand = 'Windows PC';
    } else if (/Macintosh|Mac OS X/i.test(ua)) {
      detectedBrand = 'Apple Mac';
    } else if (/CrOS/i.test(ua)) {
      detectedBrand = 'Chromebook';
    } else if (/Linux/i.test(ua) && !/Android/i.test(ua)) {
      detectedBrand = 'Linux PC';
    }
  }

  return {
    name: custom || detectedBrand,
    brand: detectedBrand,
  };
}
