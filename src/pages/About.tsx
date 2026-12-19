import { useEffect, useRef } from "react";
import { Link } from "wouter";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { usePageSeo } from "@/hooks/usePageSeo";
import "./about-page.css";

import sunset from "../assets/images/tea-sunset-portrait.webp";
import jewellers from "../assets/images/bk-jewellers.webp";
import poster from "../assets/images/about-poster.webp";
import meghalaya from "../assets/images/video-1.png";
import portrait from "../assets/images/about-portrait.webp";

const WA = `https://wa.me/919395722454?text=${encodeURIComponent("Hi Nikhil, I saw your About page and I'd like to talk about a project.")}`;

const CARDS = [
  { img: meghalaya, alt: "Meghalaya travel film cover", tag: "Film", r: -17, x: 0, y: 14 },
  { img: poster, alt: "Typography art poster", tag: "Art", r: -9, x: 17, y: 8 },
  { img: jewellers, alt: "B.K. Jewellers brand design", tag: "Brand", r: -2, x: 36, y: 3 },
  { img: sunset, alt: "Silhouette on an Assam tea hill at sunset", tag: "Assam", r: 5, x: 58, y: 0, front: true },
];

const TIMELINE = [
  { year: "2024", title: "Education", text: "Started BSc (Chemistry) at Jagiroad College, Gauhati University, where I still study." },
  { year: "2025", title: "Started building", text: "Began learning web development and working on real projects with real deadlines." },
  { year: "2025", title: "Video & brand content", text: "Started creating videos, reels and brand content for clients." },
  { year: "2026", title: "Now", text: "Building web apps, helping businesses go online and creating impactful video content." },
];

const SERVICES = [
  { name: "Websites & Web Apps", price: "from ₹4,999", to: "/services/website-development" },
  { name: "Video Editing", price: "from ₹499", to: "/services/video-editing" },
  { name: "Digital Marketing", price: "from ₹1,999/month", to: "/services/digital-marketing" },
  { name: "Automation & AI", price: "from ₹4,999", to: "/services/automation-ai-solutions" },
  { name: "E-Commerce", price: "from ₹4,999", to: "/services/e-commerce-solutions" },
  { name: "Cinematography", price: "from ₹2,999", to: "/services/cinematography-video-production" },
];

const TECH = ["React", "Next.js", "Node.js", "MongoDB", "Tailwind", "TypeScript", "Premiere Pro", "After Effects"];

export default function About() {
  usePageSeo({
    title: "About Nikhil Paharia — Full-Stack Developer, Video Editor & Artist from Assam",
    description:
      "Nikhil Paharia is a 21-year-old full-stack web developer and video editor from Assam, building fast websites, scroll-stopping videos and brands people remember.",
    path: "/about",
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "Person",
      name: "Nikhil Paharia",
      url: "https://www.nikhilpaharia.online/about",
      jobTitle: "Full-Stack Developer & Video Editor",
      address: { "@type": "PostalAddress", addressRegion: "Assam", addressCountry: "IN" },
      telephone: "+919395722454",
    },
  });

  const root = useRef<HTMLDivElement | null>(null);

  // Fade sections up as they enter the viewport
  useEffect(() => {
    window.scrollTo(0, 0);
    const els = root.current?.querySelectorAll<HTMLElement>("[data-reveal]") ?? [];
    if (!("IntersectionObserver" in window)) { els.forEach((e) => e.classList.add("is-in")); return; }
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); } }),
      { threshold: 0.15, rootMargin: "0px 0px -6% 0px" },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);

  return (
    <div ref={root} className="about-page">
      <Navbar />

      {/* ───────── Hero ───────── */}
      <header className="ap-hero">
        <div className="ap-hero-inner">
          <div className="ap-fan-wrap">
            <ul className="ap-stats" aria-label="Quick numbers">
              <li><b>96+</b> projects delivered</li>
              <li><b>30+</b> happy clients</li>
            </ul>
            <div className="ap-fan" aria-hidden="true">
              {CARDS.map((c) => (
                <figure key={c.tag} className={`ap-card${c.front ? " ap-card--front" : ""}`}
                  style={{ ["--r" as string]: `${c.r}deg`, ["--x" as string]: `${c.x}%`, ["--y" as string]: `${c.y}%` }}>
                  <img src={c.img} alt={c.alt} loading={c.front ? "eager" : "lazy"} decoding="async" />
                  {c.front && (
                    <figcaption className="ap-card-tag"><small>Home</small><strong>Assam</strong></figcaption>
                  )}
                </figure>
              ))}
            </div>
          </div>

          <div className="ap-copy">
            <h1 className="ap-h1">
              <span>Websites</span>
              <span className="ap-dim">that</span>
              <span>build</span>
              <span>brands<svg className="ap-slash" viewBox="0 0 64 70" aria-hidden="true"><path d="M4 66 L34 6 L40 40 Z" /><path d="M30 68 L58 22 L60 50 Z" /></svg></span>
            </h1>
            <p className="ap-lead">
              I’m Nikhil Paharia, a developer, video editor and artist from the hills of Assam. I turn ideas into fast
              websites, scroll-stopping videos and brands people remember.
            </p>
            <div className="ap-cta">
              <a className="ap-btn" href={WA} target="_blank" rel="noopener noreferrer">Let’s talk <span aria-hidden="true">↗</span></a>
              <a className="ap-btn ap-btn--round" href="/#projects" aria-label="See my work"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v14m0 0-6-6m6 6 6-6" /></svg></a>
            </div>
          </div>
        </div>
      </header>

      {/* ───────── Story ───────── */}
      <section className="ap-story" aria-labelledby="ap-story-h">
        <div className="ap-wrap ap-story-grid">
          <div className="ap-story-left" data-reveal>
            <p className="ap-eyebrow">The story</p>
            <h2 id="ap-story-h" className="ap-h2">From the hills <br />of Assam<span className="ap-dot">.</span></h2>
            <p className="ap-body">
              Web apps by day, reels and edits by night. I’m 21, studying Chemistry, and building the kind of work that
              helps small businesses and creators look sharp online.
            </p>
            <img className="ap-portrait" src={portrait} alt="Nikhil Paharia" loading="lazy" decoding="async" />
          </div>
          <ol className="ap-timeline">
            {TIMELINE.map((t) => (
              <li key={t.year + t.title} data-reveal>
                <span className="ap-year">{t.year}</span>
                <div><h3>{t.title}</h3><p>{t.text}</p></div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ───────── What I do ───────── */}
      <section className="ap-do" aria-labelledby="ap-do-h">
        <div className="ap-wrap">
          <p className="ap-eyebrow ap-eyebrow--light" data-reveal>What I do</p>
          <h2 id="ap-do-h" className="ap-h2 ap-h2--light" data-reveal>One person. <br />Your whole <span className="ap-yellow">online presence.</span></h2>
          <ul className="ap-services">
            {SERVICES.map((s, i) => (
              <li key={s.name} data-reveal style={{ transitionDelay: `${(i % 3) * 70}ms` }}>
                <Link href={s.to} className="ap-service">
                  <span className="ap-service-no">{String(i + 1).padStart(2, "0")}</span>
                  <strong>{s.name}</strong>
                  <em>{s.price}</em>
                  <span className="ap-service-go" aria-hidden="true">↗</span>
                </Link>
              </li>
            ))}
          </ul>
          <ul className="ap-tech" aria-label="Tools I work with" data-reveal>
            {TECH.map((t) => <li key={t}>{t}</li>)}
          </ul>
        </div>
      </section>

      <Footer />
    </div>
  );
}
