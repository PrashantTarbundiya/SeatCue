import { ui } from '../components/ui.ts';
import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { CloseIcon } from './Icons.tsx';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(',');

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  preventClose?: boolean;
  suspendFocusTrap?: boolean;
  initialFocusRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  preventClose = false,
  suspendFocusTrap = false,
  initialFocusRef,
  children
}: DialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const preventCloseRef = useRef(preventClose);
  preventCloseRef.current = preventClose;
  const suspendFocusTrapRef = useRef(suspendFocusTrap);
  suspendFocusTrapRef.current = suspendFocusTrap;

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      wasOpenRef.current = true;
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;

      const focusTarget =
        initialFocusRef?.current ??
        panelRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ??
        panelRef.current;

      focusTarget?.focus();
    } else if (!open && wasOpenRef.current) {
      wasOpenRef.current = false;
      const trigger = previousFocusRef.current;
      previousFocusRef.current = null;
      if (trigger && trigger.isConnected) {
        trigger.focus();
      }
    }
  }, [open, initialFocusRef]);

  useEffect(() => {
    return () => {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        const trigger = previousFocusRef.current;
        previousFocusRef.current = null;
        if (trigger && trigger.isConnected) {
          trigger.focus();
        }
      }
    };
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (suspendFocusTrapRef.current) {
        return;
      }
      if (event.key === 'Escape') {
        if (!preventCloseRef.current) {
          event.preventDefault();
          onCloseRef.current();
        }
        return;
      }

      if (event.key !== 'Tab' || !panelRef.current) {
        return;
      }

      const focusables = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);

      if (focusables.length === 0) {
        event.preventDefault();
        panelRef.current.focus();
        return;
      }

      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const current = document.activeElement;

      if (event.shiftKey) {
        if (current === first || !panelRef.current.contains(current)) {
          event.preventDefault();
          last.focus();
        }
      } else if (current === last || !panelRef.current.contains(current)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-scrim p-3 backdrop-blur-xs sm:p-5 motion-safe:transition-opacity motion-safe:duration-150 motion-safe:starting:opacity-0"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !preventClose) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className="max-h-[calc(100dvh-2.5rem)] w-full max-w-lg overflow-y-auto overscroll-contain rounded-[1.125rem] bg-paper p-5 wrap-anywhere text-ink shadow-card focus:outline-none sm:p-6 motion-safe:transition-[translate,opacity] motion-safe:duration-300 motion-safe:ease-out motion-safe:starting:translate-y-4 motion-safe:starting:opacity-0"
      >
        <div className="-mx-5 -mt-5 flex items-start justify-between gap-3 border-b border-dashed border-accent/40 bg-accent-soft p-5 sm:-mx-6 sm:-mt-6 sm:p-6">
          <div className="min-w-0">
            <h2 id={titleId} className={ui.itemTitle}>
              {title}
            </h2>
            {description ? (
              <p id={descriptionId} className="mt-1 text-sm text-ink-2">
                {description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={preventClose}
            aria-label="Close dialog"
            className={`${ui.secondary} size-10! min-h-10! shrink-0 rounded-full! p-0!`}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}
