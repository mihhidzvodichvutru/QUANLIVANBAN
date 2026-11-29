import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { X } from 'lucide-react';

const ToastContext = createContext(null);

const TOAST_STYLES = {
  success: 'bg-[#F0FDF4] border-green-200 text-[#166534]',
  error: 'bg-red-50 border-red-200 text-[#991B1B]',
  info: 'bg-white border-stone-200 text-stone-800',
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (type, message, duration = 4000) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, type, message }]);

      if (duration > 0) {
        window.setTimeout(() => {
          dismiss(id);
        }, duration);
      }
    },
    [dismiss]
  );

  const api = useMemo(
    () => ({
      success: (message, duration) => pushToast('success', message, duration),
      error: (message, duration) => pushToast('error', message, duration),
      info: (message, duration) => pushToast('info', message, duration),
    }),
    [pushToast]
  );

  return (
    <ToastContext.Provider value={api}>
      {children}

      {/* Vùng hiển thị thông báo nổi góc trên phải */}
      <div
        aria-live="polite"
        className="fixed top-4 right-4 z-50 flex flex-col gap-2 w-full max-w-sm pointer-events-none"
      >
        {toasts.map((item) => (
          <div
            key={item.id}
            role="status"
            className={`pointer-events-auto flex items-start justify-between gap-3 px-4 py-3 border rounded-[2px] shadow-[0_4px_16px_rgba(28,25,23,0.08)] text-sm font-medium ${
              TOAST_STYLES[item.type] || TOAST_STYLES.info
            }`}
          >
            <span className="leading-snug">{item.message}</span>
            {/* Icon-only utility button (nút đóng X) được phép dùng Lucide 1.5px */}
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              aria-label="Đóng thông báo"
              className="shrink-0 opacity-70 hover:opacity-100 transition-opacity cursor-pointer"
            >
              <X className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast phải được sử dụng bên trong ToastProvider.');
  }
  return context;
}