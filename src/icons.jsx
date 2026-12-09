import React from "react";
// Only the marks the interface actually needs: status ticks and a warning triangle.
const P = {
  check: <path d="m5 12.5 4.5 4.5L19 7" />,
  warn: (
    <>
      <path d="M12 3.5 2.5 20h19Z" />
      <path d="M12 10v4.5M12 17.2v.3" />
    </>
  ),
  close: <path d="m6 6 12 12M6 18 18 6" />,
};
export function Icon({ name, size = 16, stroke = 2 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
    >
      {P[name] || P.check}
    </svg>
  );
}
