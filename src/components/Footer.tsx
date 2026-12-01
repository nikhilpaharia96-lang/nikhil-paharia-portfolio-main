import { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import footerBg from "../assets/images/footer-bg.webp";
import { getLenis } from "@/lib/smoothScroll";
import { PHONE_DISPLAY, PHONE_TEL, waLink } from "@/lib/contact";
import "./footer-apple.css";

const ease = [0.16, 1, 0.3, 1] as const;

const navLinks = [
  { label: "Home",     href: "#home"     },
  { label: "About",    href: "#about"    },
  { label: "Skills",   href: "#skills"   },
  { label: "Projects", href: "#projects" },
  { label: "Videos",   href: "#videos"   },
  { label: "Services", href: "#services" },
  { label: "Contact",  href: "#contact"  },
];

const connectLinks = [
  { label: "WhatsApp",        href: "https://wa.me/919395722454", external: true },
  { label: "GitHub",          href: "https://github.com/nikhilpaharia96-lang", external: true },
  { label: "Email",           href: "mailto:nikhilpaharia96@gmail.com", external: false },
  { label: PHONE_DISPLAY,     href: `tel:${PHONE_TEL}`, external: false },
];

type Group = { id: string; title: string; links: { label: string; href: string; external?: boolean }[] };
const groups: Group[] = [
  { id: "explore", title: "Explore", links: navLinks },
  { id: "connect", title: "Connect", links: connectLinks },
];

export default function Footer() {
  const reduce = !!useReducedMotion();
  const [open, setOpen] = useState<string | null>(null); // phones: one group open at a time

  const scrollToTop = () => {
    const lenis = getLenis();
    if (reduce) window.scrollTo({ top: 0, behavior: "auto" });
    else if (lenis) lenis.scrollTo(0, { duration: 1.6, easing: (t: number) => 1 - Math.pow(1 - t, 4) });
    else window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Replays every time the footer scrolls into view (a plain appearance for reduced motion).
  const rise = {
    hidden: { opacity: 0, y: reduce ? 0 : 16 },
    show: { opacity: 1, y: 0, transition: { duration: reduce ? 0.01 : 0.7, ease } },
  };
  const view = { once: false, amount: 0.25 } as const;

  return (
    <footer className="af" aria-label="Site footer">
      <div className="af-bg" aria-hidden="true">
        <img src={footerBg} alt="" loading="lazy" decoding="async" />
        <div className="af-veil" />
      </div>
      <div className="af-wrap">
        <motion.section className="af-hero" variants={rise} initial="hidden" whileInView="show" viewport={view}>
          <span className="af-eyebrow">
            <span className="af-dot" aria-hidden="true" />
            Taking new projects
          </span>
          <h2 className="af-h">Let&rsquo;s build the future.</h2>
          <p className="af-sub">Crafting cinematic digital experiences.</p>
          <div className="af-cta">
            <a
              className="af-btn interactive"
              href={waLink("Hi Nikhil, I found your portfolio and would like to discuss a project.")}
              target="_blank"
              rel="noopener noreferrer"
            >
              Start a project
            </a>
            <a className="af-link interactive" href={`tel:${PHONE_TEL}`}>
              Call {PHONE_DISPLAY}&nbsp;&rsaquo;
            </a>
          </div>
        </motion.section>

        <motion.nav className="af-groups" aria-label="Footer" variants={rise} initial="hidden" whileInView="show" viewport={view}>
          {groups.map((g) => {
            const isOpen = open === g.id;
            return (
              <div className="af-group" key={g.id}>
                <button
                  type="button"
                  className="af-gh"
                  aria-expanded={isOpen}
                  aria-controls={`af-${g.id}`}
                  onClick={() => setOpen(isOpen ? null : g.id)}
                >
                  {g.title}
                  <span className="af-chev" aria-hidden="true" />
                </button>
                <ul className="af-list" id={`af-${g.id}`} data-open={isOpen}>
                  {g.links.map((l) => (
                    <li key={l.label}>
                      <a
                        className="af-a interactive"
                        href={l.href}
                        {...(l.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                      >
                        {l.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </motion.nav>

        <div className="af-legal">
          <p>
            Copyright &copy; {new Date().getFullYear()} Nikhil Paharia. All rights reserved.
            <br className="md:hidden" /> Crafted in Assam, for the world.
          </p>
          <button type="button" className="af-top interactive" onClick={scrollToTop} aria-label="Scroll to top">
            Back to top&nbsp;&uarr;
          </button>
        </div>
      </div>
    </footer>
  );
}
