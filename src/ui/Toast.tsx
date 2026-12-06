import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { cx, FOCUS_RING } from './cx';

/** How long a toast stays up by default (8 seconds; the Capture "Saved" toast sets its own 4 s). */
export const TOAST_MS = 8_000;

export interface ToastProps {
  message: string;
  /** One action, usually Undo. Clicking it also dismisses the toast. */
  action?: { label: string; onClick: () => void };
  /** Called when the toast times out or its action runs. */
  onDismiss: () => void;
  /** Milliseconds before it dismisses itself; 0 keeps it up. Keep 8 s for an Undo toast. */
  duration?: number;
  className?: string;
}

/**
 * A short message above the tab bar (phone) or at the bottom (iPad, desktop).
 * Announced politely; render it only while there is something to say. Its timer pauses while a
 * mouse is over it or focus is inside it, so Undo can be reached by keyboard and screen reader
 * (Stage 2 final review, M1).
 */
export function Toast({ message, action, onDismiss, duration = TOAST_MS, className }: ToastProps) {
  const dismiss = useEffectEvent(() => onDismiss());
  const ms = duration;
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;
  // Time left on the clock, carried across pauses; a new message starts it again.
  const left = useRef(ms);

  useEffect(() => {
    left.current = ms;
  }, [message, ms]);

  useEffect(() => {
    if (!ms || paused) return;
    const started = Date.now();
    const timer = setTimeout(dismiss, left.current);
    return () => {
      clearTimeout(timer);
      left.current = Math.max(0, left.current - (Date.now() - started));
    };
  }, [message, ms, paused]);

  return (
    <div
      role="status"
      onPointerEnter={(e) => e.pointerType === 'mouse' && setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
      className={cx(
        'fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-md items-center justify-between gap-3 rounded-card px-4 py-3 text-footnote shadow-lg md:bottom-8',
        'bg-fg text-canvas',
        className,
      )}
    >
      <span>{message}</span>
      {action && (
        <button
          type="button"
          className={cx(
            'min-h-11 min-w-11 rounded-md px-2 font-semibold text-accent-soft',
            FOCUS_RING,
          )}
          onClick={() => {
            onDismiss();
            action.onClick();
          }}
        >
          {action.label}
        </button>
      )}
    </div>
  );
}
