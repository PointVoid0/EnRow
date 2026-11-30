import Link from "next/link";
import { EventEditorForm } from "@/components/events/EventEditorForm";

export default function NewEventPage() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">Create event</h1>
          <p className="mt-1 text-sm text-muted">
            Start as a draft, configure tiers and venue pin, then publish when ready.
          </p>
        </div>
        <Link href="/dashboard" className="text-sm font-semibold text-accent hover:underline">
          Back to dashboard
        </Link>
      </div>

      <EventEditorForm />
    </div>
  );
}
