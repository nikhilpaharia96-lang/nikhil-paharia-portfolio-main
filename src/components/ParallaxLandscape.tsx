import { useRef, type CSSProperties } from "react";
import { useLayerParallax } from "./useLayerParallax";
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

export default function ParallaxLandscape({ src, position, filter, masks, className = "" }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);

  useLayerParallax(rootRef);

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
