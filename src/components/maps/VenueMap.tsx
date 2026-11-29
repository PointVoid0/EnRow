"use client";

import dynamic from "next/dynamic";
import type { VenueMapProps } from "./VenueMapInner";

const DynamicVenueMap = dynamic(
  () => import("./VenueMapInner").then((mod) => mod.VenueMapInner),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-64 w-full items-center justify-center rounded-xl border border-border bg-subtle text-xs text-muted">
        Loading OpenStreetMap...
      </div>
    ),
  },
);

export function VenueMap(props: VenueMapProps) {
  return <DynamicVenueMap {...props} />;
}
