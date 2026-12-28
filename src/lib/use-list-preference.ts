'use client';

import { useSyncExternalStore } from 'react';

type ListType = 'default' | 'user';
const preferenceKey = 'bootcamp-list-preference';

function subscribe(onChange: () => void) {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === preferenceKey || event.key === null) onChange();
  };
  window.addEventListener('storage', handleStorage);
  return () => window.removeEventListener('storage', handleStorage);
}

function getSnapshot(): ListType | null {
  const stored = localStorage.getItem(preferenceKey);
  return stored === 'default' || stored === 'user' ? stored : null;
}

function getServerSnapshot(): null {
  return null;
}

export function useListPreference(isAdmin: boolean | undefined) {
  const preference = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const currentList = preference ?? (isAdmin === false ? 'user' : 'default');

  function setCurrentList(list: ListType) {
    localStorage.setItem(preferenceKey, list);
    window.dispatchEvent(new StorageEvent('storage', { key: preferenceKey, newValue: list }));
  }

  return [currentList, setCurrentList] as const;
}
