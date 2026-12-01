import { useEffect, useRef, type CSSProperties } from "react";
import "./parallax-landscape.css";

/**
 * ParallaxLandscape — the hero's tea-garden photo as a stack of depth layers, with drifting fog,
 * a pulsing sunlight glow and a real depth parallax (scroll + mouse).
 *
 * The photo is stacked in a few depth layers so the fog can sit *between* them: the same image is
 * repeated and cut out with soft alpha masks (`*-mid / -terrace.webp`, authored in the photo's own
 * coordinates so they line up under the same `cover` + position). Fog hides behind the nearer hills.
 *
 *   far      sky + distant mountains (whole photo)
 *   fog A    valley mist
 *   mid      misty hills + tree line
 *   fog B    mist drifting across the hills (opposite direction)
 *   terrace  tea terraces + foreground
 *   light    warm sun glow + faint rays, slowly swelling and fading
 *
 * Parallax: every layer is nudged by a different amount, so the nearer the layer, the further it
 * travels (see DEPTH). Two inputs drive it, both written as CSS variables on the stage (one write
 * per animation frame, nothing is measured during scroll):
 *   --ps        scroll progress through the hero, 0 → 1
 *   --mx / --my pointer position, -1 → 1 (fine pointers only, eased)
 * The layers are scaled up a touch (see --px-overscan in the CSS) so shifting never exposes an edge.
 *
 * Everything animates with transform/opacity only. Paused when off-screen; static for
 * `prefers-reduced-motion`.
 */

export interface LandscapeMasks {
  mid: string;
  terrace: string;
  fogA: string;
  fogB: string;
  light: string;
}

interface Props {
  src: string;
  /** CSS background-position / mask-position, identical for photo and masks. */
  position: string;
  /** Optional CSS filter applied to the photo layers (brightness/saturate tweaks). */
  filter?: string;
  masks: LandscapeMasks;
  className?: string;
}

/**
 * Travel per layer, in px, at full strength.
 *   sy  vertical drift over the hero's scroll (negative = rises faster than the page = nearer)
 *   dx  horizontal shift when the pointer is at the screen edge (negative = opposite the pointer)
 *   dy  vertical shift when the pointer is at the screen edge
 *
 * Keep these modest: today every layer is a cut-out of one flat photo, so a big offset shows a faint
 * double edge where the nearer layer slides off the copy underneath. The overscan in the CSS has to
 * cover the largest |sy| + |dy| (and |dx|). Once clean per-layer plates exist this can be pushed harder.
 */
const DEPTH = {
  far: { sy: 0, dx: 0, dy: 0 },
  fogA: { sy: -4, dx: -2, dy: -1 },
  mid: { sy: -8, dx: -4, dy: -2 },
  fogB: { sy: -10, dx: -5, dy: -2 },
  terrace: { sy: -16, dx: -9, dy: -4 },
  light: { sy: 0, dx: 0, dy: 0 }, // stays glued to the sun in the far layer
} as const;

type Depth = (typeof DEPTH)[keyof typeof DEPTH];

const style = (vars: Record<string, string | number>) => vars as CSSProperties;
const depth = (d: Depth) => ({ "--px-sy": d.sy, "--px-dx": d.dx, "--px-dy": d.dy });

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export default function ParallaxLandscape({ src, position, filter, masks, className = "" }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);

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

    // Off-screen (or display:none on the other breakpoint) → pause fog/light and skip all parallax work.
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
  }, []);

  const base = { "--src": `url(${src})`, "--pos": position, "--filter": filter ?? "none" };
  const mask = (url: string) => `url(${url})`;

  return (
    <div
      ref={rootRef}
      className={`px-stage ${className}`}
      aria-hidden="true"
      data-paused="false"
      style={style(base)}
    >
      {/* far: sky + distant mountains */}
      <div className="px-layer px-img" style={style(depth(DEPTH.far))} />

      {/* fog A — valley between the far mountains and the misty hills */}
      <div
        className="px-layer px-masked px-fog"
        style={style({ "--mask": mask(masks.fogA), "--fog-o": 0.34, "--fog-dur": "110s", ...depth(DEPTH.fogA) })}
      >
        <div className="px-fog__drift" />
      </div>

      {/* mid: misty hills + tree line */}
      <div className="px-layer px-img px-masked" style={style({ "--mask": mask(masks.mid), ...depth(DEPTH.mid) })} />

      {/* fog B — drifting across the hills, opposite direction */}
      <div
        className="px-layer px-masked px-fog px-fog--rev"
        style={style({ "--mask": mask(masks.fogB), "--fog-o": 0.3, "--fog-dur": "150s", ...depth(DEPTH.fogB) })}
      >
        <div className="px-fog__drift" />
      </div>

      {/* terraces + foreground plants */}
      <div className="px-layer px-img px-masked" style={style({ "--mask": mask(masks.terrace), ...depth(DEPTH.terrace) })} />

      {/* sunlight: glow + faint rays, tracks the sun in the far layer */}
      <div className="px-layer px-masked px-light" style={style({ "--mask": mask(masks.light), ...depth(DEPTH.light) })} />
    </div>
  );
}
