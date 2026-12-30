import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Crop,
  Flashlight,
  Image as ImageIcon,
  RefreshCw,
  RotateCcw,
  Send,
  Snowflake,
  Video,
  X,
  Zap,
  ZapOff,
} from 'lucide-react';
import { useBackHandler } from '../hooks/useBackStack';
import { getAndroidNativeBridge } from '../lib/nativePermissions';
import { ArcSpinner } from './CustomIcons';

interface CaptureMeta {
  width?: number;
  height?: number;
}

interface WhatsAppCameraModalProps {
  open: boolean;
  onClose: () => void;
  onCaptureFile: (file: File, meta?: CaptureMeta) => void;
  onFallbackNativeCamera: () => void;
}

interface CamFlake {
  x: number;
  y: number;
  r: number;
  vy: number;
  alpha: number;
  phase: number;
}

interface CapturedPhoto {
  originalUrl: string;
  previewUrl: string;
  width: number;
  height: number;
  isCropped: boolean;
}

interface CapturedVideo {
  blob: Blob;
  url: string;
  mimeType: string;
  ext: 'mp4' | 'webm';
  width?: number;
  height?: number;
}

interface NormRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type CropPreset = 'free' | '1:1' | '4:3' | '3:4' | '16:9';
type DragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se';

const MIN_CROP_FRAC = 0.14;

/**
 * In-app Camera modal:
 * - Ref-stabilized callbacks so parent re-renders NEVER reload/restart the live camera stream.
 * - Matches the camera's true natural aspect ratio (no hidden distortion or stretched captures).
 * - Photo Review + Interactive Crop (Free / 1:1 / 4:3 / 3:4 / 16:9 + corner handles) + Send Confirmation.
 * - Video Review + Send Confirmation.
 */
export const WhatsAppCameraModal: React.FC<WhatsAppCameraModalProps> = ({
  open,
  onClose,
  onCaptureFile,
  onFallbackNativeCamera,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const cropBoxContainerRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    handle: DragHandle;
    startX: number;
    startY: number;
    orig: NormRect;
    boxW: number;
    boxH: number;
  } | null>(null);

  // Stabilize parent callbacks in refs so live camera stream NEVER restarts on parent polling re-renders!
  const onCloseRef = useRef(onClose);
  const onCaptureFileRef = useRef(onCaptureFile);
  const onFallbackRef = useRef(onFallbackNativeCamera);
  onCloseRef.current = onClose;
  onCaptureFileRef.current = onCaptureFile;
  onFallbackRef.current = onFallbackNativeCamera;

  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [mode, setMode] = useState<'photo' | 'video'>('photo');
  const [flashMode, setFlashMode] = useState<'off' | 'flash' | 'torch'>('off');
  const [snowFilter, setSnowFilter] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [videoReady, setVideoReady] = useState(false);
  const [naturalAspect, setNaturalAspect] = useState<number>(3 / 4);
  const [recentPhotos, setRecentPhotos] = useState<
    Array<{ id: number; name: string; thumbDataUrl: string }>
  >([]);
  const camSwipeStartXRef = useRef<number | null>(null);
  const camSwipeStartYRef = useRef<number | null>(null);
  const galleryPickRef = useRef<HTMLInputElement | null>(null);
  const [gallerySheetOpen, setGallerySheetOpen] = useState(false);
  const [allPhotos, setAllPhotos] = useState<
    Array<{ id: number; name: string; thumbDataUrl: string }>
  >([]);
  const gallerySheetElRef = useRef<HTMLDivElement | null>(null);
  const galleryBackdropElRef = useRef<HTMLDivElement | null>(null);
  const thumbStripElRef = useRef<HTMLDivElement | null>(null);
  const galleryScrollElRef = useRef<HTMLDivElement | null>(null);
  const galleryDragRef = useRef<{
    startX: number;
    startY: number;
    mode: 'opening' | 'closing';
    active: boolean;
    progress: number;
  } | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const holdTriggeredRef = useRef(false);
  const [holdRecording, setHoldRecording] = useState(false);
  const [holdProgress, setHoldProgress] = useState(0);

  const [capturedPhoto, setCapturedPhoto] = useState<CapturedPhoto | null>(null);
  const [capturedVideo, setCapturedVideo] = useState<CapturedVideo | null>(null);
  const [cropMode, setCropMode] = useState(false);
  const [cropPreset, setCropPreset] = useState<CropPreset>('free');
  const [cropRect, setCropRect] = useState<NormRect>({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
  const [sending, setSending] = useState(false);

  const reviewing = Boolean(capturedPhoto || capturedVideo);

  const handleClose = useCallback(() => {
    if (capturedVideo?.url) {
      URL.revokeObjectURL(capturedVideo.url);
    }
    setCapturedPhoto(null);
    setCapturedVideo(null);
    setCropMode(false);
    setSending(false);
    onCloseRef.current();
  }, [capturedVideo]);

  // Proper LIFO breadcrumb Back flow: Crop -> Review -> Gallery -> Camera -> Messages
  useBackHandler(open, handleClose);
  useBackHandler(open && gallerySheetOpen, () => {
    setGallerySheetOpen(false);
    applyGalleryProgress(0, true);
  });
  useBackHandler(open && reviewing, () => {
    if (capturedVideo?.url) URL.revokeObjectURL(capturedVideo.url);
    setCapturedPhoto(null);
    setCapturedVideo(null);
  });
  useBackHandler(open && cropMode, () => setCropMode(false));

  // Load recent phone gallery thumbnails + preload drawer immediately when camera opens
  useEffect(() => {
    if (!open) return;
    const bridge = getAndroidNativeBridge();
    if (!bridge?.getRecentMediaThumbnails) return;
    const t = window.setTimeout(() => {
      try {
        const raw = bridge.getRecentMediaThumbnails?.(16);
        const parsed = JSON.parse(raw || '[]') as Array<{
          id: number;
          name: string;
          thumbDataUrl: string;
        }>;
        if (Array.isArray(parsed)) setRecentPhotos(parsed);
        const pagedRaw =
          bridge.getRecentMediaThumbnailsPaged?.(50, 0) || raw;
        if (pagedRaw) {
          const allParsed = JSON.parse(pagedRaw) as Array<{
            id: number;
            name: string;
            thumbDataUrl: string;
          }>;
          if (Array.isArray(allParsed) && allParsed.length > 0) {
            setAllPhotos(allParsed);
          }
        }
      } catch {
        // Ignore if storage permission not granted
      }
    }, 30);
    return () => window.clearTimeout(t);
  }, [open]);

  // Smooth finger-attached bottom sheet motion: sheet emerges directly attached under the slider
  // with calmer drag sensitivity and rounded corners that flatten seamlessly into fullscreen.
  const applyGalleryProgress = useCallback((progress: number, animate: boolean) => {
    const p = Math.max(0, Math.min(1, progress));
    const sheet = gallerySheetElRef.current;
    const backdrop = galleryBackdropElRef.current;
    const strip = thumbStripElRef.current;
    const ease = 'cubic-bezier(0.22, 1, 0.36, 1)';
    const fullTrans = animate
      ? `transform 280ms ${ease}, opacity 260ms ${ease}, border-radius 280ms ${ease}`
      : 'none';
    const offsetPct = (1 - p) * 100;
    const cornerRadius = Math.round((1 - p) * 22);

    if (sheet) {
      sheet.style.transition = fullTrans;
      sheet.style.transform = `translate3d(0, ${offsetPct.toFixed(2)}%, 0)`;
      sheet.style.opacity = p > 0.01 ? '1' : '0';
      sheet.style.borderTopLeftRadius = `${cornerRadius}px`;
      sheet.style.borderTopRightRadius = `${cornerRadius}px`;
    }
    if (backdrop) {
      backdrop.style.transition = animate ? `opacity 260ms ${ease}` : 'none';
      backdrop.style.opacity = (p * 0.92).toFixed(3);
    }
    if (strip) {
      strip.style.transition = animate ? `transform 260ms ${ease}, opacity 240ms ${ease}` : 'none';
      strip.style.transform = `translate3d(0, ${(-p * 36).toFixed(1)}px, 0)`;
      strip.style.opacity = Math.max(0, 1 - p * 1.15).toFixed(3);
    }
  }, []);

  useEffect(() => {
    if (!open || reviewing) return;
    applyGalleryProgress(gallerySheetOpen ? 1 : 0, true);
  }, [open, reviewing, gallerySheetOpen, applyGalleryProgress]);

  const openRecentPhoto = (item: { id: number; name: string; thumbDataUrl: string }) => {
    const bridge = getAndroidNativeBridge();
    const fullDataUrl = bridge?.readMediaStoreImageBase64?.(item.id) || item.thumbDataUrl;
    const img = new Image();
    img.onload = () => {
      setCapturedPhoto({
        originalUrl: fullDataUrl,
        previewUrl: fullDataUrl,
        width: img.naturalWidth || 1080,
        height: img.naturalHeight || 1440,
        isCropped: false,
      });
    };
    img.src = fullDataUrl;
  };

  // Reset review state whenever modal closes
  useEffect(() => {
    if (!open) {
      setCapturedPhoto(null);
      setCapturedVideo((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return null;
      });
      setCropMode(false);
      setSending(false);
      setVideoReady(false);
      setGallerySheetOpen(false);
      setHoldRecording(false);
      setHoldProgress(0);
    }
  }, [open]);

  // Camera stream lifecycle — strictly depends ONLY on [open, facing, mode]
  useEffect(() => {
    if (!open) {
      setVideoReady(false);
      return;
    }
    let active = true;
    setVideoReady(false);

    async function startCamera() {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (!navigator.mediaDevices?.getUserMedia) {
        onCloseRef.current();
        onFallbackRef.current();
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: facing,
            width: { ideal: mode === 'video' ? 1280 : 1920 },
            height: { ideal: mode === 'video' ? 720 : 1080 },
            frameRate: { ideal: 30, max: 60 },
          },
          audio: mode === 'video',
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      } catch {
        if (active) {
          onCloseRef.current();
          onFallbackRef.current();
        }
      }
    }

    void startCamera();

    return () => {
      active = false;
      try {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') {
          recorderRef.current.stop();
        }
      } catch {
        // Ignore
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setRecording(false);
    };
  }, [open, facing, mode]);

  const applyTorch = useCallback(async (enabled: boolean) => {
    try {
      const track = streamRef.current?.getVideoTracks?.()[0];
      if (track && typeof track.applyConstraints === 'function') {
        await track.applyConstraints({
          advanced: [{ torch: enabled } as MediaTrackConstraintSet],
        });
      }
    } catch {
      // Torch constraint not supported on this track
    }
  }, []);

  useEffect(() => {
    if (!open || !videoReady || facing !== 'environment') {
      void applyTorch(false);
      return;
    }
    void applyTorch(flashMode === 'torch');
  }, [open, videoReady, facing, flashMode, applyTorch]);

  // Re-attach live stream when returning from Photo/Video review back to camera viewfinder
  useEffect(() => {
    if (!open || reviewing) return;
    const video = videoRef.current;
    const stream = streamRef.current;
    if (video && stream) {
      if (video.srcObject !== stream) {
        video.srcObject = stream;
      }
      void video.play().catch(() => {});
      if (video.readyState >= 2) {
        setVideoReady(true);
      }
    }
  }, [open, reviewing]);

  useEffect(() => {
    if (!recording) {
      setRecSeconds(0);
      return;
    }
    const timer = window.setInterval(() => setRecSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  // Live Snow & Frozen Ice preview overlay canvas — paused during video recording so shutter hold stays silky smooth!
  useEffect(() => {
    if (!open || !snowFilter || reviewing || recording) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const aspect = Math.max(0.4, Math.min(2.4, naturalAspect || 3 / 4));
    const w = aspect >= 1 ? 480 : Math.round(480 * aspect);
    const h = aspect >= 1 ? Math.round(480 / aspect) : 480;
    canvas.width = w;
    canvas.height = h;

    const flakes: CamFlake[] = Array.from({ length: 42 }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: 1 + Math.random() * 2.2,
      vy: 0.7 + Math.random() * 1.4,
      alpha: 0.35 + Math.random() * 0.5,
      phase: Math.random() * Math.PI * 2,
    }));

    const cornerSeeds = [101, 203, 307, 409];
    const randFor = (s: number) => {
      let v = s;
      return () => {
        v = (Math.imul(1664525, v) + 1013904223) >>> 0;
        return v / 4294967296;
      };
    };

    let raf = 0;
    const draw = () => {
      ctx.clearRect(0, 0, w, h);

      const corners: Array<[number, number, number, number]> = [
        [0, 0, 1, 1],
        [w, 0, -1, 1],
        [w, h, -1, -1],
        [0, h, 1, -1],
      ];
      for (let c = 0; c < corners.length; c++) {
        const [cx, cy, dx, dy] = corners[c];
        const r = randFor(cornerSeeds[c]);
        const weight = 0.5 + r() * 0.65;
        const spread = 56 + r() * 38;
        const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, spread);
        g.addColorStop(0, `rgba(225, 242, 255, ${(0.34 * weight).toFixed(3)})`);
        g.addColorStop(0.55, `rgba(205, 232, 255, ${(0.12 * weight).toFixed(3)})`);
        g.addColorStop(1, 'rgba(205, 232, 255, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(dx > 0 ? 0 : w - spread, dy > 0 ? 0 : h - spread, spread, spread);

        for (let i = 0; i < 34; i++) {
          const dist = Math.pow(r(), 1.65) * spread;
          const ang = r() * (Math.PI * 0.5);
          const px = cx + dx * Math.cos(ang) * dist;
          const py = cy + dy * Math.sin(ang) * dist;
          const size = 0.6 + r() * 1.1;
          const a = (0.28 + r() * 0.55) * (1 - dist / spread) * weight;
          ctx.fillStyle = `rgba(235, 248, 255, ${a.toFixed(3)})`;
          ctx.fillRect(px, py, size, size);
        }

        ctx.strokeStyle = `rgba(235, 248, 255, ${(0.28 * weight).toFixed(3)})`;
        ctx.lineWidth = 0.45;
        ctx.beginPath();
        for (let k = 0; k < 4; k++) {
          const ang = 0.14 + r() * 1.2;
          const len = 12 + r() * (spread * 0.42);
          const sx = cx + dx * r() * 6;
          const sy = cy + dy * r() * 6;
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + dx * Math.cos(ang) * len, sy + dy * Math.sin(ang) * len);
        }
        ctx.stroke();
      }

      for (const f of flakes) {
        f.phase += 0.03;
        f.x += Math.sin(f.phase) * 0.4;
        f.y += f.vy;
        if (f.y > h + 6) {
          f.y = -6;
          f.x = Math.random() * w;
        }
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${f.alpha.toFixed(2)})`;
        ctx.fill();
      }
      raf = window.requestAnimationFrame(draw);
    };
    raf = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(raf);
  }, [open, snowFilter, reviewing, recording, naturalAspect, videoReady]);

  const applyPresetRect = useCallback(
    (preset: CropPreset, imgW: number, imgH: number) => {
      setCropPreset(preset);
      if (preset === 'free') {
        setCropRect({ x: 0.06, y: 0.06, w: 0.88, h: 0.88 });
        return;
      }
      const targetRatio =
        preset === '1:1'
          ? 1
          : preset === '4:3'
            ? 4 / 3
            : preset === '3:4'
              ? 3 / 4
              : 16 / 9;
      const imgRatio = imgW / Math.max(1, imgH);
      let w = 0.88;
      let h = (w * imgRatio) / targetRatio;
      if (h > 0.88) {
        h = 0.88;
        w = (h * targetRatio) / imgRatio;
      }
      setCropRect({
        x: (1 - w) / 2,
        y: (1 - h) / 2,
        w,
        h,
      });
    },
    []
  );

  const handleCropPointerDown = (handle: DragHandle, e: React.PointerEvent) => {
    e.stopPropagation();
    const box = cropBoxContainerRef.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragStateRef.current = {
      handle,
      startX: e.clientX,
      startY: e.clientY,
      orig: { ...cropRect },
      boxW: Math.max(1, rect.width),
      boxH: Math.max(1, rect.height),
    };
  };

  const handleCropPointerMove = (e: React.PointerEvent) => {
    const d = dragStateRef.current;
    if (!d) return;
    e.stopPropagation();
    const dx = (e.clientX - d.startX) / d.boxW;
    const dy = (e.clientY - d.startY) / d.boxH;
    const { orig, handle } = d;

    if (handle === 'move') {
      const nx = Math.max(0, Math.min(1 - orig.w, orig.x + dx));
      const ny = Math.max(0, Math.min(1 - orig.h, orig.y + dy));
      setCropRect({ x: nx, y: ny, w: orig.w, h: orig.h });
      return;
    }

    let left = orig.x;
    let top = orig.y;
    let right = orig.x + orig.w;
    let bottom = orig.y + orig.h;

    if (handle === 'nw' || handle === 'sw') {
      left = Math.max(0, Math.min(right - MIN_CROP_FRAC, orig.x + dx));
    }
    if (handle === 'ne' || handle === 'se') {
      right = Math.min(1, Math.max(left + MIN_CROP_FRAC, orig.x + orig.w + dx));
    }
    if (handle === 'nw' || handle === 'ne') {
      top = Math.max(0, Math.min(bottom - MIN_CROP_FRAC, orig.y + dy));
    }
    if (handle === 'sw' || handle === 'se') {
      bottom = Math.min(1, Math.max(top + MIN_CROP_FRAC, orig.y + orig.h + dy));
    }

    // Enforce locked aspect ratio if a preset is active
    if (cropPreset !== 'free' && capturedPhoto) {
      const targetRatio =
        cropPreset === '1:1'
          ? 1
          : cropPreset === '4:3'
            ? 4 / 3
            : cropPreset === '3:4'
              ? 3 / 4
              : 16 / 9;
      const imgRatio = capturedPhoto.width / Math.max(1, capturedPhoto.height);
      const w = right - left;
      let desiredH = (w * imgRatio) / targetRatio;
      if (handle === 'nw' || handle === 'ne') {
        top = Math.max(0, bottom - desiredH);
        desiredH = bottom - top;
        const adjW = (desiredH * targetRatio) / imgRatio;
        if (handle === 'nw') left = Math.max(0, right - adjW);
        else right = Math.min(1, left + adjW);
      } else {
        bottom = Math.min(1, top + desiredH);
        desiredH = bottom - top;
        const adjW = (desiredH * targetRatio) / imgRatio;
        if (handle === 'sw') left = Math.max(0, right - adjW);
        else right = Math.min(1, left + adjW);
      }
    }

    setCropRect({
      x: left,
      y: top,
      w: Math.max(MIN_CROP_FRAC, right - left),
      h: Math.max(MIN_CROP_FRAC, bottom - top),
    });
  };

  const handleCropPointerUp = () => {
    dragStateRef.current = null;
  };

  const commitCrop = () => {
    if (!capturedPhoto) return;
    const img = new Image();
    img.onload = () => {
      const sx = Math.round(cropRect.x * img.naturalWidth);
      const sy = Math.round(cropRect.y * img.naturalHeight);
      const sw = Math.max(24, Math.round(cropRect.w * img.naturalWidth));
      const sh = Math.max(24, Math.round(cropRect.h * img.naturalHeight));
      const out = document.createElement('canvas');
      out.width = sw;
      out.height = sh;
      const ctx = out.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      const croppedUrl = out.toDataURL('image/jpeg', 0.92);
      setCapturedPhoto({
        ...capturedPhoto,
        previewUrl: croppedUrl,
        width: sw,
        height: sh,
        isCropped: true,
      });
      setCropMode(false);
    };
    img.src = capturedPhoto.originalUrl;
  };

  const resetCropToOriginal = () => {
    if (!capturedPhoto) return;
    const img = new Image();
    img.onload = () => {
      setCapturedPhoto({
        originalUrl: capturedPhoto.originalUrl,
        previewUrl: capturedPhoto.originalUrl,
        width: img.naturalWidth,
        height: img.naturalHeight,
        isCropped: false,
      });
      setCropPreset('free');
      setCropRect({ x: 0.06, y: 0.06, w: 0.88, h: 0.88 });
      setCropMode(false);
    };
    img.src = capturedPhoto.originalUrl;
  };

  const startVideoRecording = useCallback(() => {
    const stream = streamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') return;
    chunksRef.current = [];
    // Prefer MP4 (H.264/AAC) when supported for universal Android/iOS/Desktop playback; fallback to clean VP8/WebM.
    const preferredTypes = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=avc1',
      'video/mp4',
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    const supportedType = preferredTypes.find((t) => {
      try {
        return Boolean(MediaRecorder.isTypeSupported?.(t));
      } catch {
        return false;
      }
    });

    let mr: MediaRecorder;
    try {
      mr = new MediaRecorder(stream, {
        ...(supportedType ? { mimeType: supportedType } : {}),
        videoBitsPerSecond: 1_800_000,
      });
    } catch {
      mr = new MediaRecorder(stream);
    }

    const vEl = videoRef.current;
    const recWidth = vEl && vEl.videoWidth > 0 ? vEl.videoWidth : undefined;
    const recHeight = vEl && vEl.videoHeight > 0 ? vEl.videoHeight : undefined;

    recorderRef.current = mr;
    mr.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
    };
    mr.onstop = () => {
      const rawMime = (mr.mimeType || supportedType || 'video/webm').toLowerCase();
      const isMp4 = rawMime.includes('mp4');
      const normalizedMime = isMp4 ? 'video/mp4' : 'video/webm';
      const ext: 'mp4' | 'webm' = isMp4 ? 'mp4' : 'webm';
      const blob = new Blob(chunksRef.current, { type: normalizedMime });
      chunksRef.current = [];
      if (blob.size > 0) {
        const url = URL.createObjectURL(blob);
        setCapturedVideo({
          blob,
          url,
          mimeType: normalizedMime,
          ext,
          width: recWidth,
          height: recHeight,
        });
      }
      setHoldRecording(false);
      setHoldProgress(0);
    };

    try {
      // Timeslice emits chunks steadily so Android WebView never stalls or truncates EBML headers on stop.
      mr.start(250);
    } catch {
      mr.start();
    }
    setRecording(true);
  }, []);

  const stopVideoRecording = useCallback(() => {
    try {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.requestData?.();
        } catch {
          // Ignore
        }
        recorderRef.current.stop();
      }
    } catch {
      // Ignore
    }
    setRecording(false);
    setHoldRecording(false);
    setHoldProgress(0);
  }, []);

  useEffect(() => {
    if (!holdRecording) return;
    const startAt = Date.now();
    const MAX_MS = 25000;
    const iv = window.setInterval(() => {
      const p = Math.min(1, (Date.now() - startAt) / MAX_MS);
      setHoldProgress(p);
      if (p >= 1) {
        stopVideoRecording();
      }
    }, 100);
    return () => window.clearInterval(iv);
  }, [holdRecording, stopVideoRecording]);

  const openFullGallerySheet = useCallback(() => {
    // Animate open IMMEDIATELY on the very first frame — never block tap with synchronous Android bridge read!
    setGallerySheetOpen(true);
    applyGalleryProgress(1, true);
    window.setTimeout(() => {
      try {
        const bridge = getAndroidNativeBridge();
        const raw =
          bridge?.getRecentMediaThumbnailsPaged?.(50, 0) ||
          bridge?.getRecentMediaThumbnails?.(50);
        if (raw) {
          const parsed = JSON.parse(raw) as Array<{
            id: number;
            name: string;
            thumbDataUrl: string;
          }>;
          if (Array.isArray(parsed) && parsed.length > 0) setAllPhotos(parsed);
        }
      } catch {
        // Fallback to preloaded photos
      }
    }, 220);
  }, [applyGalleryProgress]);

  const loadMoreGalleryPhotos = useCallback(() => {
    try {
      const bridge = getAndroidNativeBridge();
      if (!bridge?.getRecentMediaThumbnailsPaged) return;
      const raw = bridge.getRecentMediaThumbnailsPaged(50, allPhotos.length);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Array<{
        id: number;
        name: string;
        thumbDataUrl: string;
      }>;
      if (Array.isArray(parsed) && parsed.length > 0) {
        setAllPhotos((prev) => {
          const seen = new Set(prev.map((x) => x.id));
          const next = parsed.filter((x) => !seen.has(x.id));
          return next.length > 0 ? [...prev, ...next] : prev;
        });
      }
    } catch {
      // Ignore
    }
  }, [allPhotos.length]);

  if (!open) return null;

  const syncNaturalAspect = () => {
    const v = videoRef.current;
    if (v && v.videoWidth > 0 && v.videoHeight > 0) {
      setNaturalAspect(v.videoWidth / v.videoHeight);
    }
    setVideoReady(true);
  };

  const capturePhoto = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const shouldPulseFlash = flashMode === 'flash' && facing === 'environment';
    if (shouldPulseFlash) {
      await applyTorch(true);
      await new Promise((r) => window.setTimeout(r, 180));
    }
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
    const outW = Math.round(video.videoWidth * scale);
    const outH = Math.round(video.videoHeight * scale);
    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    const ctx = out.getContext('2d');
    if (!ctx) {
      if (shouldPulseFlash) void applyTorch(false);
      return;
    }

    if (facing === 'user') {
      ctx.translate(outW, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, outW, outH);
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    if (snowFilter && canvasRef.current) {
      ctx.drawImage(canvasRef.current, 0, 0, outW, outH);
    }
    if (shouldPulseFlash) {
      void applyTorch(false);
    }

    const dataUrl = out.toDataURL('image/jpeg', 0.92);
    setCapturedPhoto({
      originalUrl: dataUrl,
      previewUrl: dataUrl,
      width: outW,
      height: outH,
      isCropped: false,
    });
    setCropMode(false);
    setCropPreset('free');
    setCropRect({ x: 0.06, y: 0.06, w: 0.88, h: 0.88 });
  };

  const confirmSendPhoto = async () => {
    if (!capturedPhoto || sending) return;
    setSending(true);
    try {
      const res = await fetch(capturedPhoto.previewUrl);
      const blob = await res.blob();
      const file = new File([blob], `photo-${Date.now()}.jpg`, { type: 'image/jpeg' });
      onCaptureFileRef.current(file, {
        width: capturedPhoto.width,
        height: capturedPhoto.height,
      });
      handleClose();
    } catch {
      setSending(false);
    }
  };

  const confirmSendVideo = () => {
    if (!capturedVideo || sending) return;
    setSending(true);
    const file = new File(
      [capturedVideo.blob],
      `video-${Date.now()}.${capturedVideo.ext}`,
      { type: capturedVideo.mimeType }
    );
    onCaptureFileRef.current(file, {
      width: capturedVideo.width,
      height: capturedVideo.height,
    });
    handleClose();
  };

  const toggleVideoRecord = () => {
    if (recording) {
      stopVideoRecording();
      return;
    }
    startVideoRecording();
  };

  const retakeCapture = () => {
    if (capturedVideo?.url) URL.revokeObjectURL(capturedVideo.url);
    setCapturedPhoto(null);
    setCapturedVideo(null);
    setCropMode(false);
  };

  // --- PHOTO REVIEW & INTERACTIVE CROP STAGE ---
  if (capturedPhoto) {
    const activeSrc = cropMode ? capturedPhoto.originalUrl : capturedPhoto.previewUrl;
    return (
      <div className="fixed inset-0 z-[90] bg-black flex flex-col justify-between p-4 select-none mobile-status-safe-top">
        {/* Top Bar */}
        <div className="w-full max-w-2xl mx-auto flex items-center justify-between gap-2 z-20">
          <button
            type="button"
            onClick={() => (cropMode ? setCropMode(false) : retakeCapture())}
            aria-label={cropMode ? 'Cancel crop' : 'Retake photo'}
            className="h-10 px-3.5 rounded-full bg-white/12 hover:bg-white/20 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
            {cropMode ? 'Cancel' : 'Retake'}
          </button>

          <div className="flex items-center gap-2">
            {capturedPhoto.isCropped && !cropMode && (
              <button
                type="button"
                onClick={resetCropToOriginal}
                className="h-10 px-3 rounded-full bg-white/12 hover:bg-white/20 text-zinc-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            )}
            {!cropMode ? (
              <button
                type="button"
                onClick={() => {
                  setCropMode(true);
                  setCropPreset('free');
                  setCropRect({ x: 0.06, y: 0.06, w: 0.88, h: 0.88 });
                }}
                className="h-10 px-3.5 rounded-full bg-white/12 hover:bg-white/20 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Crop className="w-4 h-4 text-[var(--accent-grad-from)]" />
                Crop
              </button>
            ) : (
              <button
                type="button"
                onClick={commitCrop}
                className="h-10 px-4 rounded-full bg-[var(--accent-strong)] hover:brightness-110 text-white text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <Check className="w-4 h-4" />
                Apply
              </button>
            )}
          </div>
        </div>

        {/* Center Natural-Aspect Photo Preview + Interactive Cropper */}
        <div className="flex-1 min-h-0 flex items-center justify-center my-4 overflow-hidden">
          <div
            ref={cropBoxContainerRef}
            className="relative inline-flex items-center justify-center max-w-full max-h-full touch-none"
          >
            <img
              src={activeSrc}
              alt="Captured preview"
              draggable={false}
              className="block max-w-[92vw] max-h-[68dvh] w-auto h-auto rounded-2xl object-contain"
            />

            {cropMode && (
              <div
                onPointerMove={handleCropPointerMove}
                onPointerUp={handleCropPointerUp}
                onPointerCancel={handleCropPointerUp}
                className="absolute inset-0 rounded-2xl overflow-hidden"
              >
                {/* Dimmed outside mask via box-shadow trick */}
                <div
                  onPointerDown={(e) => handleCropPointerDown('move', e)}
                  style={{
                    left: `${cropRect.x * 100}%`,
                    top: `${cropRect.y * 100}%`,
                    width: `${cropRect.w * 100}%`,
                    height: `${cropRect.h * 100}%`,
                    boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.62)',
                  }}
                  className="absolute border-2 border-white cursor-move"
                >
                  {/* Subtle rule-of-thirds guides */}
                  <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                    {Array.from({ length: 9 }).map((_, idx) => (
                      <div key={idx} className="border border-white/20" />
                    ))}
                  </div>

                  {/* 4 Corner Drag Handles */}
                  {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => {
                    const pos =
                      corner === 'nw'
                        ? '-top-2.5 -left-2.5 cursor-nwse-resize'
                        : corner === 'ne'
                          ? '-top-2.5 -right-2.5 cursor-nesw-resize'
                          : corner === 'sw'
                            ? '-bottom-2.5 -left-2.5 cursor-nesw-resize'
                            : '-bottom-2.5 -right-2.5 cursor-nwse-resize';
                    return (
                      <button
                        key={corner}
                        type="button"
                        aria-label={`Resize ${corner}`}
                        onPointerDown={(e) => handleCropPointerDown(corner, e)}
                        className={`absolute ${pos} w-6 h-6 flex items-center justify-center touch-none`}
                      >
                        <span className="w-3.5 h-3.5 rounded-full bg-white border-2 border-[var(--accent-strong)] shadow-md" />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Bottom Action Bar */}
        <div className="w-full max-w-md mx-auto pb-2 z-20">
          {cropMode ? (
            <div className="flex items-center justify-center gap-1.5 flex-wrap">
              {(['free', '1:1', '4:3', '3:4', '16:9'] as CropPreset[]).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyPresetRect(preset, capturedPhoto.width, capturedPhoto.height)}
                  className={`h-8 px-3 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                    cropPreset === preset
                      ? 'bg-[var(--accent-strong)] text-white'
                      : 'bg-white/12 text-zinc-200 hover:bg-white/20'
                  }`}
                >
                  {preset === 'free' ? 'Free' : preset}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleClose}
                className="h-12 px-5 rounded-full bg-white/12 hover:bg-white/20 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() => void confirmSendPhoto()}
                className="btn-primary-rust h-12 px-6 rounded-full text-white text-sm font-semibold flex items-center gap-2 active:scale-95 transition-all cursor-pointer disabled:opacity-60"
              >
                {sending ? <ArcSpinner size={16} /> : <Send className="w-4 h-4" />}
                Send
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // --- VIDEO REVIEW & CONFIRMATION STAGE ---
  if (capturedVideo) {
    return (
      <div className="fixed inset-0 z-[90] bg-black flex flex-col justify-between p-4 select-none mobile-status-safe-top">
        <div className="w-full max-w-2xl mx-auto flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={retakeCapture}
            className="h-10 px-3.5 rounded-full bg-white/12 hover:bg-white/20 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Retake
          </button>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close"
            className="w-10 h-10 rounded-full bg-white/12 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 flex items-center justify-center my-4">
          <video
            src={capturedVideo.url}
            controls
            autoPlay
            playsInline
            preload="auto"
            className="max-w-[92vw] max-h-[68dvh] rounded-2xl bg-black"
          />
        </div>

        <div className="w-full max-w-md mx-auto pb-2 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleClose}
            className="h-12 px-5 rounded-full bg-white/12 hover:bg-white/20 text-white text-sm font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={sending}
            onClick={confirmSendVideo}
            className="btn-primary-rust h-12 px-6 rounded-full text-white text-sm font-semibold flex items-center gap-2 active:scale-95 transition-all cursor-pointer disabled:opacity-60"
          >
            <Send className="w-4 h-4" />
            Send Video
          </button>
        </div>
      </div>
    );
  }

  // --- LIVE CAMERA VIEWFINDER ---
  return (
    <div className="fixed inset-0 z-[90] bg-black flex flex-col select-none">
      {/* Hidden local gallery picker fallback */}
      <input
        ref={galleryPickRef}
        type="file"
        accept="image/*,video/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            onCaptureFileRef.current(f);
            handleClose();
          }
          e.target.value = '';
        }}
      />

      {/* Full-Bleed Viewfinder + Transparent Floating Overlays */}
      <div
        onPointerDown={(e) => {
          camSwipeStartXRef.current = e.clientX;
          camSwipeStartYRef.current = e.clientY;
        }}
        onPointerUp={(e) => {
          const sx = camSwipeStartXRef.current;
          const sy = camSwipeStartYRef.current;
          camSwipeStartXRef.current = null;
          camSwipeStartYRef.current = null;
          if (sx === null || sy === null || recording) return;
          const dx = e.clientX - sx;
          const dy = e.clientY - sy;
          if (dy < -64 && Math.abs(dy) > Math.abs(dx)) {
            openFullGallerySheet();
            return;
          }
          if (dx < -48 && mode === 'photo') setMode('video');
          else if (dx > 48 && mode === 'video') setMode('photo');
        }}
        className="relative flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden bg-black touch-pan-y"
      >
        <div
          style={{ aspectRatio: String(naturalAspect) }}
          className="relative max-w-full max-h-full w-full h-full overflow-hidden bg-black flex items-center justify-center"
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            onLoadedMetadata={syncNaturalAspect}
            onLoadedData={syncNaturalAspect}
            onPlaying={syncNaturalAspect}
            className={`w-full h-full object-cover transition-opacity duration-150 ${
              videoReady ? 'opacity-100' : 'opacity-0'
            } ${facing === 'user' ? '-scale-x-100' : ''}`}
          />
          {snowFilter && videoReady && (
            <canvas
              ref={canvasRef}
              className="pointer-events-none absolute inset-0 w-full h-full"
            />
          )}
        </div>

        {/* Floating Top Bar */}
        <div className="absolute top-0 inset-x-0 z-20 px-4 pt-3 mobile-status-safe-top flex items-center justify-between">
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close camera"
            className="w-10 h-10 rounded-full bg-black/45 hover:bg-black/65 text-white flex items-center justify-center cursor-pointer backdrop-blur-sm"
          >
            <X className="w-5 h-5" />
          </button>

          {recording && (
            <span className="px-3 py-1 rounded-full bg-red-600 text-white text-xs font-mono font-semibold flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
              {Math.floor(recSeconds / 60)}:{String(recSeconds % 60).padStart(2, '0')}
            </span>
          )}

          {facing === 'environment' ? (
            <button
              type="button"
              onClick={() =>
                setFlashMode((m) => (m === 'off' ? 'flash' : m === 'flash' ? 'torch' : 'off'))
              }
              aria-label={`Flash mode: ${flashMode}`}
              title={
                flashMode === 'off'
                  ? 'Flash Off'
                  : flashMode === 'flash'
                    ? 'Flash on Capture'
                    : 'Torch Always On'
              }
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer backdrop-blur-sm ${
                flashMode === 'off'
                  ? 'bg-black/45 text-white hover:bg-black/65'
                  : 'bg-[var(--accent-strong)] text-white'
              }`}
            >
              {flashMode === 'off' ? (
                <ZapOff className="w-4 h-4" />
              ) : flashMode === 'flash' ? (
                <Zap className="w-4 h-4" />
              ) : (
                <Flashlight className="w-4 h-4" />
              )}
            </button>
          ) : (
            <span className="w-10 h-10" />
          )}
        </div>

        {/* Floating Recent Photos Strip + Transparent Shutter Row — instant finger-driven slide-up & crossfade */}
        <div
          onTouchStart={(e) => {
            if (recording || gallerySheetOpen) return;
            const t = e.touches[0];
            if (!t) return;
            galleryDragRef.current = {
              startX: t.clientX,
              startY: t.clientY,
              mode: 'opening',
              active: false,
              progress: 0,
            };
          }}
          onTouchMove={(e) => {
            const drag = galleryDragRef.current;
            if (!drag || drag.mode !== 'opening' || recording) return;
            const t = e.touches[0];
            if (!t) return;
            const dx = t.clientX - drag.startX;
            const dy = drag.startY - t.clientY;
            if (!drag.active) {
              if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) {
                galleryDragRef.current = null;
                return;
              }
              if (dy > 10) {
                drag.active = true;
              } else {
                return;
              }
            }
            if (e.cancelable) e.preventDefault();
            const span = Math.max(380, window.innerHeight * 0.78);
            const p = Math.max(0, Math.min(1, (dy - 8) / span));
            drag.progress = p;
            applyGalleryProgress(p, false);
          }}
          onTouchEnd={() => {
            const drag = galleryDragRef.current;
            galleryDragRef.current = null;
            if (!drag || drag.mode !== 'opening' || !drag.active) return;
            if (drag.progress > 0.22) {
              openFullGallerySheet();
            } else {
              applyGalleryProgress(0, true);
            }
          }}
          onTouchCancel={() => {
            galleryDragRef.current = null;
            applyGalleryProgress(gallerySheetOpen ? 1 : 0, true);
          }}
          className="absolute bottom-0 inset-x-0 z-20 pb-4 pt-6 bg-gradient-to-t from-black/75 via-black/30 to-transparent space-y-3.5"
        >
          {recentPhotos.length > 0 && !recording && (
            <div
              ref={thumbStripElRef}
              className="px-3 flex items-center gap-1 overflow-x-auto no-scrollbar will-change-transform"
            >
              {recentPhotos.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => openRecentPhoto(item)}
                  className="w-[58px] h-[58px] rounded-[2px] overflow-hidden shrink-0 bg-zinc-900 active:scale-95 transition-transform cursor-pointer"
                >
                  <img
                    src={item.thumbDataUrl}
                    alt={item.name}
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}

          <div className="px-5 flex items-center justify-between max-w-[420px] mx-auto">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                aria-label="Open gallery"
                onClick={() => {
                  if (recentPhotos.length > 0 || allPhotos.length > 0) {
                    openFullGallerySheet();
                    applyGalleryProgress(1, true);
                  } else {
                    galleryPickRef.current?.click();
                  }
                }}
                className="w-11 h-11 rounded-full bg-black/45 hover:bg-black/65 text-white flex items-center justify-center cursor-pointer active:scale-95 transition-transform backdrop-blur-sm"
              >
                <ImageIcon className="w-5 h-5" />
              </button>
              <button
                type="button"
                aria-label="Toggle Snow Filter"
                onClick={() => setSnowFilter((s) => !s)}
                className={`w-11 h-11 rounded-full flex items-center justify-center cursor-pointer active:scale-95 transition-all backdrop-blur-sm ${
                  snowFilter
                    ? 'bg-white text-black shadow-md'
                    : 'bg-black/45 hover:bg-black/65 text-white'
                }`}
              >
                <Snowflake className="w-5 h-5" />
              </button>
            </div>

            <button
              type="button"
              disabled={!videoReady}
              aria-label={mode === 'photo' ? 'Take photo or hold for video' : 'Record video'}
              onPointerDown={() => {
                if (!videoReady || mode !== 'photo') return;
                holdTriggeredRef.current = false;
                holdTimerRef.current = window.setTimeout(() => {
                  holdTriggeredRef.current = true;
                  setHoldRecording(true);
                  startVideoRecording();
                }, 320);
              }}
              onPointerUp={() => {
                if (holdTimerRef.current) {
                  window.clearTimeout(holdTimerRef.current);
                  holdTimerRef.current = null;
                }
                if (mode === 'photo' && holdTriggeredRef.current) {
                  holdTriggeredRef.current = false;
                  stopVideoRecording();
                }
              }}
              onPointerCancel={() => {
                if (holdTimerRef.current) {
                  window.clearTimeout(holdTimerRef.current);
                  holdTimerRef.current = null;
                }
                if (holdRecording) stopVideoRecording();
              }}
              onClick={() => {
                if (mode === 'photo') {
                  if (holdTriggeredRef.current) return;
                  void capturePhoto();
                } else {
                  toggleVideoRecord();
                }
              }}
              className={`relative w-[76px] h-[76px] rounded-full p-[5px] flex items-center justify-center active:scale-95 transition-transform cursor-pointer touch-none disabled:opacity-50 ${
                mode === 'photo'
                  ? holdRecording
                    ? 'border-[3.5px] border-[var(--accent-soft)]'
                    : 'border-[3.5px] border-[var(--accent-btn-bottom)]'
                  : 'border-[3.5px] border-[#DC2626]'
              }`}
            >
              {holdRecording && (
                <svg
                  className="pointer-events-none absolute -inset-[3.5px] w-[76px] h-[76px] -rotate-90"
                  viewBox="0 0 76 76"
                >
                  <circle
                    cx="38"
                    cy="38"
                    r="35.5"
                    fill="none"
                    stroke="#DC2626"
                    strokeWidth="3.5"
                    strokeDasharray={2 * Math.PI * 35.5}
                    strokeDashoffset={2 * Math.PI * 35.5 * (1 - holdProgress)}
                    strokeLinecap="round"
                  />
                </svg>
              )}
              {mode === 'photo' ? (
                <span
                  className={`transition-all ${
                    holdRecording
                      ? 'w-7 h-7 rounded-md bg-[#DC2626]'
                      : 'w-full h-full rounded-full btn-primary-rust shadow-lg'
                  }`}
                />
              ) : (
                <span
                  className={`transition-all flex items-center justify-center ${
                    recording
                      ? 'w-7 h-7 rounded-md bg-[#DC2626]'
                      : 'w-full h-full rounded-full bg-[#DC2626] text-white'
                  }`}
                >
                  {!recording && <Video className="w-6 h-6" />}
                </span>
              )}
            </button>

            <div className="w-[98px] flex justify-end">
              <button
                type="button"
                aria-label="Flip camera"
                onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))}
                className="w-11 h-11 rounded-full bg-black/45 hover:bg-black/65 text-white flex items-center justify-center cursor-pointer active:scale-95 transition-transform backdrop-blur-sm"
              >
                <RefreshCw className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Clean Black Bottom Mode Bar (Photo Left / Video Right) — finger-attached swipe up */}
      <div
        onTouchStart={(e) => {
          if (recording || gallerySheetOpen) return;
          const t = e.touches[0];
          if (!t) return;
          galleryDragRef.current = {
            startX: t.clientX,
            startY: t.clientY,
            mode: 'opening',
            active: false,
            progress: 0,
          };
        }}
        onTouchMove={(e) => {
          const drag = galleryDragRef.current;
          if (!drag || drag.mode !== 'opening' || recording) return;
          const t = e.touches[0];
          if (!t) return;
          const dy = drag.startY - t.clientY;
          if (!drag.active) {
            if (dy > 10) drag.active = true;
            else return;
          }
          if (e.cancelable) e.preventDefault();
          const span = Math.max(380, window.innerHeight * 0.78);
          const p = Math.max(0, Math.min(1, (dy - 8) / span));
          drag.progress = p;
          applyGalleryProgress(p, false);
        }}
        onTouchEnd={() => {
          const drag = galleryDragRef.current;
          galleryDragRef.current = null;
          if (!drag || drag.mode !== 'opening' || !drag.active) return;
          if (drag.progress > 0.22) {
            openFullGallerySheet();
          } else {
            applyGalleryProgress(0, true);
          }
        }}
        onTouchCancel={() => {
          galleryDragRef.current = null;
          applyGalleryProgress(gallerySheetOpen ? 1 : 0, true);
        }}
        className="w-full bg-black pt-3.5 pb-7 flex items-center justify-center gap-6 text-[13px] font-semibold shrink-0"
      >
        <button
          type="button"
          onClick={() => !recording && setMode('photo')}
          className={`px-4 py-1.5 rounded-full transition-colors cursor-pointer ${
            mode === 'photo'
              ? 'bg-white/15 text-white'
              : 'text-zinc-400 hover:text-white'
          }`}
        >
          Photo
        </button>
        <button
          type="button"
          onClick={() => !recording && setMode('video')}
          className={`px-4 py-1.5 rounded-full transition-colors cursor-pointer ${
            mode === 'video'
              ? 'bg-white/15 text-white'
              : 'text-zinc-400 hover:text-white'
          }`}
        >
          Video
        </button>
      </div>

      {/* Fullscreen Linked Gallery Page (no bottom-sheet handle pill, X button header, 1:1 linked slide & fade with thumbnail strip) */}
      <div
        className={`fixed inset-0 z-[95] overflow-hidden ${
          gallerySheetOpen ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
        aria-hidden={!gallerySheetOpen}
      >
        <div
          ref={galleryBackdropElRef}
          style={{ opacity: 0 }}
          className="absolute inset-0 bg-[#050608] will-change-[opacity]"
        />
        <div
          ref={gallerySheetElRef}
          style={{ transform: 'translate3d(0, 100%, 0)', opacity: 0 }}
          className="relative z-10 w-full h-[100dvh] bg-[#080A0F] flex flex-col overflow-hidden will-change-transform select-none pointer-events-auto mobile-status-safe-top"
          onTouchStart={(e) => {
            const t = e.touches[0];
            if (!t) return;
            const scroller = galleryScrollElRef.current;
            if (scroller && scroller.scrollTop > 2 && scroller.contains(e.target as Node)) {
              return;
            }
            galleryDragRef.current = {
              startX: t.clientX,
              startY: t.clientY,
              mode: 'closing',
              active: false,
              progress: 1,
            };
          }}
          onTouchMove={(e) => {
            const drag = galleryDragRef.current;
            if (!drag || drag.mode !== 'closing') return;
            const t = e.touches[0];
            if (!t) return;
            const dy = t.clientY - drag.startY;
            if (!drag.active) {
              if (dy > 10) drag.active = true;
              else if (dy < -8) {
                galleryDragRef.current = null;
                return;
              } else return;
            }
            if (e.cancelable) e.preventDefault();
            const span = Math.max(380, window.innerHeight * 0.78);
            const p = Math.max(0, Math.min(1, 1 - (dy - 8) / span));
            drag.progress = p;
            applyGalleryProgress(p, false);
          }}
          onTouchEnd={() => {
            const drag = galleryDragRef.current;
            galleryDragRef.current = null;
            if (!drag || drag.mode !== 'closing' || !drag.active) return;
            if (drag.progress < 0.76) {
              setGallerySheetOpen(false);
              applyGalleryProgress(0, true);
            } else {
              applyGalleryProgress(1, true);
            }
          }}
          onTouchCancel={() => {
            galleryDragRef.current = null;
            applyGalleryProgress(gallerySheetOpen ? 1 : 0, true);
          }}
        >
          <div className="px-3.5 py-3 flex items-center justify-between border-b border-white/[0.08] shrink-0">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setGallerySheetOpen(false);
                  applyGalleryProgress(0, true);
                }}
                aria-label="Close gallery"
                className="w-9 h-9 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                <X className="w-[18px] h-[18px]" />
              </button>
              <span className="text-[15px] font-semibold text-white">Gallery</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setGallerySheetOpen(false);
                applyGalleryProgress(0, true);
                galleryPickRef.current?.click();
              }}
              className="px-3.5 py-1.5 rounded-full bg-white/[0.1] hover:bg-white/[0.16] text-xs font-medium text-white cursor-pointer transition-colors"
            >
              Browse All
            </button>
          </div>
          <div
            ref={galleryScrollElRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              if (el.scrollHeight - el.scrollTop - el.clientHeight < 260) {
                loadMoreGalleryPhotos();
              }
            }}
            className="flex-1 min-h-0 overflow-y-auto px-1 pt-1 pb-[calc(1rem+env(safe-area-inset-bottom))] grid grid-cols-3 sm:grid-cols-4 gap-[2px] content-start auto-rows-max"
          >
            {(allPhotos.length > 0 ? allPhotos : recentPhotos).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setGallerySheetOpen(false);
                  applyGalleryProgress(0, true);
                  openRecentPhoto(item);
                }}
                className="w-full aspect-square overflow-hidden bg-zinc-900 rounded-[2px] active:scale-95 transition-transform cursor-pointer"
              >
                <img
                  src={item.thumbDataUrl}
                  alt={item.name}
                  className="w-full h-full object-cover"
                />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
