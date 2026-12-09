import React, { forwardRef } from "react";

// The one list-row primitive: [lead] [main] [meta] [actions], separated by a single 1 px rule.
// Search results, Queue lists, Library list view and history all use it.
export const Row = forwardRef(function Row({ as: Tag = "li", lead, meta, actions, className = "", children, ...rest }, ref) {
  return (
    <Tag ref={ref} className={"ri " + className} {...rest}>
      {lead ? <div className="ri-lead">{lead}</div> : null}
      <div className="ri-main">{children}</div>
      {meta ? <div className="ri-meta">{meta}</div> : null}
      {actions ? <div className="ri-actions">{actions}</div> : null}
    </Tag>
  );
});
