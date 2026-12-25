// Keeps a render error on one page from replacing the whole app: navigation, status bar and the other pages stay usable.
// Layout mounts it per path, so leaving the page clears the error.
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Panel, ErrorState } from '@/components/ui';
import { t } from '@/i18n';

export class PageErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }
  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('[shell] page failed to render', error, info.componentStack);
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <Panel>
        <ErrorState
          title={t('This page could not be displayed')}
          reason={t('An error occurred while drawing it. The other pages are not affected.')}
          detail={String(error.message || error.name).slice(0, 300)}
          onRetry={() => this.setState({ error: null })}
        />
      </Panel>
    );
  }
}
