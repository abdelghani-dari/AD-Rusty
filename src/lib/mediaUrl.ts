const blobUrlCache = new Map<string, string>();
const MAX_CACHED_BLOB_URLS = 120;

/** Strip codec suffixes (e.g. ";codecs=vp8,opus") so Android/iOS/desktop players parse MIME cleanly. */
export function normalizeMediaMime(rawMime: string | undefined, fallback = 'application/octet-stream'): string {
  const clean = (rawMime || '').split(';')[0].trim().toLowerCase();
  return clean || fallback;
}

/**
 * Convert a base64 data: URL (especially video/audio recorded as WebM/MP4) into a cached blob: URL.
 * Android WebView & Chromium <video> decoders reject large data: URIs or data: URIs containing
 * `;codecs=...;` parameters — converting once to a clean Blob URL makes playback instant and reliable.
 */
export function toPlayableMediaUrl(
  src: string | undefined,
  preferredMime?: string
): string {
  if (!src) return '';
  if (
    src.startsWith('blob:') ||
    src.startsWith('http://') ||
    src.startsWith('https://') ||
    src.startsWith('/')
  ) {
    return src;
  }
  if (!src.startsWith('data:')) {
    return src;
  }

  const cached = blobUrlCache.get(src);
  if (cached) return cached;

  try {
    const commaIdx = src.indexOf(',');
    if (commaIdx === -1) return src;
    const header = src.slice(5, commaIdx);
    const isBase64 = /;base64/i.test(header);
    const mimePart = header.replace(/;base64/gi, '').split(';')[0].trim().toLowerCase();
    const mime = normalizeMediaMime(preferredMime || mimePart, 'application/octet-stream');
    const payload = src.slice(commaIdx + 1);

    let bytes: Uint8Array;
    if (isBase64) {
      const binary = atob(payload);
      bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
    } else {
      bytes = new TextEncoder().encode(decodeURIComponent(payload));
    }

    const blob = new Blob([bytes as unknown as BlobPart], { type: mime });
    const objectUrl = URL.createObjectURL(blob);

    if (blobUrlCache.size >= MAX_CACHED_BLOB_URLS) {
      const firstKey = blobUrlCache.keys().next().value;
      if (firstKey) {
        const oldUrl = blobUrlCache.get(firstKey);
        blobUrlCache.delete(firstKey);
        if (oldUrl) {
          try {
            URL.revokeObjectURL(oldUrl);
          } catch {
            // Ignore
          }
        }
      }
    }

    blobUrlCache.set(src, objectUrl);
    return objectUrl;
  } catch {
    return src;
  }
}

export function getAttachmentSource(attachment?: {
  url?: string;
  dataUrl?: string;
  mimeType?: string;
}): string {
  if (!attachment) return '';
  if (attachment.url && attachment.url.trim()) return attachment.url.trim();
  if (attachment.dataUrl && attachment.dataUrl.trim()) return attachment.dataUrl.trim();
  return '';
}

export function getPlayableAttachmentSource(attachment?: {
  url?: string;
  dataUrl?: string;
  mimeType?: string;
}): string {
  const raw = getAttachmentSource(attachment);
  if (!raw) return '';
  return toPlayableMediaUrl(raw, attachment?.mimeType);
}
