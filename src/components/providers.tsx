'use client';

import { ToastProvider } from './ui/toast';
import { BootcamperDataProvider } from './bootcamper-data-context';
import { LiveStreamNotifier } from './live-stream-notifier';

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ToastProvider>
      <BootcamperDataProvider>
        <LiveStreamNotifier />
        {children}
      </BootcamperDataProvider>
    </ToastProvider>
  );
}
