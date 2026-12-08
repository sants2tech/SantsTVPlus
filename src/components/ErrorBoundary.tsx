import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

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
    let displayMessage = error?.message || 'Erro inesperado na aplicação.';
    try {
      const parsed = JSON.parse(displayMessage) as { error?: string; operationType?: string };
      if (parsed && parsed.error) {
        displayMessage = `Falha de sincronização (${parsed.operationType || 'dados'}): ${parsed.error}`;
      }
    } catch {
      // Non-JSON error message
    }
    return { hasError: true, message: displayMessage };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#080B16] text-[#F4F7FF] flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl bg-[#11182A] border border-[#286BFF]/40 p-7 text-center shadow-2xl">
            <div className="w-12 h-12 rounded-full bg-[#286BFF]/15 text-[#286BFF] flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="font-display text-xl font-bold text-white mb-2">
              Algo deu errado
            </h1>
            <p className="text-xs text-[#8E9BB8] mb-6 leading-relaxed break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#286BFF] hover:bg-[#3A7BFF] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Recarregar aplicação</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
