import { useEffect, useState } from "react";
import { api } from "../api/client.ts";
import { formatDateTime } from "../lib/format.ts";

const POLL_MS = 30000;

interface NotificationItem {
  NotificationID: number;
  Title: string;
  Message: string;
  IsRead: boolean;
  CreatedAt: string;
}

// The header bell: the unread count refreshes every 30 seconds, and opening it lists the latest notifications.
export function NotificationBell() {
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  useUnreadCount(setUnread);

  async function toggle() {
    if (!open) {
      const list = await api.get<{ unreadCount: number; items: NotificationItem[] }>("/notifications");
      setItems(list.items);
      setUnread(list.unreadCount);
    }
    setOpen(!open);
  }

  async function markRead(item: NotificationItem) {
    if (item.IsRead) return;
    const result = await api.post<{ unreadCount: number }>(`/notifications/${item.NotificationID}/read`);
    setUnread(result.unreadCount);
    setItems((list) =>
      list.map((entry) =>
        entry.NotificationID === item.NotificationID ? { ...entry, IsRead: true } : entry,
      ),
    );
  }

  async function markAll() {
    await api.post("/notifications/read-all");
    setUnread(0);
    setItems((list) => list.map((entry) => ({ ...entry, IsRead: true })));
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={toggle}
        className="relative inline-flex items-center font-medium text-snow-700 hover:text-glacier-700"
        aria-label={`Notifications, ${unread} unread`}
      >
        Notifications
        {unread > 0 && (
          <span className="ml-1.5 rounded-full bg-glacier-500 px-1.5 text-xs font-semibold text-white">
            {unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-3 w-80 overflow-hidden rounded-2xl border border-white/80 bg-white shadow-lift ring-1 ring-snow-200/70">
          <div className="flex items-center justify-between border-b border-snow-100 px-3 py-2">
            <span className="font-semibold">Notifications</span>
            {unread > 0 && (
              <button type="button" className="text-xs link" onClick={markAll}>
                Mark all read
              </button>
            )}
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {items.length === 0 && <li className="px-3 py-4 text-snow-500">Nothing yet.</li>}
            {items.map((item) => (
              <li
                key={item.NotificationID}
                onClick={() => markRead(item)}
                className={`cursor-pointer border-b border-snow-100 px-3 py-2 ${item.IsRead ? "text-snow-500" : "bg-glacier-50"}`}
              >
                <p className="font-medium">{item.Title}</p>
                <p className="text-xs">{item.Message}</p>
                <p className="text-xs text-snow-400">{formatDateTime(item.CreatedAt)}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function useUnreadCount(setUnread: (count: number) => void): void {
  useEffect(() => {
    let stopped = false;
    const refresh = () =>
      api.get<{ unreadCount: number }>("/notifications/unread-count").then(
        (result) => !stopped && setUnread(result.unreadCount),
        () => undefined,
      );
    void refresh();
    const timer = window.setInterval(refresh, POLL_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [setUnread]);
}
