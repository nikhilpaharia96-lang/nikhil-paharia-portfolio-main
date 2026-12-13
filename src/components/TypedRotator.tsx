import { useEffect, useRef, useState } from "react";

// One line per service, then a combined summary. The last phrase is also what
// reduced-motion visitors see (static, no typing).
export const heroPhrases = [
  "Website development that turns visitors into WhatsApp enquiries.",
  "Video editing for Reels, YouTube and commercials.",
  "Digital marketing: social media, Google Ads and SEO.",
  "Automation and AI solutions for repetitive work.",
  "E-commerce stores built to sell online.",
  "Cinematography and video production for brands.",
  "Websites, video, ads, AI automation and e-commerce in one place, starting at ₹4,999.",
];

type Step = { i: number; n: number; del: boolean };

/**
 * Types each phrase, holds, deletes, then moves to the next. Height is reserved for the
 * longest phrase so nothing below it jumps. Pauses while off-screen or in a hidden tab,
 * and screen readers get the full list as plain text instead of the animation.
 */
export default function TypedRotator({ phrases = heroPhrases, className = "" }: { phrases?: string[]; className?: string }) {
  const [step, setStep] = useState<Step>({ i: 0, n: 0, del: false });
  const [inView, setInView] = useState(true);
  const [tabVisible, setTabVisible] = useState(true);
  const [reduced, setReduced] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    const onVis = () => setTabVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVis);
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0 });
    if (rootRef.current) io.observe(rootRef.current);
    return () => {
      mq.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", onVis);
      io.disconnect();
    };
  }, []);

  const running = !reduced && inView && tabVisible;

  useEffect(() => {
    if (!running) return;
    const full = phrases[step.i];
    let delay: number;
    let next: Step;
    if (!step.del && step.n < full.length) {
      delay = 32 + Math.random() * 34;
      next = { ...step, n: step.n + 1 };
    } else if (!step.del) {
      delay = 2000; // hold the finished line
      next = { ...step, del: true };
    } else if (step.n > 0) {
      delay = 14;
      next = { ...step, n: step.n - 1 };
    } else {
      delay = 320;
      next = { i: (step.i + 1) % phrases.length, n: 0, del: false };
    }
    const id = window.setTimeout(() => setStep(next), delay);
    return () => window.clearTimeout(id);
  }, [step, running, phrases]);

  const shown = reduced ? phrases[phrases.length - 1] : phrases[step.i].slice(0, step.n);

  return (
    <span ref={rootRef} className={className}>
      <span className="sr-only">{phrases.join(" ")}</span>
      <span aria-hidden="true" className="grid">
        {phrases.map((p) => (
          <span key={p} className="invisible [grid-area:1/1]">
            {p}
          </span>
        ))}
        <span className="[grid-area:1/1]">
          {shown}
          {!reduced && (
            <span className="ml-0.5 inline-block h-[1em] w-[2px] translate-y-[0.15em] bg-primary animate-pulse" />
          )}
        </span>
      </span>
    </span>
  );
}
