import { useEffect, type RefObject } from "react";

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/**
 * Drives the depth parallax of a `.px-stage` (see parallax-landscape.css).
 *
 * Writes three CSS variables on the stage, at most once per animation frame, and never measures
 * layout while scrolling:
 *   --ps         scroll progress through the enclosing <section>, 0 → 1
 *   --mx / --my  pointer position, -1 → 1 (fine pointers only, eased toward the target)
 *
 * Also sets `data-paused` on the stage while it is off-screen (or display:none on the other
 * breakpoint) so fog/light animations pause, and skips all work then. With
 * `prefers-reduced-motion` only the pause behaviour is installed.
 */
export function useLayerParallax(rootRef: RefObject<HTMLElement>) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const section = root.closest("section") ?? root;

    let visible = false;
    let frame = 0;
    let top = 0; // section's document offset
    let height = 1;
    let progress = 0; // scroll progress target
    let mxTarget = 0;
    let myTarget = 0;
    let mx = 0;
    let my = 0;

    const measure = () => {
      const r = section.getBoundingClientRect();
      top = r.top + window.scrollY;
      height = Math.max(r.height, 1);
      progress = clamp01((window.scrollY - top) / height);
    };

    const apply = () => {
      frame = 0;
      mx += (mxTarget - mx) * 0.08;
      my += (myTarget - my) * 0.08;
      root.style.setProperty("--ps", progress.toFixed(3));
      root.style.setProperty("--mx", mx.toFixed(3));
      root.style.setProperty("--my", my.toFixed(3));
      // keep easing the pointer until it settles
      if (Math.abs(mxTarget - mx) > 0.002 || Math.abs(myTarget - my) > 0.002) {
        frame = requestAnimationFrame(apply);
      }
    };
    const schedule = () => {
      if (!visible || frame) return;
      frame = requestAnimationFrame(apply);
    };

    const io = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        root.dataset.paused = visible ? "false" : "true";
        if (visible && !reduceMotion) {
          measure();
          schedule();
        }
      },
      { threshold: 0 },
    );
    io.observe(root);

    if (reduceMotion) {
      return () => io.disconnect();
    }

    const onScroll = () => {
      progress = clamp01((window.scrollY - top) / height);
      schedule();
    };
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      mxTarget = (e.clientX / window.innerWidth - 0.5) * 2;
      myTarget = (e.clientY / window.innerHeight - 0.5) * 2;
      schedule();
    };
    const onPointerLeave = () => {
      mxTarget = 0;
      myTarget = 0;
      schedule();
    };
    const onResize = () => {
      measure();
      schedule();
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    if (finePointer) {
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      document.documentElement.addEventListener("pointerleave", onPointerLeave);
    }
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : null;
    ro?.observe(section);

    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onPointerMove);
      document.documentElement.removeEventListener("pointerleave", onPointerLeave);
      ro?.disconnect();
      io.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [rootRef]);
}
