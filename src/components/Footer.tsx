import { useRef } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { SiInstagram } from "react-icons/si";
import { Folder, Home, MapPin, Video } from "lucide-react";
import FooterConsent from "@/components/FooterConsent";
import { RiArrowUpLine, RiGithubFill, RiLinkedinFill, RiYoutubeFill } from "react-icons/ri";
import footerBg from "../assets/images/footer-bg.webp";
import heroMan from "../assets/images/footer-hero-man.webp";
import Magnetic from "@/components/ui/Magnetic";
import { getLenis } from "@/lib/smoothScroll";
import "./footer-fx.css";

const ease = [0.16, 1, 0.3, 1] as const;
// Same heading font as the Services section.
const FONT_HEADING = { fontFamily: 'Futura, "Futura PT", "Jost", "Century Gothic", sans-serif', fontWeight: 700, letterSpacing: "-0.02em" } as const;

// Round white social buttons. Entries left as "#" stay visible but inert — paste the real
// profile URL into `href` and they start opening in a new tab.
const socials = [
  { Icon: RiGithubFill,   href: "https://github.com/nikhilpaharia96-lang", label: "GitHub",    hoverBg: "hover:bg-slate-900" },
  { Icon: RiLinkedinFill, href: "#", label: "LinkedIn",  hoverBg: "hover:bg-[#0A66C2]" },
  { Icon: SiInstagram,    href: "#", label: "Instagram", hoverBg: "hover:bg-[#E1306C]" },
  { Icon: RiYoutubeFill,  href: "#", label: "YouTube",   hoverBg: "hover:bg-[#FF0000]" },
];

const navLinks = [
  { label: "Home",     href: "#home",     Icon: Home },
  { label: "Projects", href: "#projects", Icon: Folder },
  { label: "Videos",   href: "#videos",   Icon: Video },
];

/** Characters rise in one after another. */
function StaggerChars({ text, reduce, base = 0 }: { text: string; reduce: boolean; base?: number }) {
  return (
    <>
      {text.split("").map((ch, i) => (
        <motion.span
          key={i}
          aria-hidden="true"
          className="inline-block"
          variants={{
            hidden: { opacity: reduce ? 1 : 0, y: reduce ? 0 : 22 },
            show: { opacity: 1, y: 0, transition: { duration: 0.7, ease, delay: base + i * 0.05 } },
          }}
        >
          {ch}
        </motion.span>
      ))}
    </>
  );
}

export default function Footer() {
  const reduce = !!useReducedMotion();
  const footerRef = useRef<HTMLElement>(null);

  // Gentle parallax on the misty forest photo.
  const { scrollYProgress } = useScroll({ target: footerRef, offset: ["start end", "end start"] });
  const bgY = useTransform(scrollYProgress, [0, 1], [reduce ? 0 : -30, reduce ? 0 : 30]);

  const scrollToTop = () => {
    const lenis = getLenis();
    if (reduce) window.scrollTo({ top: 0, behavior: "auto" });
    else if (lenis) lenis.scrollTo(0, { duration: 1.6, easing: (t: number) => 1 - Math.pow(1 - t, 4) });
    else window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const dist = reduce ? 0 : 28;
  const rise = {
    hidden: { opacity: 0, y: dist },
    show: { opacity: 1, y: 0, transition: { duration: reduce ? 0.01 : 0.9, ease } },
  };
  const fade = { hidden: { opacity: 0 }, show: { opacity: 1, transition: { duration: reduce ? 0.01 : 1, ease } } };
  const stagger = { hidden: {}, show: { transition: { staggerChildren: 0.09, delayChildren: 0.1 } } };
  const child = {
    hidden: { opacity: 0, y: reduce ? 0 : 18 },
    show: { opacity: 1, y: 0, transition: { duration: 0.7, ease } },
  };
  const view = { once: false, amount: 0.25 } as const; // replays every time the footer is scrolled into view

  return (
    <footer ref={footerRef} className="relative overflow-hidden bg-transparent pt-2 md:pt-4 pb-10 md:pb-8">
      {/* Misty forest: washed out on the left behind the text, trees visible bottom-right */}
      {/* the whole backdrop fades in from transparent at the top, so it continues the Connect section above instead of starting with a hard edge */}
      <div
        className="absolute inset-0 pointer-events-none [mask-image:linear-gradient(to_bottom,transparent_0,rgba(0,0,0,0.5)_clamp(4rem,14vw,7rem),#000_clamp(10rem,32vw,16rem))] [-webkit-mask-image:linear-gradient(to_bottom,transparent_0,rgba(0,0,0,0.5)_clamp(4rem,14vw,7rem),#000_clamp(10rem,32vw,16rem))]"
        aria-hidden="true"
      >
        <motion.div className="absolute inset-0" style={{ y: bgY }}>
          <img
            src={footerBg}
            alt=""
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover object-[78%_88%] scale-[1.12]"
          />
        </motion.div>
        <div className="absolute inset-0 bg-gradient-to-r from-[#f7faff] via-[#f7faff]/80 to-[#f7faff]/10" />
        <div className="absolute inset-0 bg-gradient-to-b from-[#f7faff] via-[#f7faff]/70 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-white/70 to-transparent" />
      </div>

      <div className="container-tight relative z-10">

        {/* Intro: availability pill, headline, blurb — photo sits at the right */}
        <motion.div
          variants={stagger}
          initial="hidden"
          whileInView="show"
          viewport={view}
          className="relative mb-12 md:mb-16 min-h-[clamp(28rem,128vw,36rem)] md:min-h-[26rem]"
        >
          {/* decorative: pale circle + dot grid */}
          <div className="pointer-events-none absolute top-2 -right-24 md:-right-10 w-[clamp(14rem,62vw,26rem)] aspect-square rounded-full bg-gradient-to-br from-blue-200/45 to-blue-100/5" aria-hidden="true" />
          <div
            className="pointer-events-none absolute top-6 right-[22%] md:right-[34%] w-24 h-24 opacity-60"
            style={{ backgroundImage: "radial-gradient(circle, #9db8fb 2px, transparent 2.5px)", backgroundSize: "16px 16px" }}
            aria-hidden="true"
          />

          {/* photo */}
          <motion.img
            variants={fade}
            src={heroMan}
            alt="Nikhil sitting on a mountain ridge, looking over misty hills"
            width={580}
            height={398}
            loading="lazy"
            decoding="async"
            className="pointer-events-none select-none absolute bottom-0 right-[-10%] md:right-0 w-[min(80%,34rem)] md:w-[min(48%,36rem)] h-auto [mask-image:linear-gradient(to_right,transparent_0%,#000_38%,#000_90%,transparent_100%),linear-gradient(to_bottom,transparent_0%,#000_28%,#000_88%,transparent_100%)] [mask-composite:intersect] [-webkit-mask-composite:source-in]"
          />

          <div className="relative z-10 max-w-[34rem]">
            <motion.span variants={rise} className="inline-flex items-center gap-2.5 rounded-full bg-white/85 px-4 py-2 text-[clamp(0.72rem,3vw,0.95rem)] font-medium text-[#0b1530] shadow-[0_8px_24px_-10px_rgba(16,185,129,0.45)] ring-1 ring-emerald-100">
              <span className="relative flex h-3 w-3 items-center justify-center" aria-hidden="true">
                {!reduce && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />}
                <span className="relative inline-flex h-3 w-3 rounded-full bg-emerald-400 ring-2 ring-emerald-100" />
              </span>
              Available for freelance opportunities globally
            </motion.span>

            <h2 style={FONT_HEADING} className="mt-[clamp(1.5rem,7vw,2.75rem)] text-[clamp(2.6rem,12.5vw,5rem)] leading-[1.08] text-[#0b1530]" aria-label="Let's build the future together.">
              <motion.span variants={rise} className="block" aria-hidden="true">Let&rsquo;s build</motion.span>
              <motion.span variants={rise} className="block" aria-hidden="true">
                the <span className="bg-gradient-to-r from-[#0a8cff] to-[#6d5cf6] bg-clip-text text-transparent">future</span>
              </motion.span>
              <motion.span variants={rise} className="block font-calligraphy font-normal tracking-normal text-[#1e3a8a] text-[1.35em] leading-[0.9] -mt-[0.05em]" aria-hidden="true">
                together.
              </motion.span>
            </h2>

            <motion.div variants={rise} className="mt-[clamp(1.1rem,5vw,1.75rem)] flex items-center" aria-hidden="true">
              <span className="h-[3px] w-12 rounded-full bg-primary" />
              <span className="h-px w-14 bg-gradient-to-r from-blue-200 to-transparent" />
            </motion.div>

            <motion.p variants={rise} className="mt-[clamp(1.1rem,5vw,1.75rem)] max-w-[min(100%,16.5rem)] sm:max-w-[24rem] text-[clamp(0.95rem,4vw,1.2rem)] leading-[1.85] text-slate-500">
              From full-stack web apps to cinematic video and brand design &mdash; tell me about your project and let&rsquo;s turn it into something exceptional.
            </motion.p>
          </div>
        </motion.div>

        <motion.div
          variants={stagger}
          initial="hidden"
          whileInView="show"
          viewport={view}
          className="flex flex-col items-center text-center"
        >
          {/* Name */}
          <Magnetic range={50} strength={0.2}>
            <a
              href="#home"
              aria-label="Nikhil Paharia"
              style={FONT_HEADING}
              className="flex flex-wrap items-baseline justify-center gap-x-[0.28em] text-[clamp(2.4rem,10vw,4.5rem)] leading-[1.05] hover:opacity-90 transition-opacity"
            >
              <span className="text-[#0b1530]"><StaggerChars text="Nikhil" reduce={reduce} base={0.15} /></span>
              <span className="bg-gradient-to-r from-[#1d6feb] to-[#4f9bff] bg-clip-text text-transparent"><StaggerChars text="Paharia" reduce={reduce} base={0.45} /></span>
            </a>
          </Magnetic>

          {/* Script tagline + brush underline */}
          <motion.div variants={rise} className="mt-2 md:mt-3">
            <p className="font-calligraphy text-[clamp(1.7rem,6.6vw,2.7rem)] leading-tight text-[#1e2a4a]">
              Crafting cinematic digital experiences.
            </p>
            <svg viewBox="0 0 400 14" className="mx-auto -mt-1 w-[88%] h-3.5" preserveAspectRatio="none" aria-hidden="true">
              <defs>
                <linearGradient id="ft-swoosh" x1="0" x2="1">
                  <stop offset="0" stopColor="#1d6feb" stopOpacity="0" />
                  <stop offset="0.15" stopColor="#1d6feb" />
                  <stop offset="1" stopColor="#4f9bff" stopOpacity="0.15" />
                </linearGradient>
              </defs>
              <path d="M4 9 C 90 3, 210 11, 396 4" fill="none" stroke="url(#ft-swoosh)" strokeWidth="2.6" strokeLinecap="round" />
            </svg>
          </motion.div>

          {/* Nav: icon + label, a dot underneath, thin dividers between */}
          <nav aria-label="Footer" className="mt-8 md:mt-10 w-full max-w-2xl">
            <ul className="flex items-start justify-center">
              {navLinks.map(({ label, href, Icon }) => (
                <motion.li
                  key={label}
                  variants={child}
                  className="flex-1 min-w-0 border-l border-slate-300/50 first:border-l-0"
                >
                  <a href={href} className="interactive group flex flex-col items-center gap-2.5 py-1 min-h-[44px] text-[#0b1530] hover:text-primary transition-colors">
                    <span className="inline-flex items-center gap-1 text-[clamp(0.62rem,2.9vw,0.95rem)] font-semibold uppercase tracking-[0.06em]">
                      <Icon className="w-[1.15em] h-[1.15em] shrink-0 opacity-70" strokeWidth={1.8} aria-hidden="true" />
                      {label}
                    </span>
                    <span className="w-1.5 h-1.5 rounded-full bg-primary transition-transform duration-200 group-hover:scale-150" aria-hidden="true" />
                  </a>
                </motion.li>
              ))}
            </ul>
          </nav>

          {/* Socials */}
          <div className="mt-8 md:mt-10 flex items-center justify-center gap-[clamp(0.75rem,3.6vw,1.5rem)]">
            {socials.map(({ Icon, href, label, hoverBg }) => {
              const external = href.startsWith("http");
              return (
                <Magnetic key={label} range={45} strength={0.4} scaleHover={1.12}>
                  <motion.a
                    href={href}
                    aria-label={label}
                    variants={child}
                    {...(external ? { target: "_blank", rel: "noopener noreferrer" } : { onClick: (e: React.MouseEvent) => e.preventDefault() })}
                    className={`footer-social interactive w-[clamp(3rem,13vw,4rem)] h-[clamp(3rem,13vw,4rem)] rounded-full bg-white/90 text-[#0b1530] shadow-[0_10px_26px_-12px_rgba(37,99,235,0.45)] ring-1 ring-white flex items-center justify-center ${hoverBg} hover:text-white`}
                  >
                    <Icon className="text-[clamp(1.25rem,5.6vw,1.75rem)]" />
                  </motion.a>
                </Magnetic>
              );
            })}
          </div>
        </motion.div>

        {/* Divider with a small blue accent in the middle */}
        <div className="relative mt-10 md:mt-12 h-px bg-gradient-to-r from-transparent via-blue-200 to-transparent" aria-hidden="true">
          <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-9 h-[3px] rounded-full bg-primary" />
        </div>

        {/* Bottom */}
        <motion.div
          variants={rise}
          initial="hidden"
          whileInView="show"
          viewport={{ once: false, amount: 0.5 }}
          className="relative mt-6 md:mt-7 flex flex-col items-center gap-2 text-center"
        >
          <p className="text-[#0b1530] text-[clamp(0.85rem,3.6vw,1.05rem)] font-semibold">
            © {new Date().getFullYear()} Nikhil Paharia.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event("np:privacy-choices"))}
              className="text-[0.75rem] text-slate-500 underline underline-offset-2 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40"
            >
              Privacy choices
            </button>
            <a href="/privacy" className="text-[0.75rem] text-slate-500 underline underline-offset-2 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40">Privacy policy</a>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event("np:profile"))}
              className="text-[0.75rem] text-slate-500 underline underline-offset-2 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40"
            >
              Tell me what you need (optional)
            </button>
          </div>
          <FooterConsent />
          <p className="inline-flex items-center gap-2 text-slate-600 text-[clamp(0.72rem,3.1vw,0.95rem)]">
            <MapPin className="w-[1.2em] h-[1.2em] shrink-0 text-slate-500" strokeWidth={1.6} aria-hidden="true" />
            Crafted in North East India, Assam, for the world.
          </p>

          {/* Back-to-top */}
          <div className="max-md:mt-3 md:absolute md:right-0 md:bottom-0">
            <Magnetic range={60} strength={0.45} scaleHover={1.1}>
              <motion.button
                onClick={scrollToTop}
                whileHover={reduce ? undefined : { y: -3, scale: 1.08 }}
                whileTap={reduce ? undefined : { scale: 0.9 }}
                transition={{ type: "spring", stiffness: 380, damping: 22 }}
                className="footer-top-btn interactive w-11 h-11 md:w-10 md:h-10 shrink-0 rounded-full bg-white/90 border border-blue-200 flex items-center justify-center hover:bg-primary hover:text-white hover:border-primary text-slate-600 overflow-hidden"
                aria-label="Scroll to top"
              >
                <span className="footer-arrow">
                  <RiArrowUpLine className="text-2xl" />
                </span>
              </motion.button>
            </Magnetic>
          </div>
        </motion.div>
      </div>
    </footer>
  );
}
