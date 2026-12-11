import { useEffect, useRef } from "react";
import type { IconType } from "react-icons";
import { useReducedMotion } from "framer-motion";
import { useTheme } from "@/lib/theme";
import PortraitFX from "@/components/PortraitFX";
import HeroCTAs from "@/components/HeroCTA";
import { StatCounter } from "@/components/HeroStats";
import HeroServiceObjects from "@/components/HeroServiceObjects";
import studioBg from "../assets/images/hero-objects/bg-studio.webp";
import grain from "../assets/images/hero-objects/texture-grain.webp";
import desktopPortrait from "../assets/images/portrait-desktop.webp";
import "./hero-dark.css";

/**
 * Night-mode hero for wide screens: charcoal studio backdrop, a huge gold word that the portrait
 * stands in front of, a thin rounded frame and a pill strip of services (editorial "designer
 * portfolio" look). It is only mounted while the dark theme is on; hero-dark.css hides the light
 * hero's own children at >=1024px in that case, so nothing from the day-time scene keeps running.
 */
export interface HeroDarkStat {
  value: string;
  label: string;
  Icon: IconType;
}

const SERVICES = ["Website Development", "Video Editing", "Digital Marketing", "Automation & AI", "E-commerce", "Cinematography"];

export default function HeroDark({ stats }: { stats: HeroDarkStat[] }) {
  const { theme } = useTheme();
  const reduced = useReducedMotion() ?? false;
  const rootRef = useRef<HTMLDivElement>(null);

  // Pointer parallax: the giant word and the light shafts drift against the portrait (depth).
  useEffect(() => {
    const root = rootRef.current;
    if (!root || reduced || theme !== "dark") return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    let frame = 0;
    let x = 0;
    let y = 0;
    const apply = () => {
      frame = 0;
      root.style.setProperty("--px", x.toFixed(3));
      root.style.setProperty("--py", y.toFixed(3));
    };
    const onMove = (e: PointerEvent) => {
      x = (e.clientX / window.innerWidth - 0.5) * 2;
      y = (e.clientY / window.innerHeight - 0.5) * 2;
      if (!frame) frame = requestAnimationFrame(apply);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [reduced, theme]);

  if (theme !== "dark") return null;

  return (
    <div
      ref={rootRef}
      className="hero-dark"
      aria-label="Introduction"
      style={{ "--hd-bg": `url(${studioBg})`, "--hd-grain": `url(${grain})` } as React.CSSProperties}
    >
      {/* studio backdrop: charcoal + window light shafts + vignette */}
      <div className="hd-backdrop" aria-hidden="true" />
      <div className="hd-shafts" aria-hidden="true" />
      <div className="hd-vignette" aria-hidden="true" />
      <div className="hd-grain" aria-hidden="true" />

      {/* one floating 3D object per service, around the portrait */}
      <HeroServiceObjects />

      {/* thin rounded frame */}
      <div className="hd-frame" aria-hidden="true" />

      {/* services pill strip */}
      <ul className="hd-pills" aria-label="Services">
        {SERVICES.map((s, i) => (
          <li key={s} className="hd-pill">
            {i > 0 && <span className="hd-dot" aria-hidden="true" />}
            {s}
          </li>
        ))}
      </ul>

      {/* name block + tagline */}
      <div className="hd-name">
        <p className="hd-name__big">Nikhil Paharia</p>
        <p className="hd-name__sub">Full-Stack Developer &amp; Video Editor</p>
      </div>
      <p className="hd-tagline">
        Websites that bring customers.
        <br />
        Videos that sell.
      </p>

      {/* the giant word, behind the portrait */}
      <div className="hd-word" aria-hidden="true">
        <span>CREATIVE</span>
      </div>

      {/* portrait, in front of the word */}
      <div className="hd-portrait">
        <PortraitFX src={desktopPortrait} alt="Nikhil Paharia" shadow="0 24px 40px rgba(0,0,0,0.55)" />
      </div>

      <p className="hd-role">
        Developer <span>&amp;</span> Editor
      </p>

      {/* bottom: copy + CTAs + stats */}
      <div className="hd-bottom">
        <p className="hd-copy">
          Websites that bring customers to your WhatsApp, not just look good. Website, video and ads in one place, from Guwahati, Assam —
          starting at ₹4,999.
        </p>
        <div className="hd-actions">
          <HeroCTAs variant="desktop" />
        </div>
      </div>

      <dl className="hd-stats">
        {stats.map(({ value, label, Icon }) => (
          <div key={label} className="hd-stat">
            <Icon aria-hidden="true" />
            <div>
              <dt className="hd-stat__v">
                <StatCounter value={value} />
              </dt>
              <dd className="hd-stat__l">{label}</dd>
            </div>
          </div>
        ))}
      </dl>
    </div>
  );
}
