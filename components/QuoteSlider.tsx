"use client";

import React, { useEffect, useRef, useState } from "react";
import { homeStory } from "@/content/site";

// The longer archival passage gets more time than the short review.
const ROTATION_MS = [30_000, 12_000] as const;
const SLIDE_NAMES = ["Selamita, 2007", "Google review, 2025"] as const;

export default function QuoteSlider() {
  const [enhanced, setEnhanced] = useState(false);
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [motionAllowed, setMotionAllowed] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [onScreen, setOnScreen] = useState(false);
  const [pageVisible, setPageVisible] = useState(true);
  const [announcement, setAnnouncement] = useState("");
  const sliderRef = useRef<HTMLDivElement>(null);
  const pointerPauseTarget = useRef<boolean | null>(null);

  useEffect(() => {
    setEnhanced(true);
    const preference = typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;
    const updateMotion = () => setMotionAllowed(preference !== null && !preference.matches);
    updateMotion();
    if (preference?.addEventListener) preference.addEventListener("change", updateMotion);
    else preference?.addListener(updateMotion);

    const updateVisibility = () => setPageVisible(document.visibilityState === "visible");
    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);

    const target = sliderRef.current;
    const observer = "IntersectionObserver" in window && target
      ? new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting), { threshold: 0.15 })
      : null;
    if (observer && target) observer.observe(target);
    else setOnScreen(true);

    return () => {
      if (preference?.removeEventListener) preference.removeEventListener("change", updateMotion);
      else preference?.removeListener(updateMotion);
      document.removeEventListener("visibilitychange", updateVisibility);
      observer?.disconnect();
    };
  }, []);

  const autoPlaying = enhanced && motionAllowed && !paused && !hovered && onScreen && pageVisible;
  useEffect(() => {
    if (!autoPlaying) return;
    const timer = window.setTimeout(() => {
      setActive((current) => (current + 1) % SLIDE_NAMES.length);
      setAnnouncement("");
    }, ROTATION_MS[active]);
    return () => window.clearTimeout(timer);
  }, [active, autoPlaying]);

  const showSlide = (direction: -1 | 1) => {
    const next = (active + direction + SLIDE_NAMES.length) % SLIDE_NAMES.length;
    setActive(next);
    setPaused(true);
    setAnnouncement(`Showing quote ${next + 1} of ${SLIDE_NAMES.length}: ${SLIDE_NAMES[next]}.`);
  };

  return (
    <div
      ref={sliderRef}
      className={`quote-carousel${enhanced ? " is-enhanced" : ""}`}
      role={enhanced ? "region" : undefined}
      aria-roledescription={enhanced ? "carousel" : undefined}
      aria-label={enhanced ? "Stories and reviews" : undefined}
      data-auto-playing={autoPlaying ? "true" : "false"}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={(event) => {
        if (!event.relatedTarget || !event.currentTarget.contains(event.relatedTarget as Node)) setPaused(true);
      }}
    >
      <div className="quote-window">
        <div
          className="quote-track"
          style={enhanced ? { transform: `translateX(-${active * 100}%)` } : undefined}
          aria-live="off"
        >
          <div
            className="quote-slide"
            role={enhanced ? "group" : undefined}
            aria-roledescription={enhanced ? "slide" : undefined}
            aria-label={enhanced ? "1 of 2" : undefined}
            aria-hidden={enhanced && active !== 0 ? true : undefined}
          >
            <p className="archive-kicker">From the archives · 2007</p>
            <blockquote>
              <p className="archive-lead">
                “{homeStory.archive.opening} <em>{homeStory.archive.highlight}</em>
              </p>
              <p className="archive-body">{homeStory.archive.body}”</p>
            </blockquote>
            <cite>
              <span>{homeStory.archive.publication}</span><br />{homeStory.archive.issue}
            </cite>
          </div>

          <div
            className="quote-slide"
            role={enhanced ? "group" : undefined}
            aria-roledescription={enhanced ? "slide" : undefined}
            aria-label={enhanced ? "2 of 2" : undefined}
            aria-hidden={enhanced && active !== 1 ? true : undefined}
          >
            <p className="archive-kicker">A guest’s words</p>
            <blockquote className="guest-quote">
              “{homeStory.review.opening} <em>{homeStory.review.highlight}</em> {homeStory.review.ending}”
            </blockquote>
            <cite>{homeStory.review.attribution}</cite>
          </div>
        </div>
      </div>

      {enhanced ? (
        <div className="quote-controls" aria-label="Quote controls">
          <button type="button" className="quote-arrow" aria-label="Previous quote" onClick={() => showSlide(-1)}>
            <span aria-hidden="true">←</span>
          </button>
          <span className="quote-count" aria-hidden="true">{String(active + 1).padStart(2, "0")} / 02</span>
          <button type="button" className="quote-arrow" aria-label="Next quote" onClick={() => showSlide(1)}>
            <span aria-hidden="true">→</span>
          </button>
          {motionAllowed ? (
            <button
              type="button"
              className="quote-toggle"
              onPointerDown={() => { pointerPauseTarget.current = !paused; }}
              onPointerCancel={() => { pointerPauseTarget.current = null; }}
              onBlur={() => { pointerPauseTarget.current = null; }}
              onClick={(event) => {
                // Focus stops rotation, but a pointer click should retain the action
                // that was visible when the pointer was pressed.
                const nextPaused = event.detail === 0 ? !paused : (pointerPauseTarget.current ?? !paused);
                pointerPauseTarget.current = null;
                setPaused(nextPaused);
              }}
            >
              {paused ? "Play" : "Pause"}<span className="sr-only"> automatic quote rotation</span>
            </button>
          ) : null}
        </div>
      ) : null}
      <span className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</span>
    </div>
  );
}
