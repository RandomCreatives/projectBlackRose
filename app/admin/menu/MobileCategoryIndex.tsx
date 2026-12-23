"use client";

import { useEffect, useRef, type ReactNode } from "react";

type Props = {
  selectedName: string;
  selectionKey: string;
  children: ReactNode;
};

/** Keep the category picker reachable below the admin bar on a small screen. */
export default function MobileCategoryIndex({ selectedName, selectionKey, children }: Props) {
  const detailsRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (detailsRef.current) detailsRef.current.open = false;
  }, [selectionKey]);

  useEffect(() => {
    const details = detailsRef.current;
    const container = details?.parentElement;
    const summary = details?.querySelector("summary");
    const header = document.querySelector(".admin-bar");
    if (!details || !container || !summary || !header) return;

    const updateOffsets = () => {
      const top = Math.ceil(header.getBoundingClientRect().height) + 8;
      const clearance = top + Math.ceil(summary.getBoundingClientRect().height) + 12;
      container.style.setProperty("--menu-sticky-top", `${top}px`);
      container.style.setProperty("--menu-sticky-clearance", `${clearance}px`);
    };

    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateOffsets);
    observer?.observe(header);
    observer?.observe(summary);
    window.addEventListener("resize", updateOffsets);
    updateOffsets();
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", updateOffsets);
      container.style.removeProperty("--menu-sticky-top");
      container.style.removeProperty("--menu-sticky-clearance");
    };
  }, []);

  return (
    <details
      ref={detailsRef}
      className="menu-category-index menu-category-index-mobile"
      onClick={(event) => {
        const target = event.target;
        if (target instanceof Element && target.closest("a.menu-category-link")) {
          event.currentTarget.open = false;
        }
      }}
    >
      <summary>
        <span>
          <small>Browse categories</small>
          <strong>{selectedName}</strong>
        </span>
        <span className="menu-add-toggle" aria-hidden="true">⌄</span>
      </summary>
      {children}
      <p className="menu-index-hint">Save edits before switching categories.</p>
    </details>
  );
}
