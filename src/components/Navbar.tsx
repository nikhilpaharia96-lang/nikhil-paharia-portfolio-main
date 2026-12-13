import { useState, useEffect, useRef, useCallback } from "react";
import { motion, AnimatePresence, useReducedMotion, useDragControls } from "framer-motion";
import { X, ArrowUpRight, ChevronRight, Mail, MessageCircle } from "lucide-react";
import brandMark from "../assets/logos/np-mark.webp";
import { lockBodyScroll } from "@/lib/scrollLock";

const navLinks = [
  { name: "Home", href: "#home" },
  { name: "About", href: "#about" },
  { name: "Skills", href: "#skills" },
  { name: "Projects", href: "#projects" },
  { name: "Videos", href: "#videos" },
  { name: "Services", href: "#services" },
  { name: "Testimonials", href: "#testimonials" },
  { name: "Contact", href: "#contact" },
];

// "Contact" lives in the CTA button, but stays in `navLinks` so active-section tracking
// still works while the contact section is in view.
const menuLinks = navLinks.filter((l) => l.href !== "#contact");

// Flip to false to swap the availability chip for nothing (it's hidden entirely when false).
const AVAILABLE = true;
const AVAILABLE_LABEL = "Taking new projects";

const EASE = [0.22, 1, 0.36, 1] as const;

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1266F1]/60 focus-visible:ring-offset-2 focus-visible:ring-offset-white/80";

export default function Navbar() {
  const reduce = useReducedMotion();
  const dragControls = useDragControls();
  const [isScrolled, setIsScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeSection, setActiveSection] = useState("home");
  const [hovered, setHovered] = useState<string | null>(null);
  // Slides away while reading down, returns the moment the visitor scrolls up.
  const [hidden, setHidden] = useState(false);
  const lastY = useRef(0);
  const menuOpenRef = useRef(false);
  const progressRef = useRef<HTMLSpanElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    menuOpenRef.current = menuOpen;
    if (menuOpen) setHidden(false);
  }, [menuOpen]);

  // Passive scroll listener: compacts the bar after 40px, hides on scroll-down / shows on
  // scroll-up (ignores jitter and iOS rubber-banding), and drives the progress hairline.
  useEffect(() => {
    const onScroll = () => {
      const y = Math.max(window.scrollY, 0);
      setIsScrolled(y > 40);
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (progressRef.current) {
        progressRef.current.style.transform = `scaleX(${max > 0 ? Math.min(y / max, 1) : 0})`;
      }
      const dy = y - lastY.current;
      if (Math.abs(dy) < 8) return;
      lastY.current = y;
      if (y < 80 || menuOpenRef.current) setHidden(false);
      else setHidden(dy > 0);
    };
    lastY.current = Math.max(window.scrollY, 0);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Active section = the one crossing a thin band ~30% down the viewport.
  useEffect(() => {
    const ids = navLinks.map((link) => link.href.substring(1));
    const crossing = new Set<string>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) crossing.add(entry.target.id);
          else crossing.delete(entry.target.id);
        }
        let current = "";
        for (const id of ids) if (crossing.has(id)) current = id; // last in page order wins
        if (current) setActiveSection(current);
      },
      { rootMargin: "-30% 0px -69% 0px", threshold: 0 },
    );
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, []);

  const scrollTo = useCallback((href: string) => {
    setMenuOpen(false);
    // There is no standalone Skills section — the "Tech I work with" spread lives in About.
    const element =
      document.querySelector<HTMLElement>(href) ??
      (href === "#skills" ? document.querySelector<HTMLElement>("#about") : null);
    if (!element) return;
    const top = element.getBoundingClientRect().top + window.scrollY - 24;
    window.scrollTo({ top, behavior: "auto" });
  }, []);

  // Mobile menu: lock scroll, Escape closes, outside click closes, closes on desktop resize.
  useEffect(() => {
    if (!menuOpen) return;
    const unlock = lockBodyScroll();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        toggleRef.current?.focus();
      }
    };
    const onPointer = (e: PointerEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const mq = window.matchMedia("(min-width: 1280px)");
    const onMq = () => mq.matches && setMenuOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    mq.addEventListener("change", onMq);
    return () => {
      unlock();
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      mq.removeEventListener("change", onMq);
    };
  }, [menuOpen]);

  const connect = (e: React.MouseEvent) => {
    e.preventDefault();
    scrollTo("#contact");
  };

  const spring = reduce ? { duration: 0 } : { type: "spring" as const, stiffness: 520, damping: 40, mass: 0.7 };

  return (
    <motion.header
      ref={headerRef}
      onFocusCapture={() => setHidden(false)}
      initial={reduce ? false : { y: -24, opacity: 0 }}
      animate={{ y: hidden ? "-130%" : 0, opacity: 1 }}
      transition={{ duration: reduce ? 0 : 0.45, ease: EASE }}
      className="fixed inset-x-0 top-0 z-[200] pointer-events-none px-2 sm:px-4 [-webkit-tap-highlight-color:transparent]"
      style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 10px)" }}
    >
      {/* Dims the page behind the open mobile menu; tap to close */}
      <AnimatePresence>
        {menuOpen && (
          <motion.div
            aria-hidden="true"
            onClick={() => setMenuOpen(false)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduce ? 0 : 0.2 }}
            className="xl:hidden pointer-events-auto fixed inset-0 -z-10 bg-slate-900/30 backdrop-blur-[4px]"
          />
        )}
      </AnimatePresence>

      <motion.nav
        aria-label="Primary"
        animate={{ maxWidth: isScrolled ? 1080 : 1240, height: isScrolled ? 58 : 66 }}
        transition={{ duration: reduce ? 0 : 0.5, ease: EASE }}
        className={`relative pointer-events-auto mx-auto w-full flex items-center justify-between gap-3 rounded-[20px] px-2.5 sm:px-3 xl:pl-4 xl:pr-2.5 backdrop-blur-2xl backdrop-saturate-[1.8] transition-[background-color,box-shadow] duration-300 motion-reduce:transition-none ${
          isScrolled
            ? "bg-white/[0.82] shadow-[0_0_0_1px_rgba(15,23,42,0.07),inset_0_1px_0_rgba(255,255,255,0.95),0_1px_2px_rgba(15,23,42,0.05),0_18px_44px_-16px_rgba(18,60,160,0.35)]"
            : "bg-white/[0.58] shadow-[0_0_0_1px_rgba(15,23,42,0.05),inset_0_1px_0_rgba(255,255,255,0.9),0_12px_36px_-18px_rgba(18,60,160,0.25)]"
        }`}
      >
        {/* Brand */}
        <a
          href="#home"
          onClick={(e) => {
            e.preventDefault();
            scrollTo("#home");
          }}
          aria-label="Nikhil Paharia — back to top"
          className={`group flex items-center gap-2 min-w-0 rounded-xl py-1 pr-2 ${focusRing}`}
        >
          <img
            src={brandMark}
            alt=""
            width={345}
            height={261}
            decoding="async"
            className="h-[30px] sm:h-[36px] w-auto shrink-0 transition-transform duration-500 ease-out group-hover:scale-[1.04] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
          />
          <span className="truncate text-[15px] min-[380px]:text-[16px] sm:text-[17px] font-semibold leading-none tracking-[-0.02em] text-[#0b1530]">
            Nikhil Paharia
          </span>
        </a>

        {/* Desktop links — one sliding lens follows the pointer, one marks where you are */}
        <ul
          onMouseLeave={() => setHovered(null)}
          className="relative hidden xl:flex items-center gap-0.5"
        >
          {menuLinks.map((link) => {
            const id = link.href.substring(1);
            const isActive = activeSection === id;
            return (
              <li key={link.name} className="relative" onMouseEnter={() => setHovered(id)}>
                {hovered === id && !isActive && (
                  <motion.span
                    layoutId="nav-lens"
                    aria-hidden="true"
                    transition={spring}
                    className="absolute inset-0 rounded-[10px] bg-slate-900/[0.05]"
                  />
                )}
                {isActive && (
                  <motion.span
                    layoutId="nav-active"
                    aria-hidden="true"
                    transition={spring}
                    className="absolute inset-0 rounded-[10px] bg-white shadow-[0_0_0_1px_rgba(15,23,42,0.06),0_1px_2px_rgba(15,23,42,0.08),0_4px_10px_-4px_rgba(18,102,241,0.25)]"
                  />
                )}
                <a
                  href={link.href}
                  onClick={(e) => {
                    e.preventDefault();
                    scrollTo(link.href);
                  }}
                  onFocus={() => setHovered(id)}
                  onBlur={() => setHovered(null)}
                  aria-current={isActive ? "page" : undefined}
                  className={`relative flex h-9 items-center rounded-[10px] px-3.5 text-[13.5px] font-medium tracking-[-0.01em] transition-colors duration-200 motion-reduce:transition-none ${focusRing} ${
                    isActive ? "text-[#0b1530]" : "text-slate-500 hover:text-[#0b1530]"
                  }`}
                >
                  {link.name}
                </a>
              </li>
            );
          })}
        </ul>

        {/* Actions */}
        <div className="flex items-center gap-2 shrink-0">
          {AVAILABLE && (
            <span className="hidden 2xl:inline-flex items-center gap-2 rounded-full bg-emerald-500/[0.08] px-3 h-8 text-[12.5px] font-medium tracking-[-0.01em] text-emerald-800">
              <span className="relative flex h-2 w-2" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-500/60 animate-ping motion-reduce:hidden" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
              {AVAILABLE_LABEL}
            </span>
          )}
          <a
            href="#contact"
            onClick={connect}
            className={`hidden min-[380px]:inline-flex group items-center gap-1 sm:gap-1.5 rounded-[12px] sm:rounded-[13px] bg-gradient-to-b from-[#2A7BFF] to-[#1266F1] pl-3.5 pr-3 sm:pl-4 sm:pr-3.5 h-10 text-[13.5px] font-semibold tracking-[-0.01em] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_0_0_1px_rgba(10,70,190,0.9),0_8px_18px_-8px_rgba(18,102,241,0.75)] transition-[transform,filter] duration-200 hover:brightness-110 active:scale-[0.97] motion-reduce:transition-none ${focusRing}`}
          >
            Hire me
            <ArrowUpRight
              className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </a>
          <button
            ref={toggleRef}
            type="button"
            className={`xl:hidden relative w-11 h-11 rounded-[13px] bg-slate-900/[0.05] text-[#0b1530] flex items-center justify-center transition-colors hover:bg-slate-900/[0.08] active:scale-95 motion-reduce:transition-none ${focusRing}`}
            onClick={() => setMenuOpen((o) => !o)}
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={menuOpen ? "x" : "bars"}
                initial={reduce ? false : { opacity: 0, rotate: -45, scale: 0.8 }}
                animate={{ opacity: 1, rotate: 0, scale: 1 }}
                exit={reduce ? undefined : { opacity: 0, rotate: 45, scale: 0.8 }}
                transition={{ duration: reduce ? 0 : 0.16 }}
                className="flex"
              >
                {menuOpen ? (
                  <X className="w-5 h-5" aria-hidden="true" />
                ) : (
                  <svg viewBox="0 0 24 24" className="w-[22px] h-[22px]" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
                    <path d="M5 8.5h14" />
                    <path d="M5 15.5h14" />
                  </svg>
                )}
              </motion.span>
            </AnimatePresence>
          </button>
        </div>

        {/* Reading progress — a hairline along the bottom edge, fades in once you scroll */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-5 -bottom-px h-[2px] overflow-hidden rounded-full transition-opacity duration-300 ${
            isScrolled ? "opacity-100" : "opacity-0"
          }`}
        >
          <span
            ref={progressRef}
            className="block h-full w-full origin-left"
            style={{ transform: "scaleX(0)", background: "linear-gradient(90deg, rgba(18,102,241,0), #1266F1 35%, #ff6a1a)" }}
          />
        </span>
      </motion.nav>

      {/* Mobile / tablet menu */}
      <AnimatePresence>
        {menuOpen && (
          <motion.div
            id="mobile-menu"
            initial={reduce ? false : { opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? undefined : { opacity: 0, y: -6, scale: 0.98, transition: { duration: 0.14 } }}
            transition={{ duration: reduce ? 0 : 0.28, ease: EASE }}
            drag="y"
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.5, bottom: 0 }}
            onDragEnd={(_, info) => {
              if (info.offset.y < -50 || info.velocity.y < -450) setMenuOpen(false);
            }}
            style={{
              transformOrigin: "top center",
              maxHeight: "calc(100dvh - env(safe-area-inset-top, 0px) - 84px)",
            }}
            className="xl:hidden pointer-events-auto mx-auto mt-2 w-full max-w-[1240px] flex flex-col overflow-hidden rounded-[22px] bg-white/[0.94] backdrop-blur-2xl backdrop-saturate-[1.8] shadow-[0_0_0_1px_rgba(15,23,42,0.07),inset_0_1px_0_rgba(255,255,255,0.95),0_28px_64px_-20px_rgba(18,60,160,0.45)]"
          >
            <ul className="p-2.5 pb-1.5 grid grid-cols-1 sm:grid-cols-2 gap-0.5 min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {menuLinks.map((link, i) => {
                const isActive = activeSection === link.href.substring(1);
                return (
                  <motion.li
                    key={link.name}
                    initial={reduce ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: reduce ? 0 : 0.3, delay: reduce ? 0 : 0.04 + i * 0.03, ease: EASE }}
                  >
                    <a
                      href={link.href}
                      onClick={(e) => {
                        e.preventDefault();
                        scrollTo(link.href);
                      }}
                      aria-current={isActive ? "page" : undefined}
                      className={`flex min-h-[54px] items-center justify-between rounded-[14px] px-4 text-[19px] font-medium tracking-[-0.025em] transition-[background-color,color,transform] active:scale-[0.985] active:bg-slate-900/[0.06] motion-reduce:transition-none ${focusRing} ${
                        isActive ? "bg-[#1266F1]/[0.08] text-[#1266F1]" : "text-[#0b1530] hover:bg-slate-900/[0.04]"
                      }`}
                    >
                      {link.name}
                      <ChevronRight aria-hidden="true" className={`w-[18px] h-[18px] ${isActive ? "text-[#1266F1]" : "text-slate-300"}`} />
                    </a>
                  </motion.li>
                );
              })}
            </ul>
            <div className="px-2.5 pt-1 shrink-0 flex flex-col gap-2">
              <div className="grid grid-cols-2 gap-2">
                <a
                  href="https://wa.me/919395722454?text=Hi%20Nikhil%2C%20I%27d%20like%20to%20talk%20about%20a%20project."
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[14px] bg-emerald-500/[0.1] text-[14px] font-semibold text-emerald-800 transition-[background-color,transform] active:scale-[0.97] hover:bg-emerald-500/[0.16] ${focusRing}`}
                >
                  <MessageCircle className="w-4 h-4" aria-hidden="true" /> WhatsApp
                </a>
                <a
                  href="mailto:nikhilpaharia96@gmail.com"
                  className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[14px] bg-[#1266F1]/[0.08] text-[14px] font-semibold text-[#1266F1] transition-[background-color,transform] active:scale-[0.97] hover:bg-[#1266F1]/[0.14] ${focusRing}`}
                >
                  <Mail className="w-4 h-4" aria-hidden="true" /> Email
                </a>
              </div>
              <a
                href="#contact"
                onClick={connect}
                className={`group min-[380px]:hidden inline-flex w-full min-h-[50px] items-center justify-center gap-1.5 rounded-[14px] bg-gradient-to-b from-[#2A7BFF] to-[#1266F1] text-[15px] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3)] active:scale-[0.98] ${focusRing}`}
              >
                Hire me
                <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
              </a>
            </div>
            {/* Grab handle: drag up (or flick) to dismiss; touch-none keeps the list scroll untouched */}
            <div
              aria-hidden="true"
              onPointerDown={(e) => dragControls.start(e)}
              className="shrink-0 flex justify-center pt-2.5 pb-2 cursor-grab touch-none"
            >
              <span className="h-1 w-9 rounded-full bg-slate-300" />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.header>
  );
}
