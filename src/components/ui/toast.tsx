import React, { createContext, useContext, useState, useCallback } from 'react';

type Toast = {
  id: string;
  title?: string;
  description?: string;
  variant?: 'success' | 'error' | 'info';
  href?: string;
  duration?: number;
};

type ToastContextValue = {
  toast: (t: Omit<Toast, 'id'>) => void;
};

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const toast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Math.random().toString(36).slice(2, 9);
    const toastObj: Toast = { id, ...t };
    setToasts((prev) => [toastObj, ...prev].slice(0, 5));

    setTimeout(() => {
      setToasts((prev) => prev.filter((x) => x.id !== id));
    }, t.duration ?? 4000);
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div aria-live="assertive" className="fixed top-4 right-4 z-[100] space-y-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`w-80 max-w-sm pointer-events-auto rounded-lg shadow-lg ring-1 ring-white/10 overflow-hidden animate-in fade-in-0 slide-in-from-right-4 ${
              t.variant === 'success' ? 'bg-green-600 text-white' : t.variant === 'error' ? 'bg-red-600 text-white' : 'bg-gray-800 text-white'
            }`}
          >
            <div className="p-3">
              {t.title && <div className="font-semibold">{t.title}</div>}
              {t.description && <div className="text-sm mt-1">{t.description}</div>}
              {t.href && (
                <a href={t.href} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-sm font-medium text-purple-300 underline">
                  Watch
                </a>
              )}
            </div>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};

export const useToast = () => {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within a ToastProvider');
  return ctx;
};
