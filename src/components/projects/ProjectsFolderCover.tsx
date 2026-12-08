import { motion, useReducedMotion, type Variants } from "framer-motion";
import { FolderOpen } from "lucide-react";

export type CoverProject = { id: number; title: string; image: string };

const ease = [0.16, 1, 0.3, 1] as const;

// Positions are % of the cover; rotation fans the cards out of the folder.
const CARDS = [
  { left: "4%",  top: "12%", w: "29%", h: "50%", rot: -17 },
  { left: "17%", top: "17%", w: "30%", h: "47%", rot: -8 },
  { left: "37%", top: "7%",  w: "33%", h: "55%", rot: 0 },
  { left: "65%", top: "5%",  w: "31%", h: "58%", rot: 13 },
];

// Folder silhouette (tab on the left), normalised so it can clip any size.
const FOLDER_PATH =
  "M 0.07 0.1333 H 0.34 C 0.395 0.1333 0.4 0.25 0.455 0.25 H 0.93 Q 0.97 0.25 0.97 0.3167 V 0.8667 Q 0.97 0.9667 0.91 0.9667 H 0.09 Q 0.03 0.9667 0.03 0.8667 V 0.2 Q 0.03 0.1333 0.07 0.1333 Z";

/**
 * Closed "folder" state of the Projects section: project cards peek out of a frosted
 * folder. Clicking it opens the folder — the cards lift away and the full project
 * stack is revealed (handled by the parent through AnimatePresence).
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
  const cards = CARDS.map((c, i) => ({ ...c, project: projects[i % Math.max(projects.length, 1)] }));

  const cardV: Variants = {
    hidden: { y: reduce ? 0 : -90, scale: reduce ? 1 : 1.12, opacity: 0, rotate: 0 },
    show: (i: number) => ({
      y: 0, scale: 1, opacity: 1, rotate: CARDS[i].rot,
      transition: reduce ? { duration: 0.01 } : { type: "spring", stiffness: 110, damping: 15, delay: 0.12 + i * 0.07 },
    }),
    exit: (i: number) => ({
      y: reduce ? 0 : -170, scale: reduce ? 1 : 1.22, opacity: 0, rotate: CARDS[i].rot * 0.25,
      transition: { duration: reduce ? 0.01 : 0.55, ease: [0.5, 0, 0.75, 0] as const, delay: i * 0.04 },
    }),
  };
  const panelV: Variants = {
    hidden: { y: reduce ? 0 : 50, opacity: 0, rotateX: 0 },
    show: { y: 0, opacity: 1, rotateX: 0, transition: { duration: reduce ? 0.01 : 0.7, ease, delay: 0.05 } },
    exit: { y: reduce ? 0 : 80, rotateX: reduce ? 0 : -55, opacity: 0, transition: { duration: reduce ? 0.01 : 0.5, ease: [0.5, 0, 0.75, 0] as const } },
  };

  return (
    <motion.div
      initial="hidden"
      whileInView="show"
      exit="exit"
      viewport={{ once: false, amount: 0.3 }}
      className="mx-auto w-full max-w-[34rem] py-4 sm:py-8"
    >
      <svg width="0" height="0" className="absolute" aria-hidden="true" focusable="false">
        <defs>
          <clipPath id="np-folder-clip" clipPathUnits="objectBoundingBox">
            <path d={FOLDER_PATH} />
          </clipPath>
        </defs>
      </svg>

      <div
        role="button"
        tabIndex={0}
        onClick={onOpen}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpen();
          }
        }}
        aria-label={`Open the projects folder (${total} projects)`}
        className="group relative block w-full aspect-[1046/885] cursor-pointer select-none rounded-3xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40"
        style={{ perspective: 1000 }}
      >
        {/* soft floor shadow */}
        <div className="absolute inset-x-[6%] bottom-[2%] h-[10%] rounded-full bg-blue-900/15 blur-2xl transition-all duration-500 group-hover:bg-blue-900/25 group-hover:blur-3xl" aria-hidden="true" />

        {/* cards peeking out of the folder */}
        {cards.map((c, i) => (
          <motion.div
            key={i}
            custom={i}
            variants={cardV}
            className="absolute"
            style={{ left: c.left, top: c.top, width: c.w, height: c.h, zIndex: i === 2 ? 3 : i === 1 ? 2 : 1 }}
            aria-hidden="true"
          >
            <motion.div
              animate={reduce ? undefined : { y: [0, -6, 0] }}
              transition={{ duration: 4 + i * 0.6, repeat: Infinity, ease: "easeInOut", delay: i * 0.3 }}
              className="h-full w-full"
            >
              <div className="h-full w-full transition-transform duration-500 ease-out group-hover:-translate-y-3 group-hover:scale-[1.03]">
                <div className="h-full w-full overflow-hidden rounded-[clamp(0.8rem,3.2vw,1.5rem)] bg-gradient-to-b from-[#2d66e8] to-[#1e3fc4] ring-1 ring-white/40 shadow-[0_18px_34px_-14px_rgba(15,45,140,0.65)]">
                  <img
                    src={c.project?.image}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    className="h-full w-full object-cover object-top"
                  />
                  <div className="absolute inset-0 rounded-[inherit] bg-gradient-to-b from-white/10 via-transparent to-blue-900/30" />
                </div>
              </div>
            </motion.div>
          </motion.div>
        ))}

        {/* frosted folder front */}
        <motion.div
          variants={panelV}
          className="absolute inset-x-0 bottom-0 z-10 aspect-[1000/600]"
          style={{ transformOrigin: "50% 100%", transformPerspective: 900 }}
        >
          <div className="h-full w-full drop-shadow-[0_26px_26px_rgba(29,80,200,0.28)] transition-transform duration-500 ease-out group-hover:translate-y-1">
            <div
              className="relative h-full w-full backdrop-blur-[14px]"
              style={{
                clipPath: "url(#np-folder-clip)",
                background:
                  "linear-gradient(180deg, rgba(36,96,232,0.96) 0%, rgba(62,118,236,0.9) 26%, rgba(150,184,248,0.78) 46%, rgba(238,244,255,0.97) 62%, #ffffff 100%)",
              }}
            >
              {/* label (bottom-right) */}
              <div className="absolute right-[8%] bottom-[11%] text-right" style={{ fontFamily: "'DM Sans','Inter',sans-serif" }}>
                <p className="text-[clamp(0.55rem,2.2vw,0.8rem)] font-bold uppercase tracking-[0.22em] text-[#1d6feb]">Selected Work</p>
                <p className="mt-0.5 text-[clamp(1.5rem,6.4vw,2.7rem)] leading-none text-[#0b1530]" style={{ fontFamily: "'Caveat', cursive", fontWeight: 700 }}>
                  Projects
                </p>
                <p className="mt-1 text-[clamp(0.62rem,2.5vw,0.9rem)] text-slate-500">{total} projects inside</p>
              </div>

              {/* open hint (bottom-left) */}
              <div className="absolute left-[8%] bottom-[11%] flex items-center gap-[clamp(0.4rem,1.6vw,0.7rem)]">
                <span className="relative flex h-[clamp(2.2rem,8vw,3.2rem)] w-[clamp(2.2rem,8vw,3.2rem)] items-center justify-center rounded-full bg-[#1d6feb] text-white shadow-[0_10px_22px_-8px_rgba(29,111,235,0.8)] transition-transform duration-300 group-hover:scale-110">
                  {!reduce && <span className="absolute inset-0 rounded-full bg-[#1d6feb]/50 animate-ping" aria-hidden="true" />}
                  <FolderOpen className="relative h-[48%] w-[48%]" strokeWidth={2} aria-hidden="true" />
                </span>
                <span className="text-[clamp(0.62rem,2.5vw,0.9rem)] font-semibold text-slate-500" style={{ fontFamily: "'DM Sans','Inter',sans-serif" }}>
                  Tap to open
                </span>
              </div>
            </div>
          </div>
          {/* thin light edge along the folder outline */}
          <svg viewBox="0 0 1000 600" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
            <path
              d="M70 80 H340 C395 80 400 150 455 150 H930 Q970 150 970 190 V520 Q970 580 910 580 H90 Q30 580 30 520 V120 Q30 80 70 80 Z"
              fill="none"
              stroke="rgba(255,255,255,0.75)"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </motion.div>
      </div>
    </motion.div>
  );
}
