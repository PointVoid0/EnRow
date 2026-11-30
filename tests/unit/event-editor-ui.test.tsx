import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock("@/components/maps/VenueMap", () => ({
  VenueMap: () => <div data-testid="venue-map" />,
}));

import { EventEditorForm } from "@/components/events/EventEditorForm";

describe("EventEditorForm Slug Derivation", () => {
  it("continuously derives URL slug as organizer types title until slug is manually edited", () => {
    render(<EventEditorForm />);

    const titleInput = screen.getByLabelText(/event title/i) as HTMLInputElement;
    const slugInput = screen.getByLabelText(/public url slug/i) as HTMLInputElement;

    fireEvent.change(titleInput, { target: { value: "C" } });
    expect(slugInput.value).toBe("c");

    fireEvent.change(titleInput, { target: { value: "CS Week Tech Summit 2026" } });
    expect(slugInput.value).toBe("cs-week-tech-summit-2026");

    // Once user edits slug manually, further title edits stop overwriting it
    fireEvent.change(slugInput, { target: { value: "custom-slug-2026" } });
    fireEvent.change(titleInput, { target: { value: "Updated Title Ignored By Slug" } });
    expect(slugInput.value).toBe("custom-slug-2026");
  });
});
