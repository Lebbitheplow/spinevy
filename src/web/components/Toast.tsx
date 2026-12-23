import { useEffect, useSyncExternalStore } from 'react';

interface Action { label: string; run: () => void }
interface Message { id: number; text: string; action?: Action | undefined }

let current: Message | null = null;
let nextId = 1;
const listeners = new Set<() => void>();
const set = (message: Message | null) => { current = message; listeners.forEach((l) => l()); };

export const showToast = (text: string, action?: Action) => set({ id: nextId++, text, action });

export function Toast() {
  const message = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => current);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => set(null), message.action ? 8000 : 5000);
    return () => clearTimeout(timer);
  }, [message]);
  return (
    <div className="toast-area" role="status">
      {message && (
        <div className="toast" key={message.id}>
          <span>{message.text}</span>
          {message.action && <button onClick={() => { message.action!.run(); set(null); }}>{message.action.label}</button>}
        </div>
      )}
    </div>
  );
}
