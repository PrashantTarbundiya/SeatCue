import { useEffect, useRef, useState } from 'react';
import { copyTextToClipboard } from '../lib/clipboard.ts';

export function useBookingReference(announce: (message: string) => void) {
  const [copiedBookingId, setCopiedBookingId] = useState<string | null>(null);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current !== null) {
        globalThis.clearTimeout(copyTimeoutRef.current);
      }
    };
  }, []);

  const handleCopyReference = async (bookingId: string) => {
    const copied = await copyTextToClipboard(bookingId);
    if (copyTimeoutRef.current !== null) {
      globalThis.clearTimeout(copyTimeoutRef.current);
      copyTimeoutRef.current = null;
    }
    if (copied) {
      setCopiedBookingId(bookingId);
      announce(`Copied booking reference ${bookingId}.`);
      copyTimeoutRef.current = globalThis.setTimeout(() => {
        setCopiedBookingId((current) => (current === bookingId ? null : current));
        copyTimeoutRef.current = null;
      }, 3000);
    } else {
      setCopiedBookingId(null);
      announce('Unable to copy booking reference in this browser.');
    }
  };

  return { copiedBookingId, handleCopyReference };
}
