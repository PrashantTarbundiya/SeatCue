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
    box: 'border-error-rule bg-error-soft text-error-soft-ink',
    icon: 'text-error'
  },
  warning: {
    box: 'border-warning-rule bg-warning-soft text-warning-soft-ink',
    icon: 'text-warning'
  },
  success: {
    box: 'border-success-rule bg-success-soft text-success-soft-ink',
    icon: 'text-success'
  },
  info: {
    box: 'border-accent/30 bg-accent-soft/50 text-accent-soft-ink',
    icon: 'text-accent'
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
      className={`flex flex-wrap items-center justify-between gap-3 rounded-card border border-l-4 px-4 py-3 text-sm wrap-anywhere motion-safe:transition-[opacity,translate] motion-safe:duration-200 motion-safe:starting:-translate-y-1 motion-safe:starting:opacity-0 ${styles.box} ${className}`.trim()}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <Icon className={`mt-0.5 shrink-0 ${styles.icon}`} />
        <div className="min-w-0">{children}</div>
      </div>
      {action ? <div className="max-w-full">{action}</div> : null}
    </div>
  );
}
