import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(message) as { error?: string };
      if (parsed.error) {
        message = parsed.error;
      }
    } catch {
      return { hasError: true, message };
    }
    return { hasError: true, message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh bg-[#F4F8FD] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-3xl border border-[#E2EBF6] p-8 shadow-sm text-center">
            <h1 className="font-display text-xl font-semibold text-[#1A1D21]">
              Something interrupted BeamCall
            </h1>
            <p className="mt-2 text-sm text-[#5F6368] leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 min-h-[44px] px-6 py-2.5 rounded-full bg-[#1A73E8] text-white text-sm font-medium hover:bg-[#1765CC] transition-colors cursor-pointer"
            >
              Reload BeamCall
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
