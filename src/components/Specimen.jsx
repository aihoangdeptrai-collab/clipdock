import React from "react";

// A live sample set beside a setting, so the setting can be judged by what it produces.
export function Specimen({ label, live = false, children, className = "" }) {
  return (
    <div className={"specimen " + className}>
      <p className="sp-label">{label}</p>
      <div className="sp-body" aria-live={live ? "polite" : undefined}>
        {children}
      </div>
    </div>
  );
}

// One empty-state pattern for every tab: an authored drawing, a statement, then actions.
export function EmptyState({ art, children, className = "" }) {
  return (
    <div className={"empty-state " + className}>
      {art ? <div className="es-art">{art}</div> : null}
      <div className="es-copy">{children}</div>
    </div>
  );
}

// Search: a contact sheet of frames with crop marks around the one example result.
export function ContactSheet() {
  const frames = [];
  for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) frames.push([c * 112 + 8, r * 70 + 8, r * 3 + c + 1]);
  return (
    <svg className="art" width="360" height="164" viewBox="0 0 360 164" role="img" aria-label="A contact sheet with one result marked">
      {frames.map(([x, y, n]) => (
        <g key={n}>
          <rect x={x} y={y} width="96" height="54" fill="none" stroke="currentColor" strokeOpacity=".35" />
          {n !== 2 && <text x={x + 6} y={y + 48} fontSize="11" fill="currentColor" fillOpacity=".5">{String(n).padStart(2, "0")}</text>}
        </g>
      ))}
      <g className="art-selected-frame">
        <rect x="120" y="8" width="96" height="54" fill="var(--rule)" />
        <path d="M120 62 150 34l16 14 20-24 30 38Z" fill="currentColor" fillOpacity=".55" />
        <circle cx="194" cy="24" r="6" fill="currentColor" fillOpacity=".55" />
        <g fill="none" stroke="var(--primary)" strokeWidth="1.5" strokeLinecap="square">
          <path d="M111 13V1h12M213 1h12v12M225 57v12h-12M123 69h-12V57" />
        </g>
      </g>
    </svg>
  );
}

// Queue: a film strip feeding a tray, all on one baseline.
export function StripTray() {
  return (
    <svg className="art" width="360" height="96" viewBox="0 0 360 96" role="img" aria-label="A film strip feeding a tray">
      <path d="M0 88H360" stroke="currentColor" strokeOpacity=".35" />
      <g className="art-strip-outline" fill="none" stroke="currentColor" strokeWidth="1.5">
        <rect x="8" y="30" width="170" height="40" />
        <path d="M8 38h170M8 62h170" />
        <path d="M60 30v40M114 30v40" strokeOpacity=".6" />
      </g>
      <g className="art-strip-perforations" fill="currentColor" fillOpacity=".5">
        {Array.from({ length: 12 }, (_, i) => (
          <rect key={i} x={14 + i * 14} y="33" width="6" height="3" />
        ))}
        {Array.from({ length: 12 }, (_, i) => (
          <rect key={"b" + i} x={14 + i * 14} y="64" width="6" height="3" />
        ))}
      </g>
      <g fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="miter">
        <path d="M198 52 206 88H320L328 52" />
        <path d="M178 50h22" strokeDasharray="3 4" strokeOpacity=".6" />
      </g>
      <rect x="236" y="58" width="44" height="25" fill="var(--rule)" />
      <g fill="none" stroke="var(--primary)" strokeWidth="1.5" strokeLinecap="square">
        <path d="M231 66V54h12M273 54h12v12M285 75v12h-12M243 87h-12V75" />
      </g>
    </svg>
  );
}
