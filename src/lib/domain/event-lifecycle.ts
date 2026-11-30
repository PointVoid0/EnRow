import type { Database } from "@/types/database";

export type EventStatus = Database["public"]["Enums"]["event_status"];

const ALLOWED_TRANSITIONS: Record<EventStatus, readonly EventStatus[]> = {
  DRAFT: ["PUBLISHED", "CANCELLED"],
  PUBLISHED: ["REGISTRATION_CLOSED", "COMPLETED", "CANCELLED"],
  REGISTRATION_CLOSED: ["PUBLISHED", "COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
};

export function canTransitionEventStatus(from: EventStatus, to: EventStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function getAllowedEventTransitions(from: EventStatus): readonly EventStatus[] {
  return ALLOWED_TRANSITIONS[from];
}
