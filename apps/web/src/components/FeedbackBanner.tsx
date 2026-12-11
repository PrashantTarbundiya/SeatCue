import type { ReactNode } from 'react';
import { AlertIcon, CheckCircleIcon } from './Icons.tsx';

export type FeedbackVariant = 'error' | 'success' | 'info' | 'warning';

export interface FeedbackBannerProps {
  variant: FeedbackVariant;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}

const VARIANT_CLASSES: Record<FeedbackVariant, { box: string; icon: string }> = {
  error: {
    box: 'border-red-200 bg-red-50 text-red-900',
    icon: 'text-red-700'
  },
  warning: {
    box: 'border-amber-300 bg-amber-50 text-amber-950',
    icon: 'text-amber-800'
  },
  success: {
    box: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    icon: 'text-emerald-700'
  },
  info: {
    box: 'border-stone-300 bg-stone-50 text-stone-800',
    icon: 'text-stone-700'
  }
};

export function FeedbackBanner({
  variant,
  children,
  action,
  className = ''
}: FeedbackBannerProps) {
  const styles = VARIANT_CLASSES[variant];
  const role = variant === 'error' || variant === 'warning' ? 'alert' : 'status';
  const Icon = variant === 'error' || variant === 'warning' ? AlertIcon : CheckCircleIcon;

  return (
    <div
      role={role}
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-sm ${styles.box} ${className}`.trim()}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <Icon className={`mt-0.5 shrink-0 ${styles.icon}`} />
        <div className="min-w-0">{children}</div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
