import { apiRequest } from "./api";
import type { HomeStall } from "./home-page";

type Follow = { isFollowing: boolean };

export function getFollowedStalls(accessToken: string) {
  return apiRequest<HomeStall[]>("/follows", { token: accessToken });
}

export function getFollow(accessToken: string, stallId: string) {
  return apiRequest<Follow>(`/follows/${encodeURIComponent(stallId)}`, { token: accessToken });
}

export function setFollow(accessToken: string, stallId: string, isFollowing: boolean) {
  return apiRequest<Follow>(`/follows/${encodeURIComponent(stallId)}`, { method: isFollowing ? "PUT" : "DELETE", token: accessToken });
}
