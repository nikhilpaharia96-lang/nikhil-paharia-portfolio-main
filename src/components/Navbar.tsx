import { useState, useEffect, useRef, useCallback } from "react";
import { useLocation } from "wouter";
import { motion, AnimatePresence, useReducedMotion, useDragControls } from "framer-motion";
import { X, ArrowUpRight, ChevronDown, ChevronRight, Mail, MessageCircle } from "lucide-react";
import brandMark from "../assets/logos/np-mark.webp";
import { lockBodyScroll } from "@/lib/scrollLock";

type Item = { name: string; desc: string; href?: string; to?: string };
type Group = { id: string; label: string; wide?: boolean; sections: string[]; items: Item[]; footer?: Item };

// Kept local (not imported from Services.tsx) so the navbar never pulls the Services chunk in.
const groups: Group[] = [
  {
    id: "work",
    label: "Work",
    sections: ["projects", "videos"],
    items: [
      { name: "Projects", desc: "Websites and apps I've built", href: "#projects" },
      { name: "Videos", desc: "Edits, reels and showreels", href: "#videos" },
    ],
  },
  {
    id: "services",
    label: "Services",
    wide: true,
    sections: ["services"],
    items: [
      { name: "Website Development", desc: "Fast, responsive sites for brands", to: "/services/website-development" },
      { name: "Video Editing", desc: "Reels, YouTube and commercials", to: "/services/video-editing" },
      { name: "Digital Marketing", desc: "Social, ads, SEO and leads", to: "/services/digital-marketing" },
      { name: "Automation & AI Solutions", desc: "Automate repetitive work", to: "/services/automation-ai-solutions" },
      { name: "E-Commerce Solutions", desc: "Online stores that sell", to: "/services/e-commerce-solutions" },
      { name: "Cinematography & Production", desc: "Shoots for brands and films", to: "/services/cinematography-video-production" },
    ],
    footer: { name: "Compare all services", desc: "", href: "#services" },
  },
  {
    id: "about",
    label: "About",
    sections: ["about", "skills", "testimonials"],
    items: [
      { name: "About me", desc: "Who I am and how I work", href: "#about" },
      { name: "Skills", desc: "The tools I work with", href: "#skills" },
      { name: "Testimonials", desc: "What clients say", href: "#testimonials" },
    ],
  },
];

const trackedIds = ["home", "about", "skills", "projects", "videos", "services", "testimonials", "contact"];
const WHATSAPP = "https://wa.me/919395722454?text=Hi%20Nikhil%2C%20I%27d%20like%20to%20talk%20about%20a%20project.";
const EASE = [0.22, 1, 0.36, 1] as const;

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1266F1]/60 focus-visible:ring-offset-2 focus-visible:ring-offset-white";

export default function Navbar() {
  const reduce = useReducedMotion();
  const dragControls = useDragControls();
  const [, navigate] = useLocation();
  const [isScrolled, setIsScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState("home");
  const [hidden, setHidden] = useState(false);
  const lastY = useRef(0);
  const menuOpenRef = useRef(false);
  const progressRef = useRef<HTMLSpanElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<number>();
  const pointerType = useRef<string>("mouse");

  useEffect(() => {
    menuOpenRef.current = menuOpen;
    if (menuOpen) setHidden(false);
  }, [menuOpen]);

  useEffect(() => {
    const onScroll = () => {
      const y = Math.max(window.scrollY, 0);
      setIsScrolled(y > 8);
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (progressRef.current) progressRef.current.style.transform = `scaleX(${max > 0 ? Math.min(y / max, 1) : 0})`;
      const dy = y - lastY.current;
      if (Math.abs(dy) < 8) return;
      lastY.current = y;
      if (y < 80 || menuOpenRef.current) setHidden(false);
      else {
        setHidden(dy > 0);
        if (dy > 0) setOpenGroup(null);
      }
    };
    lastY.current = Math.max(window.scrollY, 0);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const crossing = new Set<string>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) crossing.add(entry.target.id);
          else crossing.delete(entry.target.id);
        }
        let current = "";
        for (const id of trackedIds) if (crossing.has(id)) current = id;
        if (current) setActiveSection(current);
      },
      { rootMargin: "-30% 0px -69% 0px", threshold: 0 },
    );
    for (const id of trackedIds) {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, []);

  const scrollTo = useCallback((href: string) => {
    setMenuOpen(false);
    setOpenGroup(null);
    // There is no standalone Skills section — the "Tech I work with" spread lives in About.
    const element =
      document.querySelector<HTMLElement>(href) ??
      (href === "#skills" ? document.querySelector<HTMLElement>("#about") : null);
    if (!element) return;
    window.scrollTo({ top: element.getBoundingClientRect().top + window.scrollY - 24, behavior: "auto" });
  }, []);

  const go = useCallback(
    (e: React.MouseEvent, item: Item) => {
      e.preventDefault();
      if (item.to) {
        setMenuOpen(false);
        setOpenGroup(null);
        navigate(item.to);
      } else if (item.href) scrollTo(item.href);
    },
    [navigate, scrollTo],
  );

  // Desktop dropdowns: Escape and outside click close; focus leaving the group closes it.
  useEffect(() => {
    if (!openGroup) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenGroup(null);
        headerRef.current?.querySelector<HTMLElement>(`[data-trigger="${openGroup}"]`)?.focus();
      }
    };
    const onPointer = (e: PointerEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) setOpenGroup(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [openGroup]);

  // Mobile menu: lock scroll, Escape / outside tap closes, closes on desktop resize.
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
    const mq = window.matchMedia("(min-width: 1024px)");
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

  const hoverOpen = (id: string) => {
    window.clearTimeout(closeTimer.current);
    setOpenGroup(id);
  };
  const hoverClose = () => {
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setOpenGroup(null), 140);
  };

  const connect = (e: React.MouseEvent) => {
    e.preventDefault();
    scrollTo("#contact");
  };

  return (
    <motion.header
      ref={headerRef}
      onFocusCapture={() => setHidden(false)}
      initial={reduce ? false : { y: -24, opacity: 0 }}
      animate={{ y: hidden ? "-110%" : 0, opacity: 1 }}
      transition={{ duration: reduce ? 0 : 0.4, ease: EASE }}
      className="fixed inset-x-0 top-0 z-[200] [-webkit-tap-highlight-color:transparent]"
    >
      <AnimatePresence>
        {menuOpen && (
          <motion.div
            aria-hidden="true"
            onClick={() => setMenuOpen(false)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduce ? 0 : 0.2 }}
            className="lg:hidden fixed inset-0 -z-10 bg-slate-900/30 backdrop-blur-[4px]"
          />
        )}
      </AnimatePresence>

      {/* Flat bar */}
      <div
        className={`relative backdrop-blur-xl backdrop-saturate-[1.8] transition-[background-color,box-shadow] duration-300 motion-reduce:transition-none ${
          isScrolled || menuOpen
            ? "bg-white/[0.88] shadow-[0_1px_0_rgba(15,23,42,0.07)]"
            : "bg-white/[0.6] shadow-[0_1px_0_rgba(15,23,42,0.04)]"
        }`}
        style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
      >
        <nav
          aria-label="Primary"
          className={`mx-auto flex w-full max-w-[1240px] items-center justify-between gap-4 px-4 sm:px-6 transition-[height] duration-300 motion-reduce:transition-none ${
            isScrolled ? "h-[58px]" : "h-[68px]"
          }`}
        >
          <a
            href="#home"
            onClick={(e) => {
              e.preventDefault();
              scrollTo("#home");
            }}
            aria-label="Nikhil Paharia — back to top"
            className={`group flex items-center gap-2 min-w-0 rounded-lg py-1 pr-2 ${focusRing}`}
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

          {/* Desktop: dropdown groups, centred */}
          <ul className="hidden lg:flex flex-1 items-center justify-center gap-1">
            {groups.map((g) => {
              const isOpen = openGroup === g.id;
              const isActive = g.sections.includes(activeSection);
              return (
                <li
                  key={g.id}
                  className="relative"
                  onPointerEnter={(e) => {
                    pointerType.current = e.pointerType;
                    if (e.pointerType === "mouse") hoverOpen(g.id);
                  }}
                  onPointerLeave={(e) => e.pointerType === "mouse" && hoverClose()}
                  onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpenGroup((o) => (o === g.id ? null : o));
                  }}
                >
                  <button
                    type="button"
                    data-trigger={g.id}
                    aria-expanded={isOpen}
                    aria-controls={`menu-${g.id}`}
                    onKeyDown={() => {
                      pointerType.current = "keyboard";
                    }}
                    onClick={() =>
                      setOpenGroup((o) => (pointerType.current === "mouse" ? g.id : o === g.id ? null : g.id))
                    }
                    className={`group/t relative flex h-10 items-center gap-1 rounded-lg px-3.5 text-[14px] font-medium tracking-[-0.01em] transition-colors duration-200 motion-reduce:transition-none ${focusRing} ${
                      isOpen ? "bg-slate-900/[0.05] text-[#0b1530]" : isActive ? "text-[#0b1530]" : "text-slate-500 hover:text-[#0b1530]"
                    }`}
                  >
                    {g.label}
                    <ChevronDown
                      aria-hidden="true"
                      className={`h-3.5 w-3.5 transition-transform duration-200 motion-reduce:transition-none ${isOpen ? "rotate-180" : ""}`}
                    />
                    {isActive && !isOpen && (
                      <span aria-hidden="true" className="absolute left-1/2 -bottom-0.5 h-1 w-1 -translate-x-1/2 rounded-full bg-[#1266F1]" />
                    )}
                  </button>

                  <AnimatePresence>
                    {isOpen && (
                      <div
                        className={`absolute left-1/2 top-full pt-2.5 ${g.wide ? "-ml-[280px] w-[560px]" : "-ml-[160px] w-[320px]"}`}
                      >
                      <motion.div
                        id={`menu-${g.id}`}
                        initial={reduce ? false : { opacity: 0, y: -6, scale: 0.985 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={reduce ? undefined : { opacity: 0, y: -4, transition: { duration: 0.1 } }}
                        transition={{ duration: reduce ? 0 : 0.2, ease: EASE }}
                        style={{ transformOrigin: "top center" }}
                      >
                        <div className="overflow-hidden rounded-2xl bg-white p-2 shadow-[0_0_0_1px_rgba(15,23,42,0.07),0_2px_6px_rgba(15,23,42,0.05),0_24px_48px_-16px_rgba(18,60,160,0.3)]">
                          <ul className={g.wide ? "grid grid-cols-2 gap-0.5" : "flex flex-col gap-0.5"}>
                            {g.items.map((item) => (
                              <li key={item.name}>
                                <a
                                  href={item.to ?? item.href}
                                  onClick={(e) => go(e, item)}
                                  className={`block rounded-xl px-3.5 py-2.5 transition-colors hover:bg-slate-900/[0.04] focus-visible:bg-slate-900/[0.04] focus-visible:outline-none motion-reduce:transition-none`}
                                >
                                  <span className="block text-[14px] font-medium tracking-[-0.01em] text-[#0b1530]">{item.name}</span>
                                  <span className="mt-0.5 block text-[13px] leading-snug text-slate-500">{item.desc}</span>
                                </a>
                              </li>
                            ))}
                          </ul>
                          {g.footer && (
                            <a
                              href={g.footer.href}
                              onClick={(e) => go(e, g.footer!)}
                              className="mt-1.5 flex items-center justify-between rounded-xl bg-slate-900/[0.03] px-3.5 py-2.5 text-[13.5px] font-medium text-[#1266F1] transition-colors hover:bg-[#1266F1]/[0.08] focus-visible:outline-none focus-visible:bg-[#1266F1]/[0.08]"
                            >
                              {g.footer.name}
                              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                            </a>
                          )}
                        </div>
                      </motion.div>
                      </div>
                    )}
                  </AnimatePresence>
                </li>
              );
            })}
          </ul>

          {/* Right: quiet text link + one primary button, like "Sign in" + "Get started" */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <a
              href={WHATSAPP}
              target="_blank"
              rel="noopener noreferrer"
              className={`hidden lg:inline-flex h-10 items-center rounded-lg px-3.5 text-[14px] font-medium tracking-[-0.01em] text-slate-500 transition-colors hover:text-[#0b1530] motion-reduce:transition-none ${focusRing}`}
            >
              WhatsApp
            </a>
            <a
              href="#contact"
              onClick={connect}
              className={`hidden min-[380px]:inline-flex group items-center gap-1 sm:gap-1.5 rounded-[12px] bg-gradient-to-b from-[#2A7BFF] to-[#1266F1] pl-3.5 pr-3 sm:pl-4 sm:pr-3.5 h-10 text-[13.5px] font-semibold tracking-[-0.01em] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_0_0_1px_rgba(10,70,190,0.9),0_8px_18px_-8px_rgba(18,102,241,0.75)] transition-[transform,filter] duration-200 hover:brightness-110 active:scale-[0.97] motion-reduce:transition-none ${focusRing}`}
            >
              Hire me
              <ArrowUpRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 motion-reduce:transition-none" aria-hidden="true" />
            </a>
            <button
              ref={toggleRef}
              type="button"
              className={`lg:hidden relative h-11 w-11 rounded-[13px] bg-slate-900/[0.05] text-[#0b1530] flex items-center justify-center transition-[background-color,transform] hover:bg-slate-900/[0.08] active:scale-95 motion-reduce:transition-none ${focusRing}`}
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
                    <X className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    <svg viewBox="0 0 24 24" className="h-[22px] w-[22px]" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
                      <path d="M5 8.5h14" />
                      <path d="M5 15.5h14" />
                    </svg>
                  )}
                </motion.span>
              </AnimatePresence>
            </button>
          </div>
        </nav>

        {/* Reading progress along the bar's bottom edge */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden transition-opacity duration-300 ${isScrolled ? "opacity-100" : "opacity-0"}`}
        >
          <span
            ref={progressRef}
            className="block h-full w-full origin-left"
            style={{ transform: "scaleX(0)", background: "linear-gradient(90deg, rgba(18,102,241,0), #1266F1 35%, #ff6a1a)" }}
          />
        </span>
      </div>

      {/* Mobile / tablet sheet */}
      <AnimatePresence>
        {menuOpen && (
          <motion.div
            id="mobile-menu"
            initial={reduce ? false : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? undefined : { opacity: 0, y: -6, transition: { duration: 0.14 } }}
            transition={{ duration: reduce ? 0 : 0.28, ease: EASE }}
            drag="y"
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.5, bottom: 0 }}
            onDragEnd={(_, info) => {
              if (info.offset.y < -50 || info.velocity.y < -450) setMenuOpen(false);
            }}
            style={{ maxHeight: "calc(100dvh - env(safe-area-inset-top, 0px) - 70px)" }}
            className="lg:hidden flex flex-col overflow-hidden bg-white/[0.97] backdrop-blur-2xl shadow-[0_28px_64px_-20px_rgba(18,60,160,0.45)]"
          >
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 pb-1.5">
              {groups.map((g) => (
                <section key={g.id} aria-label={g.label} className="pt-2">
                  <h2 className="px-4 pb-1 pt-2 text-[13px] font-medium text-slate-400">{g.label}</h2>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-0.5">
                    {g.items.map((item, i) => {
                      const id = (item.href ?? "").substring(1);
                      const isActive = id !== "" && activeSection === id;
                      return (
                        <motion.li
                          key={item.name}
                          initial={reduce ? false : { opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: reduce ? 0 : 0.3, delay: reduce ? 0 : 0.03 + i * 0.025, ease: EASE }}
                        >
                          <a
                            href={item.to ?? item.href}
                            onClick={(e) => go(e, item)}
                            aria-current={isActive ? "page" : undefined}
                            className={`flex min-h-[50px] items-center justify-between rounded-[14px] px-4 text-[18px] font-medium tracking-[-0.025em] transition-[background-color,color,transform] active:scale-[0.985] active:bg-slate-900/[0.06] motion-reduce:transition-none ${focusRing} ${
                              isActive ? "bg-[#1266F1]/[0.08] text-[#1266F1]" : "text-[#0b1530] hover:bg-slate-900/[0.04]"
                            }`}
                          >
                            {item.name}
                            <ChevronRight aria-hidden="true" className={`h-[18px] w-[18px] ${isActive ? "text-[#1266F1]" : "text-slate-300"}`} />
                          </a>
                        </motion.li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
            <div className="shrink-0 flex flex-col gap-2 border-t border-slate-900/[0.06] px-2.5 pt-2.5">
              <div className="grid grid-cols-2 gap-2">
                <a
                  href={WHATSAPP}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[14px] bg-emerald-500/[0.1] text-[14px] font-semibold text-emerald-800 transition-[background-color,transform] hover:bg-emerald-500/[0.16] active:scale-[0.97] ${focusRing}`}
                >
                  <MessageCircle className="h-4 w-4" aria-hidden="true" /> WhatsApp
                </a>
                <a
                  href="mailto:nikhilpaharia96@gmail.com"
                  className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[14px] bg-[#1266F1]/[0.08] text-[14px] font-semibold text-[#1266F1] transition-[background-color,transform] hover:bg-[#1266F1]/[0.14] active:scale-[0.97] ${focusRing}`}
                >
                  <Mail className="h-4 w-4" aria-hidden="true" /> Email
                </a>
              </div>
              <a
                href="#contact"
                onClick={connect}
                className={`min-[380px]:hidden inline-flex w-full min-h-[50px] items-center justify-center gap-1.5 rounded-[14px] bg-gradient-to-b from-[#2A7BFF] to-[#1266F1] text-[15px] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3)] active:scale-[0.98] ${focusRing}`}
              >
                Hire me
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </a>
              <div
                aria-hidden="true"
                onPointerDown={(e) => dragControls.start(e)}
                className="flex cursor-grab touch-none justify-center pb-2 pt-1.5"
              >
                <span className="h-1 w-9 rounded-full bg-slate-300" />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.header>
  );
}
