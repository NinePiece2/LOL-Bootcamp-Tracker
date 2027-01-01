'use client';

import { ToastProvider } from './ui/toast';
import { LiveStreamNotifier } from './live-stream-notifier';

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ToastProvider>
      <LiveStreamNotifier />
      {children}
    </ToastProvider>
  );
}
