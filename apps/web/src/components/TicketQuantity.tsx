import type { Ref } from 'react';
import { LIMITS } from '../lib/validation.ts';
import { ui } from './ui.ts';

interface TicketQuantityProps {
  id: string;
  inputRef?: Ref<HTMLInputElement>;
  value: string;
  available: number;
  disabled: boolean;
  errorId?: string;
  onChange: (value: string, badInput: boolean) => void;
}

export function TicketQuantity({ id, inputRef, value, available, disabled, errorId, onChange }: TicketQuantityProps) {
  const count = Number(value);
  const valid = Number.isSafeInteger(count) && count >= LIMITS.ticketsMin;
  const limit = Math.min(available, LIMITS.ticketsMax);
  const stepButton = `${ui.secondary} size-12! px-0! text-xl!`;

  return (
    <div className="mt-2 grid grid-cols-[auto_minmax(0,1fr)_auto] gap-2">
      <button
        type="button"
        aria-label="Remove one ticket"
        className={stepButton}
        disabled={disabled || !valid || count <= LIMITS.ticketsMin}
        onClick={() => onChange(String(count - 1), false)}
      >
        −
      </button>
      <input
        ref={inputRef}
        id={id}
        name="tickets"
        type="number"
        inputMode="numeric"
        min={LIMITS.ticketsMin}
        max={LIMITS.ticketsMax}
        step={1}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.currentTarget.value, e.currentTarget.validity.badInput)}
        aria-invalid={errorId ? 'true' : undefined}
        aria-describedby={errorId}
        className={`${ui.input} text-center font-semibold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none`}
      />
      <button
        type="button"
        aria-label="Add one ticket"
        className={stepButton}
        disabled={disabled || limit < 1 || (valid && count >= limit)}
        onClick={() => onChange(String(valid ? count + 1 : LIMITS.ticketsMin), false)}
      >
        +
      </button>
    </div>
  );
}
