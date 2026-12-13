import { ui } from '../components/ui.ts';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertIcon } from './Icons.tsx';

export interface ErrorBoundaryProps {
  children: ReactNode;
  onReload?: () => void;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('SeatCue render error:', error.message, info.componentStack);
  }

  private handleReload = () => {
    if (this.props.onReload) {
      this.props.onReload();
      return;
    }
    window.location.reload();
  };

  private handleReset = () => {
    this.setState({ hasError: false });
    this.props.onReset?.();
  };

  override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-dvh bg-paper text-ink">
        <main className="mx-auto max-w-xl px-4 py-12 sm:px-6">
          <section
            role="alert"
            aria-labelledby="error-boundary-heading"
            className={ui.status}
          >
            <div className="flex items-start gap-3.5 border-b border-dashed border-ink/25 pb-4">
              <AlertIcon className="mt-1 h-5 w-5 shrink-0 text-error" />
              <div className="min-w-0">
                <h1
                  id="error-boundary-heading"
                  className="font-display text-2xl font-bold text-ink"
                >
                  Something went wrong
                </h1>
                <p className="mt-1.5 text-sm leading-6 text-ink-2">
                  SeatCue encountered an unexpected display error. Reload the page or return home to continue.
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={this.handleReload}
                className={ui.primary}
              >
                Reload page
              </button>
              <a
                href="/"
                onClick={this.handleReset}
                className={ui.secondary}
              >
                Return home
              </a>
            </div>
          </section>
        </main>
      </div>
    );
  }
}
