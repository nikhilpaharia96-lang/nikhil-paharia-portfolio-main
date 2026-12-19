import { RiArrowRightLine, RiMapPinLine } from "react-icons/ri";
import { StatCounter } from "@/components/HeroStats";
import portrait from "../assets/images/portrait-desktop.webp";
import "./minimal-hero.css";

const WHATSAPP = "https://wa.me/919395722454?text=Hi%20Nikhil%2C%20I%27d%20like%20a%20free%20quote%20for%20my%20business.";

const STATS = [
  { value: "96+", label: "Projects completed" },
  { value: "30+", label: "Happy clients" },
  { value: "24 hr", label: "Reply time" },
];

function toProjects(e: React.MouseEvent) {
  e.preventDefault();
  document.getElementById("projects")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/**
 * Home hero, kept deliberately quiet: one headline, one sentence, two actions, three numbers and the portrait.
 * Ivory ground, ink type, a single blue accent. Everything else the old hero carried (floating objects,
 * handwriting, badges, clouds, leaves) is gone so the page reads as premium rather than busy.
 */
export default function MinimalHero() {
  return (
    <section id="home" className="mh">
      <div className="mh-inner">
        <div className="mh-copy">
          <p className="mh-eyebrow">
            <RiMapPinLine aria-hidden="true" /> Full-stack developer &amp; video editor · Assam, India
          </p>
          <h1 className="mh-name">Nikhil<br />Paharia</h1>
          <p className="mh-lead">Websites that bring customers to your WhatsApp, not just look good.</p>
          <div className="mh-cta">
            <a className="mh-btn" href={WHATSAPP} target="_blank" rel="noopener noreferrer">
              Free quote on WhatsApp <RiArrowRightLine aria-hidden="true" />
            </a>
            <a className="mh-link" href="#projects" onClick={toProjects}>View work</a>
          </div>
          <dl className="mh-stats">
            {STATS.map((s) => (
              <div key={s.label}>
                <dt><StatCounter value={s.value} /></dt>
                <dd>{s.label}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="mh-photo">
          <img src={portrait} alt="Nikhil Paharia" width={1080} height={1623} fetchPriority="high" decoding="async" draggable={false} />
        </div>
      </div>
    </section>
  );
}
