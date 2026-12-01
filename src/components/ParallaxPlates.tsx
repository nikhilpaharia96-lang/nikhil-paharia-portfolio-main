import { useRef, type CSSProperties } from "react";
import { useLayerParallax } from "./useLayerParallax";
import "./parallax-landscape.css";

/**
 * ParallaxPlates — the desktop hero landscape built from separate, clean depth plates (not cut-outs
 * of one flat photo), so the layers can travel much further than in ParallaxLandscape without any
 * double edges. Every plate is authored on the same 1536×1024 canvas, so they line up under one
 * `cover` + position.
 *
 *   far      sky, sun and distant mountains (opaque)
 *   fog A    valley mist
 *   mid      misty pine hills (alpha)
 *   fog B    mist drifting in front of the hills (opposite direction)
 *   terrace  sunlit tea terraces, bottom-right (alpha)
 *   light    warm glow that follows the sun in the far plate
 *
 * Depth parallax (scroll + mouse) comes from useLayerParallax; fog/glow drift is pure CSS.
 * `wash` fades the left side to white on a diagonal so the headline stays readable.
 */

export interface LandscapePlates {
  far: string;
  mid: string;
  terrace: string;
  /** Alpha-only soft glow centred on the sun of the far plate. */
  light: string;
}

interface Props {
  plates: LandscapePlates;
  /** CSS background-position shared by every plate. */
  position?: string;
  /** Fade the left side to white (desktop hero text column). */
  wash?: boolean;
  className?: string;
}

/**
 * Travel per layer in px at full strength (see DEPTH in ParallaxLandscape for the meaning of
 * sy / dx / dy). These can be larger than the flat-photo version because each plate is clean.
 * Budget: the stage is scaled by --px-overscan (1.1 → 5% each side ≈ 40px at 800px tall), so
 * keep the largest |sy| + |dy| under that.
 */
const DEPTH = {
  far: { sy: -6, dx: -3, dy: -2 },
  fogA: { sy: -10, dx: -6, dy: -3 },
  mid: { sy: -18, dx: -10, dy: -5 },
  fogB: { sy: -22, dx: -13, dy: -6 },
  terrace: { sy: -30, dx: -20, dy: -8 },
  light: { sy: -6, dx: -3, dy: -2 }, // moves with the far plate so the glow stays on the sun
} as const;

type Depth = (typeof DEPTH)[keyof typeof DEPTH];

const style = (vars: Record<string, string | number>) => vars as CSSProperties;
const depth = (d: Depth) => ({ "--px-sy": d.sy, "--px-dx": d.dx, "--px-dy": d.dy });
const img = (url: string) => `url(${url})`;

// Soft horizontal bands for the two fog sheets (the plates already carry plenty of baked-in mist).
const FOG_A_BAND = "linear-gradient(to bottom, transparent 36%, #000 50%, transparent 66%)";
const FOG_B_BAND = "linear-gradient(to bottom, transparent 52%, #000 66%, transparent 84%)";

export default function ParallaxPlates({ plates, position = "50% 50%", wash = true, className = "" }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  useLayerParallax(rootRef);

  return (
    <div
      ref={rootRef}
      className={`px-stage ${className}`}
      aria-hidden="true"
      data-paused="false"
      style={style({ "--pos": position, "--px-overscan": 1.1 })}
    >
      {/* far: sky, sun, distant mountains */}
      <div className="px-layer px-plate" style={style({ "--img": img(plates.far), ...depth(DEPTH.far) })} />

      {/* fog A — valley between the far mountains and the pine hills */}
      <div
        className="px-layer px-masked px-fog"
        style={style({ "--mask": FOG_A_BAND, "--fog-o": 0.3, "--fog-dur": "110s", ...depth(DEPTH.fogA) })}
      >
        <div className="px-fog__drift" />
      </div>

      {/* mid: misty pine hills */}
      <div className="px-layer px-plate" style={style({ "--img": img(plates.mid), ...depth(DEPTH.mid) })} />

      {/* fog B — drifting in front of the hills, opposite direction */}
      <div
        className="px-layer px-masked px-fog px-fog--rev"
        style={style({ "--mask": FOG_B_BAND, "--fog-o": 0.26, "--fog-dur": "150s", ...depth(DEPTH.fogB) })}
      >
        <div className="px-fog__drift" />
      </div>

      {/* terraces: sunlit foreground */}
      <div className="px-layer px-plate" style={style({ "--img": img(plates.terrace), ...depth(DEPTH.terrace) })} />

      {/* sunlight glow, tracks the sun in the far plate */}
      <div
        className="px-layer px-masked px-light"
        style={style({ "--mask": img(plates.light), ...depth(DEPTH.light) })}
      />

      {/* static (never parallaxed) diagonal wash: white on the left, clear on the right */}
      {wash && <div className="px-wash" />}
    </div>
  );
}
