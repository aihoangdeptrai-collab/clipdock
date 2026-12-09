import React from "react";

// Problems that stop downloads, as one sentence across the top.
export function BlockingBanner({ blocking, busy, recheck }) {
  if (!blocking?.length) return null;
  return (
    <div className="blocking" role="alert">
      <p>
        {blocking.map((b, i) => (
          <span key={b.code + i}>
            {b.message}
            {b.action ? " " + b.action : ""}{" "}
          </span>
        ))}
      </p>
      <button className="link" onClick={recheck} disabled={busy}>
        {busy ? "Checking…" : "Re-check"}
      </button>
    </div>
  );
}
