'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useSession } from '@/lib/auth-client';
import type { DashboardBootcamper } from '@/lib/app-types';
import { useListPreference } from '@/lib/use-list-preference';

interface BootcamperData {
  bootcampers: DashboardBootcamper[];
  isLoading: boolean;
  listType: 'default' | 'user';
}

const BootcamperDataContext = createContext<BootcamperData | null>(null);

export function BootcamperDataProvider({ children }: { children: React.ReactNode }) {
  const { data: session, status } = useSession();
  const [currentList] = useListPreference(session?.user?.isAdmin);
  const listType = session?.user ? currentList : 'default';
  const [bootcampers, setBootcampers] = useState<DashboardBootcamper[]>([]);
  const [loadingListType, setLoadingListType] = useState<string | null>(null);

  const refresh = useCallback(async (signal: AbortSignal) => {
    const response = await fetch(`/api/bootcampers?listType=${listType}`, { signal });
    if (!response.ok) throw new Error(`Failed to fetch bootcampers: HTTP ${response.status}`);
    const data = await response.json() as DashboardBootcamper[];
    setBootcampers(data);
    setLoadingListType(listType);
  }, [listType]);

  useEffect(() => {
    if (status === 'loading') return;
    let active = true;
    const controller = new AbortController();

    const load = async () => {
      try {
        await refresh(controller.signal);
      } catch (error) {
        if (active && !(error instanceof DOMException && error.name === 'AbortError')) {
          console.error('Error fetching bootcampers:', error);
          setLoadingListType(listType);
        }
      }
    };

    void load();
    const interval = setInterval(() => {
      void load();
    }, 30_000);
    return () => {
      active = false;
      controller.abort();
      clearInterval(interval);
    };
  }, [listType, refresh, status]);

  const isLoading = loadingListType !== listType;
  return (
    <BootcamperDataContext.Provider value={{ bootcampers, isLoading, listType }}>
      {children}
    </BootcamperDataContext.Provider>
  );
}

export function useBootcamperData() {
  const context = useContext(BootcamperDataContext);
  if (!context) throw new Error('useBootcamperData must be used within BootcamperDataProvider');
  return context;
}
