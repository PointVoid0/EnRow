"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";

export function QrTicketCard({
  qrPayload,
  ticketCode,
  attendeeName,
  tierName,
}: {
  qrPayload: string;
  ticketCode: string;
  attendeeName: string;
  tierName: string;
}) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(qrPayload, {
      width: 260,
      margin: 2,
      errorCorrectionLevel: "M",
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [qrPayload]);

  return (
    <div className="rounded-2xl border border-border bg-surface p-6 text-center shadow-sm">
      <p className="text-xs font-semibold text-accent">{tierName}</p>
      <p className="mt-1 text-lg font-bold text-ink">{attendeeName}</p>

      <div className="mx-auto mt-5 flex h-[240px] w-[240px] items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-3">
        {dataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={dataUrl}
            alt={`Ticket QR code for ${attendeeName}`}
            width={220}
            height={220}
            className="h-full w-full object-contain"
          />
        ) : (
          <span className="text-xs text-muted">Rendering QR...</span>
        )}
      </div>

      <div className="mt-4 inline-block rounded-lg bg-subtle px-4 py-2 font-mono text-base font-bold tracking-wider text-ink tabular-nums">
        {ticketCode}
      </div>
      <p className="mt-2 text-xs text-muted">
        Show this code at the event gate for check-in.
      </p>
    </div>
  );
}
