"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { getUnreadNotificationCount, NOTIFICATIONS_UPDATED_EVENT } from "@/lib/notifications";

export function useUnreadNotifications() {
  const { accessToken, user } = useAuth();
  const [unread, setUnread] = useState(0);
  const canSeeNotifications = Boolean(user && ["BUYER", "PENDING_SELLER", "SELLER"].includes(user.role));

  const load = useCallback(async () => {
    if (!accessToken || !canSeeNotifications) {
      setUnread(0);
      return;
    }

    try {
      setUnread((await getUnreadNotificationCount(accessToken)).unreadCount);
    } catch {
      setUnread(0);
    }
  }, [accessToken, canSeeNotifications]);

  useEffect(() => {
    void load();
    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, load);
    window.addEventListener("focus", load);

    return () => {
      window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, load);
      window.removeEventListener("focus", load);
    };
  }, [load]);

  return unread;
}
