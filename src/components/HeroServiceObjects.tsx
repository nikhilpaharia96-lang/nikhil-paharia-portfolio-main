import { useEffect, useRef } from "react";
import { Link } from "wouter";
import "./hero-service-objects.css";
import objWeb from "../assets/images/hero-objects/obj-web.webp";
import objVideo from "../assets/images/hero-objects/obj-video.webp";
import objMarketing from "../assets/images/hero-objects/obj-marketing.webp";
import objAi from "../assets/images/hero-objects/obj-ai.webp";
import objEcommerce from "../assets/images/hero-objects/obj-ecommerce.webp";
import objCamera from "../assets/images/hero-objects/obj-camera.webp";

/**
 * One floating 3D object per service, placed around the portrait at different depths. Each drifts
 * with the pointer (deeper = moves less), bobs on its own rhythm, tilts and lifts on hover, shows
 * the service name + one line, and opens that service's page. Positions are percentages of the
 * hero so the group scales with the viewport; --d is the depth factor read by hero-dark.css.
 */
interface ServiceObject {
  slug: string;
  title: string;
  blurb: string;
  src: string;
  /** left/top as % of the hero, width in vw, depth factor (bigger = nearer = moves more) */
  x: number;
  y: number;
  w: number;
  d: number;
  tilt: number;
  delay: number;
  side: "left" | "right";
}

const OBJECTS: ServiceObject[] = [
  { slug: "website-development", title: "Website Development", blurb: "Fast sites that turn visitors into WhatsApp leads.", src: objWeb, x: 46, y: 15, w: 9.8, d: 0.9, tilt: -4, delay: 0, side: "left" },
  { slug: "video-editing", title: "Video Editing", blurb: "Reels, ads and long-form edits that hold attention.", src: objVideo, x: 75, y: 10, w: 10.5, d: 1.3, tilt: 5, delay: -2.2, side: "left" },
  { slug: "automation-ai-solutions", title: "Automation & AI", blurb: "Bots and workflows that answer and follow up for you.", src: objAi, x: 90, y: 72, w: 8.0, d: 0.7, tilt: -3, delay: -4.1, side: "left" },
  { slug: "digital-marketing", title: "Digital Marketing", blurb: "Ads and funnels built to bring real enquiries.", src: objMarketing, x: 45, y: 67, w: 9, d: 1.5, tilt: 4, delay: -1.3, side: "right" },
  { slug: "cinematography-video-production", title: "Cinematography", blurb: "Shoots for brands, events and product films.", src: objCamera, x: 1, y: 87, w: 9.5, d: 1.0, tilt: -5, delay: -3.4, side: "right" },
  { slug: "e-commerce-solutions", title: "E-commerce", blurb: "Online stores with payments, ready to sell.", src: objEcommerce, x: 33.5, y: 84, w: 8, d: 1.1, tilt: 3, delay: -5, side: "right" },
];

export default function HeroServiceObjects() {
  const ref = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        el.style.setProperty("--px", String((e.clientX / window.innerWidth - 0.5) * 2));
        el.style.setProperty("--py", String((e.clientY / window.innerHeight - 0.5) * 2));
      });
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(raf);
    };
  }, []);
  return (
    <ul ref={ref} className="hs-objects" aria-label="Services">
      {OBJECTS.map((o) => (
        <li
          key={o.slug}
          className={`hs-obj hs-obj--${o.side}`}
          style={
            {
              left: `${o.x}%`,
              top: `${o.y}%`,
              width: `${o.w}vw`,
              "--d": o.d,
              "--tilt": `${o.tilt}deg`,
              "--delay": `${o.delay}s`,
            } as React.CSSProperties
          }
        >
          <Link href={`/services/${o.slug}`} className="hs-obj__link" aria-label={`${o.title}: ${o.blurb}`}>
            <span className="hs-obj__float">
              <img src={o.src} alt="" width={900} height={900} loading="lazy" decoding="async" draggable={false} />
            </span>
            <span className="hs-obj__tip" role="tooltip">
              <strong>{o.title}</strong>
              <span>{o.blurb}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
