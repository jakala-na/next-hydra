"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

export interface LogoLoopProps {
  logos: readonly { node: ReactNode; title: string }[];
}

/** Pixels per second. */
const SPEED = 120;
/** Seconds to ease between moving and paused. */
const EASING = 0.25;
/** Copies beyond the visible width, so the loop never shows a gap. */
const SPARE_COPIES = 2;

/** A strip of logos that scrolls forever and pauses under the pointer. */
export function LogoLoop({ logos }: LogoLoopProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const isHoveredRef = useRef(false);
  const [listWidth, setListWidth] = useState(0);
  const [copyCount, setCopyCount] = useState(SPARE_COPIES);

  useEffect(() => {
    const container = containerRef.current;
    const list = listRef.current;
    if (!container || !list) {
      return;
    }
    const observer = new ResizeObserver(() => {
      const width = Math.ceil(list.getBoundingClientRect().width);
      if (width > 0) {
        setListWidth(width);
        setCopyCount(Math.ceil(container.clientWidth / width) + SPARE_COPIES);
      }
    });
    observer.observe(container);
    observer.observe(list);
    return () => {
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    const { matches: prefersReducedMotion } = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    );
    if (!track || listWidth === 0 || prefersReducedMotion) {
      return;
    }
    let previous: number | undefined;
    let offset = 0;
    let velocity = 0;
    const frame = { id: 0 };
    const move = (now: number) => {
      const elapsed = (now - (previous ?? now)) / 1000;
      previous = now;
      const target = isHoveredRef.current ? 0 : SPEED;
      velocity += (target - velocity) * (1 - Math.exp(-elapsed / EASING));
      offset = (offset + velocity * elapsed) % listWidth;
      track.style.transform = `translate3d(${-offset}px, 0, 0)`;
      frame.id = requestAnimationFrame(move);
    };
    frame.id = requestAnimationFrame(move);
    return () => {
      cancelAnimationFrame(frame.id);
    };
  }, [listWidth]);

  return (
    <div
      aria-label="Partner logos"
      className="relative overflow-x-hidden"
      ref={containerRef}
      role="region"
    >
      <div
        className="relative z-0 flex w-max select-none flex-row will-change-transform motion-reduce:transform-none"
        onMouseEnter={() => {
          isHoveredRef.current = true;
        }}
        onMouseLeave={() => {
          isHoveredRef.current = false;
        }}
        ref={trackRef}
      >
        {Array.from({ length: copyCount }, (_, copy) => (
          <ul
            aria-hidden={copy > 0}
            className="flex items-center"
            key={copy}
            ref={copy === 0 ? listRef : undefined}
          >
            {logos.map(({ node, title }) => (
              <li
                className="mr-8 flex-none text-[length:28px] leading-[1]"
                key={title}
              >
                <span className="inline-flex items-center">{node}</span>
              </li>
            ))}
          </ul>
        ))}
      </div>
    </div>
  );
}
