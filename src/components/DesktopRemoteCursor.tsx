import React, { useEffect, useRef, useState } from 'react';
import type { RustySessionApi } from '../hooks/useRustySession';

interface DesktopRemoteCursorProps {
  session: RustySessionApi;
}

function findScrollableAncestor(el: Element | null): HTMLElement | null {
  let curr: Element | null = el;
  while (curr && curr instanceof HTMLElement) {
    const style = window.getComputedStyle(curr);
    const overflowY = style.overflowY;
    if ((overflowY === 'auto' || overflowY === 'scroll') && curr.scrollHeight > curr.clientHeight + 4) {
      return curr;
    }
    curr = curr.parentElement;
  }
  return document.querySelector('main') as HTMLElement | null;
}

export const DesktopRemoteCursor: React.FC<DesktopRemoteCursorProps> = ({ session }) => {
  const [visible, setVisible] = useState(false);
  const [pos, setPos] = useState({ x: 320, y: 240 });
  const [ripple, setRipple] = useState(false);
  const [badge, setBadge] = useState<string | null>(null);

  const posRef = useRef({ x: 320, y: 240 });
  const hideTimerRef = useRef<number | null>(null);
  const badgeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const startX = Math.round(window.innerWidth * 0.5);
    const startY = Math.round(window.innerHeight * 0.45);
    posRef.current = { x: startX, y: startY };
    setPos({ x: startX, y: startY });

    const scheduleHide = () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = window.setTimeout(() => setVisible(false), 4500);
    };

    const flashBadge = (text: string) => {
      setBadge(text);
      if (badgeTimerRef.current) window.clearTimeout(badgeTimerRef.current);
      badgeTimerRef.current = window.setTimeout(() => setBadge(null), 1300);
    };

    const unsub = session.subscribeTouchpad((ev) => {
      // Always reflect phone trackpad actions inside the PC viewport when bridge is absent,
      // and give subtle live pointer feedback even when the native bridge is driving OS cursor.
      if (ev.kind === 'move') {
        const nextX = Math.max(8, Math.min(window.innerWidth - 8, posRef.current.x + (ev.dx || 0) * 1.45));
        const nextY = Math.max(8, Math.min(window.innerHeight - 8, posRef.current.y + (ev.dy || 0) * 1.45));
        posRef.current = { x: nextX, y: nextY };
        setPos({ x: nextX, y: nextY });
        setVisible(true);
        scheduleHide();
      } else if (ev.kind === 'click') {
        setVisible(true);
        setRipple(true);
        window.setTimeout(() => setRipple(false), 200);
        scheduleHide();

        // Only trigger synthetic DOM click when native OS bridge is not already injecting OS clicks
        if (!session.bridgeConnected) {
          const target = document.elementFromPoint(posRef.current.x, posRef.current.y) as HTMLElement | null;
          if (target) {
            if (ev.button === 'right') {
              target.dispatchEvent(
                new MouseEvent('contextmenu', {
                  bubbles: true,
                  cancelable: true,
                  clientX: posRef.current.x,
                  clientY: posRef.current.y,
                  button: 2,
                })
              );
            } else {
              target.focus?.();
              target.click?.();
              if (ev.button === 'double') {
                target.dispatchEvent(
                  new MouseEvent('dblclick', {
                    bubbles: true,
                    cancelable: true,
                    clientX: posRef.current.x,
                    clientY: posRef.current.y,
                  })
                );
              }
            }
          }
        }
      } else if (ev.kind === 'scroll') {
        setVisible(true);
        scheduleHide();
        if (!session.bridgeConnected) {
          const el = document.elementFromPoint(posRef.current.x, posRef.current.y);
          const scroller = findScrollableAncestor(el);
          const dy = (ev.scrollY || 0) * 2.2;
          if (scroller) {
            scroller.scrollBy({ top: dy, behavior: 'auto' });
          } else {
            window.scrollBy({ top: dy, behavior: 'auto' });
          }
        }
      } else if (ev.kind === 'media') {
        const labels: Record<string, string> = {
          play_pause: 'Play / Pause',
          next: 'Next Track',
          prev: 'Previous Track',
          mute: 'Mute',
          vol_up: 'Volume Up',
          vol_down: 'Volume Down',
        };
        flashBadge(labels[ev.mediaAction || ''] || 'Media');
      } else if (ev.kind === 'macro' && ev.macroLabel) {
        flashBadge(ev.macroLabel);
      }
    });

    return () => {
      unsub();
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      if (badgeTimerRef.current) window.clearTimeout(badgeTimerRef.current);
    };
  }, [session, session.bridgeConnected]);

  if (!visible && !badge) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-[120] overflow-hidden" aria-hidden="true">
      {visible && !session.bridgeConnected && (
        <div
          style={{
            transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
          }}
          className="absolute top-0 left-0 will-change-transform"
        >
          {ripple && (
            <span className="absolute -left-3.5 -top-3.5 w-7 h-7 rounded-full border-2 border-[#EA580C]/80 animate-ping" />
          )}
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            className="drop-shadow-[0_4px_12px_rgba(0,0,0,0.65)] -translate-x-0.5 -translate-y-0.5"
          >
            <path
              d="M4.5 3.2L19.2 12.1L12.6 13.7L9.7 20.1L4.5 3.2Z"
              fill="#EA580C"
              stroke="#FFFFFF"
              strokeWidth="1.75"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      )}

      {badge && (
        <div className="fixed bottom-8 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full bg-zinc-950/90 backdrop-blur-xl text-xs font-medium text-white shadow-[0_14px_36px_rgba(0,0,0,0.5)]">
          {badge}
        </div>
      )}
    </div>
  );
};
