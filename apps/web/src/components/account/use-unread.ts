"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { CHATS_READ_EVENT, countUnreadChats } from "@/lib/chats";
import { getUnreadNotificationCount, NOTIFICATIONS_UPDATED_EVENT } from "@/lib/notifications";

const countNotifications = async (accessToken: string) => (await getUnreadNotificationCount(accessToken)).unreadCount;
const countChats = async (accessToken: string) => (await countUnreadChats(accessToken)).unread;

export function useUnreadNotifications() {
  const { user } = useAuth();

  return useUnread(countNotifications, NOTIFICATIONS_UPDATED_EVENT, Boolean(user && ["BUYER", "PENDING_SELLER", "SELLER"].includes(user.role)));
}

export function useUnreadChats() {
  return useUnread(countChats, CHATS_READ_EVENT);
}

/** How many wait, counted again after the event and when someone comes back to this window. */
function useUnread(count: (accessToken: string) => Promise<number>, event: string, isAllowed = true) {
  const { accessToken } = useAuth();
  const [unread, setUnread] = useState(0);

  const load = useCallback(async () => {
    if (!accessToken || !isAllowed) {
      setUnread(0);
      return;
    }

    try {
      setUnread(await count(accessToken));
    } catch {
      setUnread(0);
    }
  }, [accessToken, count, isAllowed]);

  useEffect(() => {
    void load();
    window.addEventListener(event, load);
    window.addEventListener("focus", load);

    return () => {
      window.removeEventListener(event, load);
      window.removeEventListener("focus", load);
    };
  }, [event, load]);

  return unread;
}
