import React, { useEffect, useRef } from "react";

const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

// Shared overlay shell: dims the page, scales its content in (0.96 to 1), traps focus,
// closes on Esc, and returns focus to whatever opened it.
export function Overlay({ onClose, labelledBy, label, tone = "paper", className = "", children }) {
  const ref = useRef(null);
  useEffect(() => {
    const opener = document.activeElement;
    const box = ref.current;
    (box?.querySelector("[data-autofocus]") || box?.querySelector(FOCUSABLE) || box)?.focus();
    return () => {
      if (opener && document.contains(opener)) opener.focus?.({ preventScroll: true });
    };
  }, []);
  function key(e) {
    if (e.key === "Escape") {
      e.stopPropagation();
      e.preventDefault();
      onClose();
    } else if (e.key === "Tab") {
      const list = [...ref.current.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null || x === document.activeElement);
      if (!list.length) return e.preventDefault();
      const first = list[0],
        last = list[list.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }
  return (
    <div className={"overlay " + tone} onClick={onClose} onKeyDown={key}>
      <section
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-label={labelledBy ? undefined : label}
        tabIndex={-1}
        className={"overlay-body " + className}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </section>
    </div>
  );
}

export function Modal({ modal, close, state, onClear }) {
  return (
    <Overlay onClose={close} labelledBy="dialog-title" className="modal">
      <h2 id="dialog-title">{modal.type === "clear" ? "Clear completed and cancelled history?" : "Download log"}</h2>
      {modal.type === "clear" ? (
        <>
          <p>Saved files and failed downloads will be kept.</p>
          <div className="actions">
            <button data-autofocus onClick={close}>Keep history</button>
            <button className="primary" onClick={onClear}>
              Clear history
            </button>
          </div>
        </>
      ) : (
        <>
          <pre tabIndex={0}>{state.jobs.find((j) => j.id === modal.id)?.log || "No log yet."}</pre>
          <button data-autofocus onClick={close}>Done</button>
        </>
      )}
    </Overlay>
  );
}
