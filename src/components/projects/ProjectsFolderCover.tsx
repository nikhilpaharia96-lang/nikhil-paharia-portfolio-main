import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  motion,
  useInView,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type MotionValue,
  type Variants,
} from "framer-motion";

export type CoverProject = { id: number; title: string; image: string };

const ease = [0.16, 1, 0.3, 1] as const;

// ── Stage geometry (design pixels, scaled to fit the container) ───────────────
const STAGE = { w: 1000, h: 880 };
const CARD = { w: 226, h: 276 };
const ARC = { cx: 168, cy: 760, r: 590, phi0: -78, step: 9.4 };
const REST = { x: 196, y: 282 }; // where the cards wait, tucked behind the folder
const FOLDER = { x: 34, y: 230, w: 306, h: 214 };
const GHOSTS = 4;
const GHOST_TONES = ["#6f7480", "#9298a4", "#b8bcc6", "#d6d9e0"];

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

function arcPose(i: number, spread: number) {
  const phi = ((ARC.phi0 + i * ARC.step * spread) * Math.PI) / 180;
  return {
    x: ARC.cx + ARC.r * Math.cos(phi),
    y: ARC.cy + ARC.r * Math.sin(phi),
    rot: (phi * 180) / Math.PI + 90,
  };
}

function pose(i: number, n: number, p: number, spread: number, tilt: number) {
  const k = 0.05; // stagger: later cards leave the folder a touch later
  const pi = clamp((p - i * k) / (1 - (n - 1) * k));
  const e = 1 - Math.pow(1 - pi, 3);
  const a = arcPose(i, spread);
  const rx = REST.x + i * 3, ry = REST.y - i * 2, rr = -2 + i * 0.8;
  return {
    x: rx + (a.x - rx) * e,
    y: ry + (a.y - ry) * e,
    rot: rr + (a.rot - rr) * e + tilt * (i / Math.max(n - 1, 1)),
  };
}

type PoseMV = { p: MotionValue<number>; spread: MotionValue<number>; tilt: MotionValue<number> };

function ArcCard({
  i, n, project, mv, hint,
}: { i: number; n: number; project?: CoverProject; mv: PoseMV; hint: boolean }) {
  const x = useTransform([mv.p, mv.spread, mv.tilt] as MotionValue<number>[], ([p, s, t]: number[]) => pose(i, n, p, s, t).x);
  const y = useTransform([mv.p, mv.spread, mv.tilt] as MotionValue<number>[], ([p, s, t]: number[]) => pose(i, n, p, s, t).y);
  const rotate = useTransform([mv.p, mv.spread, mv.tilt] as MotionValue<number>[], ([p, s, t]: number[]) => pose(i, n, p, s, t).rot);

  return (
    <motion.div
      style={{ x, y, rotate, width: CARD.w, height: CARD.h, marginLeft: -CARD.w / 2, marginTop: -CARD.h / 2, zIndex: 10 + i }}
      className="absolute left-0 top-0"
    >
      <div className="group/card h-full w-full transition-transform duration-300 ease-out hover:-translate-y-3 hover:scale-[1.07]">
        <div className="relative h-full w-full overflow-hidden rounded-[22px] bg-slate-200 ring-1 ring-black/5 shadow-[0_22px_40px_-18px_rgba(15,23,42,0.55)]">
          <img src={project?.image} alt="" loading="lazy" decoding="async" draggable={false} className="h-full w-full object-cover object-top" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent opacity-0 transition-opacity duration-300 group-hover/card:opacity-100" />
          <p className="absolute inset-x-3 bottom-3 text-[15px] font-semibold leading-tight text-white opacity-0 transition-opacity duration-300 group-hover/card:opacity-100" style={{ fontFamily: "'DM Sans','Inter',sans-serif" }}>
            {project?.title}
          </p>
        </div>
      </div>
      {hint && <span className="sr-only">{project?.title}</span>}
    </motion.div>
  );
}

function GhostCard({ g, base, mv }: { g: number; base: number; mv: PoseMV }) {
  const i = base + g;
  const x = useTransform([mv.p, mv.spread] as MotionValue<number>[], ([p, s]: number[]) => {
    const a = arcPose(i, s), e = clamp(p * 1.15 - 0.15);
    return REST.x + (a.x - REST.x) * e;
  });
  const y = useTransform([mv.p, mv.spread] as MotionValue<number>[], ([p, s]: number[]) => {
    const a = arcPose(i, s), e = clamp(p * 1.15 - 0.15);
    return REST.y + (a.y - REST.y) * e;
  });
  const rotate = useTransform([mv.p, mv.spread] as MotionValue<number>[], ([p, s]: number[]) => {
    const a = arcPose(i, s), e = clamp(p * 1.15 - 0.15);
    return a.rot * e;
  });
  const opacity = useTransform(mv.p, (p) => clamp((p - 0.25) / 0.5));
  return (
    <motion.div
      aria-hidden="true"
      style={{ x, y, rotate, opacity, width: CARD.w, height: CARD.h, marginLeft: -CARD.w / 2, marginTop: -CARD.h / 2, zIndex: 9 - g, backgroundColor: GHOST_TONES[g] }}
      className="absolute left-0 top-0 rounded-[22px] shadow-[0_16px_30px_-16px_rgba(15,23,42,0.45)]"
    />
  );
}

/**
 * Closed state of the Projects section — a plain folder. Hover (or scroll it into view on
 * touch screens) and the project cards slide out and fan along an arc, trailing off into
 * ghost cards. Moving the mouse widens/narrows the fan. Click/tap opens the full stack
 * (the parent swaps it in through AnimatePresence).
 */
export default function ProjectsFolderCover({
  projects,
  total,
  onOpen,
}: {
  projects: CoverProject[];
  total: number;
  onOpen: () => void;
}) {
  const reduce = !!useReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  const stageWrapRef = useRef<HTMLDivElement>(null);
  const inView = useInView(rootRef, { amount: 0.45 });

  const [scale, setScale] = useState(0.9);
  const [canHover, setCanHover] = useState(true);
  useLayoutEffect(() => {
    const el = stageWrapRef.current;
    if (!el) return;
    const fit = () => setScale(el.clientWidth / STAGE.w);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    setCanHover(window.matchMedia("(hover: hover) and (pointer: fine)").matches);
  }, []);

  const n = Math.min(projects.length, 5);
  const target = useMotionValue(reduce ? 1 : 0.07);
  const p = useSpring(target, { stiffness: 110, damping: 17, mass: 0.9 });
  const spreadT = useMotionValue(1);
  const spread = useSpring(spreadT, { stiffness: 90, damping: 18 });
  const tiltT = useMotionValue(0);
  const tilt = useSpring(tiltT, { stiffness: 90, damping: 18 });
  const mv: PoseMV = { p, spread, tilt };

  // touch screens have no hover: fan out once the folder scrolls into view
  useEffect(() => {
    if (canHover || reduce) return;
    target.set(inView ? 1 : 0.07);
  }, [inView, canHover, reduce, target]);

  const hoverOn = () => canHover && !reduce && target.set(1);
  const hoverOff = () => {
    if (!canHover || reduce) return;
    target.set(0.07);
    spreadT.set(1);
    tiltT.set(0);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!canHover || reduce) return;
    const r = e.currentTarget.getBoundingClientRect();
    const mx = clamp((e.clientX - r.left) / r.width);
    spreadT.set(0.82 + mx * 0.4); // mouse to the right → wider fan
    tiltT.set((mx - 0.5) * 8);
  };

  // composition is centred while idle and slides left as the fan opens
  const shiftX = useTransform(p, (v) => (1 - clamp(v)) * 310);

  const wrapV: Variants = {
    hidden: { opacity: 0, y: reduce ? 0 : 40 },
    show: { opacity: 1, y: 0, transition: { duration: reduce ? 0.01 : 0.7, ease } },
    exit: { opacity: 0, y: reduce ? 0 : -50, scale: reduce ? 1 : 1.04, transition: { duration: reduce ? 0.01 : 0.5, ease: [0.5, 0, 0.75, 0] as const } },
  };

  return (
    <motion.div
      ref={rootRef}
      variants={wrapV}
      initial="hidden"
      whileInView="show"
      exit="exit"
      viewport={{ once: false, amount: 0.25 }}
      className="mx-auto w-full max-w-[56rem] py-2 sm:py-6"
    >
      <div
        role="button"
        tabIndex={0}
        onClick={onOpen}
        onPointerEnter={hoverOn}
        onPointerLeave={hoverOff}
        onPointerMove={onMove}
        onFocus={() => target.set(1)}
        onBlur={hoverOff}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpen();
          }
        }}
        aria-label={`Open the projects folder (${total} projects)`}
        className="relative block w-full cursor-pointer select-none rounded-3xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40"
      >
        <div ref={stageWrapRef} className="relative w-full overflow-hidden" style={{ height: STAGE.h * scale }}>
          <div className="absolute left-0 top-0 origin-top-left" style={{ width: STAGE.w, height: STAGE.h, transform: `scale(${scale})` }}>
            <motion.div className="absolute inset-0" style={{ x: shiftX }}>
            {/* ghost cards trailing off the arc */}
            {Array.from({ length: GHOSTS }).map((_, g) => (
              <GhostCard key={g} g={g} base={n} mv={mv} />
            ))}

            {/* project cards */}
            {Array.from({ length: n }).map((_, i) => (
              <ArcCard key={i} i={i} n={n} project={projects[i]} mv={mv} hint={false} />
            ))}

            {/* folder: back panel + tab, then the front panel on top of the cards */}
            <div className="absolute" style={{ left: FOLDER.x, top: FOLDER.y - 34, width: FOLDER.w, height: FOLDER.h, zIndex: 5 }} aria-hidden="true">
              <div className="absolute inset-x-0 bottom-0 top-[34px] rounded-[22px] bg-[#98a2b3]" />
              <div className="absolute left-0 top-0 h-[60px] w-[132px] rounded-t-[18px] bg-[#98a2b3]" />
              <div className="absolute left-[100px] top-[6px] h-[40px] w-[62px] origin-bottom-left -skew-x-[28deg] rounded-t-[14px] bg-[#98a2b3]" />
            </div>
            <div
              className="absolute rounded-[22px] bg-gradient-to-b from-[#d9dee7] to-[#c4cad6] shadow-[0_26px_40px_-20px_rgba(15,23,42,0.55)] ring-1 ring-white/50 transition-transform duration-500 ease-out"
              style={{ left: FOLDER.x, top: FOLDER.y, width: FOLDER.w, height: FOLDER.h - 0, zIndex: 40 }}
              aria-hidden="true"
            >
              <div className="absolute inset-x-5 top-3 h-px bg-white/70" />
            </div>

            {/* label */}
            <div className="absolute text-center" style={{ left: FOLDER.x, top: FOLDER.y + FOLDER.h + 26, width: FOLDER.w, zIndex: 41 }}>
              <p className="text-[27px] font-medium text-[#141b2d]" style={{ fontFamily: "'DM Sans','Inter',sans-serif" }}>
                projects-folio 2026
              </p>
              <p className="mt-1 text-[20px] text-slate-500" style={{ fontFamily: "'DM Sans','Inter',sans-serif" }}>
                {total} projects · {canHover ? "hover to explore, click to open" : "tap to open"}
              </p>
            </div>

            {/* cursor hint (fades once the folder is active) */}
            <motion.svg
              aria-hidden="true"
              viewBox="0 0 28 34"
              width="54"
              height="66"
              className="absolute drop-shadow-[0_6px_6px_rgba(15,23,42,0.35)]"
              style={{ left: FOLDER.x + FOLDER.w - 70, top: FOLDER.y + FOLDER.h - 70, zIndex: 45, opacity: useTransform(p, (v) => clamp(1 - v * 3)) }}
              animate={reduce ? undefined : { x: [0, 5, 0], y: [0, 5, 0] }}
              transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
            >
              <path d="M3 2 L3 27 L9.5 21 L14 31 L19 28.8 L14.5 19 L23 18.4 Z" fill="#fff" stroke="#1a2238" strokeWidth="2" strokeLinejoin="round" />
            </motion.svg>
            </motion.div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
