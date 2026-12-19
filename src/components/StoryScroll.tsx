import { useCallback, useEffect, useRef } from "react";
import "./story-scroll.css";

/**
 * Scroll-scrubbed cinematic story.
 * A pre-rendered clip is stored as WebP frames and drawn on a canvas; scrolling scrubs through it.
 * To swap the clip: replace /public/story/f001.webp … fNNN.webp and update FRAME_COUNT.
 */
const FRAME_COUNT = 144;
const framePath = (n: number) => `/story/f${String(n).padStart(3, "0")}.webp`;
const WHATSAPP =
  "https://wa.me/919395722454?text=" +
  encodeURIComponent("Hi Nikhil, I saw your portfolio and I'd like a website. Can we talk?");

type Beat = { id: string; show: number; hide: number; label: string; title: React.ReactNode; text: string; cta?: boolean };

const BEATS: Beat[] = [
  {
    id: "idea",
    show: 0.03,
    hide: 0.3,
    label: "01 — The idea",
    title: (<>It starts with a <span className="story-script">quiet night.</span></>),
    text: "A blank screen, a stubborn idea, and the hills of Assam asleep outside.",
  },
  {
    id: "build",
    show: 0.34,
    hide: 0.64,
    label: "02 — The build",
    title: (<>Code turns into a <span className="story-script">living interface.</span></>),
    text: "Full-stack engineering shaped by design — every screen, every pixel placed on purpose.",
  },
  {
    id: "launch",
    show: 0.68,
    hide: 1.12,
    label: "03 — The launch",
    title: (<>And then, the sun comes up on <span className="story-script">your brand.</span></>),
    text: "Websites that bring customers to your WhatsApp, not just look good.",
    cta: true,
  },
];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export default function StoryScroll() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const beatRefs = useRef<(HTMLDivElement | null)[]>([]);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const counterRef = useRef<HTMLSpanElement | null>(null);
  const hintRef = useRef<HTMLDivElement | null>(null);

  const imgs = useRef<(HTMLImageElement | null)[]>(new Array(FRAME_COUNT).fill(null));
  const ready = useRef<boolean[]>(new Array(FRAME_COUNT).fill(false));
  const started = useRef(false);
  const target = useRef(0);
  const current = useRef(0);
  const shown = useRef(-1);
  const raf = useRef(0);

  const draw = useCallback((wanted: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // use the closest frame that has already loaded
    let idx = -1;
    for (let d = 0; d < FRAME_COUNT; d++) {
      if (wanted - d >= 0 && ready.current[wanted - d]) { idx = wanted - d; break; }
      if (wanted + d < FRAME_COUNT && ready.current[wanted + d]) { idx = wanted + d; break; }
    }
    const img = idx >= 0 ? imgs.current[idx] : null;
    const ctx = canvas.getContext("2d");
    if (!img || !ctx) return;
    if (idx === shown.current && canvas.dataset.dirty !== "1") return;
    shown.current = idx;
    canvas.dataset.dirty = "0";

    const cw = canvas.width, ch = canvas.height;
    const ratio = img.naturalWidth / img.naturalHeight;
    ctx.fillStyle = "#05080f";
    ctx.fillRect(0, 0, cw, ch);

    if (cw / ch < 1) {
      // Portrait phone: show the top ~68% as a zoomed crop that keeps the subject + hologram; text sits below.
      const dh = ch * 0.68, dw = dh * ratio;
      const x = Math.min(0, Math.max(cw - dw, cw * 0.5 - 0.27 * dw));
      ctx.drawImage(img, x, 0, dw, dh);
    } else {
      const s = Math.max(cw / img.naturalWidth, ch / img.naturalHeight);
      const dw = img.naturalWidth * s, dh = img.naturalHeight * s;
      ctx.drawImage(img, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
    }
  }, []);

  const resize = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    canvas.dataset.dirty = "1";
    draw(Math.round(current.current));
  }, [draw]);

  // Load frames only when the section is about to be reached, so the first screen stays fast.
  const startLoading = useCallback(() => {
    if (started.current) return;
    started.current = true;
    let next = 0;
    const loadOne = () => {
      if (next >= FRAME_COUNT) return;
      const i = next++;
      const img = new Image();
      img.decoding = "async";
      img.onload = img.onerror = () => {
        if (img.naturalWidth) { imgs.current[i] = img; ready.current[i] = true; if (i === 0 || i === Math.round(current.current)) draw(Math.round(current.current)); }
        loadOne();
      };
      img.src = framePath(i + 1);
    };
    for (let k = 0; k < 6; k++) loadOne();
  }, [draw]);

  const render = useCallback(() => {
    raf.current = 0;
    const diff = target.current - current.current;
    current.current = Math.abs(diff) < 0.02 ? target.current : current.current + diff * 0.2;
    draw(Math.round(current.current));
    if (counterRef.current) counterRef.current.textContent = `${String(Math.round(current.current) + 1).padStart(3, "0")} / ${FRAME_COUNT}`;
    if (current.current !== target.current) raf.current = requestAnimationFrame(render);
  }, [draw]);

  const onScroll = useCallback(() => {
    const section = sectionRef.current;
    if (!section) return;
    const rect = section.getBoundingClientRect();
    const scrollable = section.offsetHeight - window.innerHeight;
    const p = scrollable <= 0 ? 0 : clamp01(-rect.top / scrollable);
    target.current = p * (FRAME_COUNT - 1);
    if (!raf.current) raf.current = requestAnimationFrame(render);

    BEATS.forEach((b, i) => {
      const el = beatRefs.current[i];
      if (!el) return;
      const op = Math.min(clamp01((p - b.show) / 0.05), clamp01((b.hide - p) / 0.05));
      el.style.opacity = String(op);
      el.style.transform = `translate3d(0, ${(1 - op) * 22}px, 0)`;
      el.style.pointerEvents = op > 0.6 ? "auto" : "none";
    });
    if (fillRef.current) fillRef.current.style.transform = `scaleX(${p})`;
    if (hintRef.current) hintRef.current.style.opacity = String(1 - clamp01(p / 0.04));
  }, [render]);

  useEffect(() => {
    resize();
    onScroll();
    window.addEventListener("resize", resize);
    window.addEventListener("scroll", onScroll, { passive: true });
    const section = sectionRef.current;
    let io: IntersectionObserver | undefined;
    if (section && "IntersectionObserver" in window) {
      io = new IntersectionObserver((e) => { if (e[0].isIntersecting) { startLoading(); io?.disconnect(); } }, { rootMargin: "1400px 0px" });
      io.observe(section);
    } else startLoading();
    return () => {
      window.removeEventListener("resize", resize);
      window.removeEventListener("scroll", onScroll);
      io?.disconnect();
      if (raf.current) cancelAnimationFrame(raf.current);
    };
  }, [resize, onScroll, startLoading]);

  return (
    <section ref={sectionRef} id="story" className="story" aria-label="Nikhil's story: from an idea to a launch">
      <div className="story-stage">
        <canvas ref={canvasRef} className="story-canvas" aria-hidden="true" />
        <div className="story-shade" aria-hidden="true" />

        <div className="story-top">
          <span className="story-dot" aria-hidden="true" />
          <span>Developer · Designer · Artist — Assam, India</span>
        </div>

        {BEATS.map((b, i) => (
          <div key={b.id} ref={(el) => { beatRefs.current[i] = el; }} className="story-beat" style={{ opacity: 0 }}>
            <span className="story-label">{b.label}</span>
            <h2 className="story-title">{b.title}</h2>
            <p className="story-text">{b.text}</p>
            {b.cta && (
              <div className="story-cta">
                <a className="story-btn story-btn--primary" href={WHATSAPP} target="_blank" rel="noopener noreferrer">Free quote on WhatsApp</a>
                <a className="story-btn story-btn--ghost" href="#projects">See my work</a>
              </div>
            )}
          </div>
        ))}

        <div ref={hintRef} className="story-hint" aria-hidden="true"><span>Scroll</span><i /></div>

        <div className="story-bottom" aria-hidden="true">
          <div className="story-bar"><div ref={fillRef} className="story-bar-fill" /></div>
          <div className="story-meta"><span>NP // Story</span><span ref={counterRef}>001 / {FRAME_COUNT}</span></div>
        </div>
      </div>
    </section>
  );
}
