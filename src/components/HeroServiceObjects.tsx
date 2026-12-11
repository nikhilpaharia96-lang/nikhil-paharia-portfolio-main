import { Link } from "wouter";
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
  { slug: "website-development", title: "Website Development", blurb: "Fast sites that turn visitors into WhatsApp leads.", src: objWeb, x: 6.5, y: 39, w: 11.5, d: 1.1, tilt: -4, delay: 0, side: "left" },
  { slug: "video-editing", title: "Video Editing", blurb: "Reels, ads and long-form edits that hold attention.", src: objVideo, x: 22.5, y: 55, w: 9.2, d: 1.5, tilt: 5, delay: -2.2, side: "left" },
  { slug: "automation-ai-solutions", title: "Automation & AI", blurb: "Bots and workflows that answer and follow up for you.", src: objAi, x: 6, y: 62, w: 9.4, d: 0.7, tilt: -3, delay: -4.1, side: "left" },
  { slug: "digital-marketing", title: "Digital Marketing", blurb: "Ads and funnels built to bring real enquiries.", src: objMarketing, x: 66.5, y: 31, w: 10.5, d: 1.2, tilt: 4, delay: -1.3, side: "right" },
  { slug: "cinematography-video-production", title: "Cinematography", blurb: "Shoots for brands, events and product films.", src: objCamera, x: 82.5, y: 46, w: 11, d: 0.8, tilt: -5, delay: -3.4, side: "right" },
  { slug: "e-commerce-solutions", title: "E-commerce", blurb: "Online stores with payments, ready to sell.", src: objEcommerce, x: 73.5, y: 72, w: 8, d: 1.6, tilt: 3, delay: -5, side: "right" },
];

export default function HeroServiceObjects() {
  return (
    <ul className="hd-objects" aria-label="Services">
      {OBJECTS.map((o) => (
        <li
          key={o.slug}
          className={`hd-obj hd-obj--${o.side}`}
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
          <Link href={`/services/${o.slug}`} className="hd-obj__link" aria-label={`${o.title}: ${o.blurb}`}>
            <span className="hd-obj__float">
              <img src={o.src} alt="" width={900} height={900} loading="lazy" decoding="async" draggable={false} />
            </span>
            <span className="hd-obj__tip" role="tooltip">
              <strong>{o.title}</strong>
              <span>{o.blurb}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
