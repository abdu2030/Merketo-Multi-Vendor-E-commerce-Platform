"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Loading, Notice, PageHead } from "@/components/ui/states";
import { formatDateTime, messageFrom } from "@/lib/format";
import {
  announceNotificationUpdate,
  DashboardNotification,
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  NotificationListResponse
} from "@/lib/notifications";

const PAGE_SIZE = 12;

export function NotificationCenter() {
  const { accessToken, isLoading: authLoading } = useAuth();
  const [result, setResult] = useState<NotificationListResponse | null>(null);
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);
  const reload = () => setReloads((count) => count + 1);

  useEffect(() => {
    if (authLoading) {
      return;
    }

    // Someone can switch tabs before an answer arrives, so ignore the late one.
    let isCurrent = true;

    async function load(token: string) {
      setIsLoading(true);
      setError(null);

      try {
        const next = await getNotifications(token, { page, limit: PAGE_SIZE, unreadOnly });
        if (isCurrent) setResult(next);
      } catch (caught) {
        if (isCurrent) setError(messageFrom(caught, "We couldn’t load your notifications. Please try again."));
      } finally {
        if (isCurrent) setIsLoading(false);
      }
    }

    if (accessToken) {
      void load(accessToken);
    }

    return () => {
      isCurrent = false;
    };
  }, [accessToken, authLoading, page, reloads, unreadOnly]);

  const markOneRead = async (notificationId: string) => {
    if (!accessToken) {
      return;
    }

    setBusyId(notificationId);
    setError(null);

    try {
      await markNotificationRead(accessToken, notificationId);
      reload();
      announceNotificationUpdate();
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t mark that as read. Please try again."));
    } finally {
      setBusyId(null);
    }
  };

  const markAllRead = async () => {
    if (!accessToken || !result?.unreadCount) {
      return;
    }

    setMarkingAll(true);
    setError(null);

    try {
      await markAllNotificationsRead(accessToken);
      setPage(1);
      reload();
      announceNotificationUpdate();
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t mark them as read. Please try again."));
    } finally {
      setMarkingAll(false);
    }
  };

  if (authLoading || (isLoading && !result)) {
    return (
      <>
        <PageHead title="Notifications" />
        <Loading>Loading your notifications...</Loading>
      </>
    );
  }

  const notifications = result?.notifications ?? [];
  const pagination = result?.pagination;

  return (
    <>
      <PageHead
        actions={
          <button
            aria-disabled={!result?.unreadCount}
            className="btn btn-outline btn-small"
            disabled={markingAll}
            onClick={() => void markAllRead()}
            type="button"
          >
            {markingAll ? "Marking..." : "Mark all as read"}
          </button>
        }
        title="Notifications"
      />
      <p className="sr-only" role="status">
        {isLoading || error ? "" : `${result?.unreadCount || "Nothing"} unread.${pagination && pagination.totalPages > 1 ? ` Page ${pagination.page} of ${pagination.totalPages}.` : ""}`}
      </p>

      <div className="mt-6 flex gap-7 border-b border-line">
        {[
          { label: "All", value: false },
          { label: result?.unreadCount ? `Unread (${result.unreadCount})` : "Unread", value: true }
        ].map((filter) => (
          <button
            aria-pressed={unreadOnly === filter.value}
            className="h-12 border-b-[3px] border-transparent pt-[3px] font-medium aria-pressed:border-green"
            key={String(filter.value)}
            onClick={() => {
              setUnreadOnly(filter.value);
              setPage(1);
            }}
            type="button"
          >
            {filter.label}
          </button>
        ))}
      </div>

      {error ? (
        <Notice className="mt-6">
          {error}{" "}
          <button className="link" onClick={reload} type="button">
            Try again
          </button>
        </Notice>
      ) : null}

      {!isLoading && !error && !notifications.length ? (
        <div className="py-12">
          <h2 className="text-2xl">{unreadOnly ? "You’re all caught up" : "Nothing yet"}</h2>
          <p className="mt-2 text-muted">{unreadOnly ? "You’ve read everything." : "We’ll tell you here when an order moves or your account changes."}</p>
        </div>
      ) : null}

      <ul aria-busy={isLoading}>
        {notifications.map((notification) => (
          <NotificationRow
            busy={busyId === notification.id}
            key={notification.id}
            notification={notification}
            onMarkRead={markOneRead}
          />
        ))}
      </ul>

      {pagination && pagination.totalPages > 1 ? (
        <nav aria-label="Notification pages" className="mt-8 flex items-center justify-between gap-4">
          <button
            aria-disabled={page <= 1}
            className="btn btn-outline btn-small"
            disabled={isLoading}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            type="button"
          >
            Newer
          </button>
          <span className="text-muted">
            Page {page} of {pagination.totalPages}
          </span>
          <button
            aria-disabled={page >= pagination.totalPages}
            className="btn btn-outline btn-small"
            disabled={isLoading}
            onClick={() => setPage((current) => Math.min(pagination.totalPages, current + 1))}
            type="button"
          >
            Older
          </button>
        </nav>
      ) : null}
    </>
  );
}

function NotificationRow({
  notification,
  busy,
  onMarkRead
}: {
  notification: DashboardNotification;
  busy: boolean;
  onMarkRead: (id: string) => Promise<void>;
}) {
  const unread = !notification.readAt;

  return (
    <li className="grid grid-cols-[10px_minmax(0,1fr)] gap-x-3.5 border-b border-line py-4 sm:grid-cols-[10px_minmax(0,1fr)_auto]">
      <span className={`mt-2 h-2.5 w-2.5 rounded-full ${unread ? "bg-green" : ""}`}>{unread ? <span className="sr-only">Unread</span> : null}</span>
      <div className="min-w-0 break-words">
        <h2 className={`font-sans text-base tracking-normal ${unread ? "font-semibold" : "font-medium"}`}>{notification.title}</h2>
        <p className="mt-0.5">{notification.message}</p>
        {unread ? (
          <button className="link mt-1.5 py-1 text-sm" disabled={busy} onClick={() => void onMarkRead(notification.id)} type="button">
            {busy ? "Marking..." : "Mark as read"}
          </button>
        ) : null}
      </div>
      <time className="col-start-2 mt-1 text-sm text-muted sm:col-start-auto sm:mt-0.5" dateTime={notification.createdAt}>
        {formatDateTime(notification.createdAt)}
      </time>
    </li>
  );
}
