import { apiRequest } from "./api";

export type TeamMember = { id: string; fullName: string; email: string; role: "ADMIN" | "SUPPORT" };

export function getTeam(token: string) {
  return apiRequest<{ people: TeamMember[] }>("/admin/team", { token });
}

export function addToTeam(token: string, email: string) {
  return apiRequest<void>("/admin/team", { method: "POST", token, body: JSON.stringify({ email }) });
}

export function takeOffTeam(token: string, id: string) {
  return apiRequest<void>(`/admin/team/${id}`, { method: "DELETE", token });
}
