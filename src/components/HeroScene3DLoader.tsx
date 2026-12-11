import { Suspense, lazy, useEffect, useState } from "react";

const HeroScene3D = lazy(() => import("./HeroScene3D"));

/**
 * Mounts the hero's 3D scene only where it helps: a wide screen (the layout where the portrait sits
 * on the right), no reduce-motion preference, and a device that is not flagged as low-end. It waits
 * until the browser is idle after first paint so it can never slow down the initial load.
 */
export default function HeroScene3DLoader({ tone, zClass = "z-0" }: { tone?: "blue" | "gold"; zClass?: string } = {}) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const nav = navigator as Navigator & { deviceMemory?: number; hardwareConcurrency?: number };
    const weakDevice =
      (typeof nav.deviceMemory === "number" && nav.deviceMemory < 4) ||
      (typeof nav.hardwareConcurrency === "number" && nav.hardwareConcurrency < 4);
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (weakDevice || reduceMotion || !window.matchMedia("(min-width: 1024px)").matches) return;
    const w = window as typeof window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    const start = () => setReady(true);
    const id = w.requestIdleCallback ? w.requestIdleCallback(start, { timeout: 2500 }) : window.setTimeout(start, 1200);
    return () => (w.cancelIdleCallback && w.requestIdleCallback ? w.cancelIdleCallback(id) : window.clearTimeout(id));
  }, []);

  if (!ready) return null;
  return (
    <div className={`absolute inset-0 ${zClass} hidden lg:block pointer-events-none`} aria-hidden="true">
      <Suspense fallback={null}>
        <HeroScene3D tone={tone ?? "blue"} />
      </Suspense>
    </div>
  );
}
