import * as React from "react";
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "framer-motion";

/**
 * Gives any card a real 3D feel: it tilts toward the pointer in perspective, lifts slightly and
 * shows a soft moving highlight. Switched off automatically for visitors who prefer reduced motion
 * and on touch screens (no hover), where it renders its children untouched.
 */
export function Tilt3D({
  children,
  className,
  max = 10,
  lift = 14,
  glare = true,
  style,
  fill = false,
}: {
  children: React.ReactNode;
  className?: string;
  /** Maximum tilt in degrees. */
  max?: number;
  /** How far the card rises towards the viewer on hover, in px. */
  lift?: number;
  glare?: boolean;
  style?: React.CSSProperties;
  /** Stretch to the parent height (equal-height grid cards). */
  fill?: boolean;
}) {
  const reduced = useReducedMotion() ?? false;
  const [canHover, setCanHover] = React.useState(false);
  React.useEffect(() => {
    setCanHover(window.matchMedia("(hover: hover) and (pointer: fine)").matches);
  }, []);

  const px = useMotionValue(0.5);
  const py = useMotionValue(0.5);
  const spring = { stiffness: 220, damping: 20, mass: 0.4 };
  const rotateY = useSpring(useTransform(px, [0, 1], [-max, max]), spring);
  const rotateX = useSpring(useTransform(py, [0, 1], [max, -max]), spring);
  const z = useSpring(0, spring);
  const glareX = useTransform(px, (v) => `${v * 100}%`);
  const glareY = useTransform(py, (v) => `${v * 100}%`);
  const glareBg = useTransform([glareX, glareY], ([x, y]) => `radial-gradient(circle at ${x} ${y}, rgba(255,255,255,0.55), rgba(255,255,255,0) 55%)`);
  const glareOpacity = useSpring(0, spring);

  if (reduced || !canHover) {
    return (
      <div className={className} style={style}>
        {children}
      </div>
    );
  }

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    px.set((e.clientX - r.left) / r.width);
    py.set((e.clientY - r.top) / r.height);
  };
  const onEnter = () => {
    z.set(lift);
    glareOpacity.set(1);
  };
  const onLeave = () => {
    px.set(0.5);
    py.set(0.5);
    z.set(0);
    glareOpacity.set(0);
  };

  return (
    <div className={className} style={{ perspective: 900, ...style }} onPointerMove={onMove} onPointerEnter={onEnter} onPointerLeave={onLeave}>
      <motion.div style={{ rotateX, rotateY, z, transformStyle: "preserve-3d", position: "relative", height: fill ? "100%" : undefined }}>
        {children}
        {glare && (
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-[inherit] mix-blend-soft-light"
            style={{ background: glareBg, opacity: glareOpacity }}
          />
        )}
      </motion.div>
    </div>
  );
}

export default Tilt3D;
