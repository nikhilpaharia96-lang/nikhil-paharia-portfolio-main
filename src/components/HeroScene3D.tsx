import { useEffect, useRef } from "react";
import {
  AmbientLight,
  BoxGeometry,
  BufferGeometry,
  DirectionalLight,
  EdgesGeometry,
  IcosahedronGeometry,
  LineBasicMaterial,
  LineSegments,
  Material,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  OctahedronGeometry,
  PerspectiveCamera,
  PointLight,
  SRGBColorSpace,
  Scene,
  SphereGeometry,
  TorusGeometry,
  TorusKnotGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";

/**
 * Decorative 3D layer for the hero: a handful of glossy blue/white shapes floating in space that
 * drift slowly and shift with the pointer (parallax), so the page has real depth behind the portrait.
 *
 * Lives in its own lazy-loaded chunk (three.js is ~150 kB) and is only mounted by HeroScene3DLoader
 * on capable desktop screens without "reduce motion". Rendering pauses when the hero is off-screen
 * or the tab is hidden, the pixel ratio is capped, and every GPU resource is released on unmount.
 */
export default function HeroScene3D({ tone = "blue" }: { tone?: "blue" | "gold" }) {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
    } catch {
      return; // WebGL unavailable — the hero simply looks like it did before
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.domElement.style.cssText = "width:100%;height:100%;display:block";
    mount.appendChild(renderer.domElement);

    const scene = new Scene();
    const camera = new PerspectiveCamera(40, 1, 0.1, 100);
    camera.position.set(0, 0, 14);

    scene.add(new AmbientLight(0xffffff, 1.1));
    const key = new DirectionalLight(0xffffff, 2.2);
    key.position.set(4, 6, 8);
    scene.add(key);
    const rim = new PointLight(tone === "gold" ? 0xffd9a0 : 0x4f8cff, 40, 40);
    rim.position.set(-6, -3, 4);
    scene.add(rim);

    const C = tone === "gold"
      ? { a: 0xc9a45c, b: 0xe8d3a0, c: 0x3b3b3e }
      : { a: 0x1d6feb, b: 0x7fb4ff, c: 0xf2f7ff };
    const blue = new MeshStandardMaterial({ color: C.a, metalness: 0.35, roughness: 0.22, transparent: true, opacity: 0.92 });
    const sky = new MeshStandardMaterial({ color: C.b, metalness: 0.2, roughness: 0.15, transparent: true, opacity: 0.8 });
    const pearl = new MeshStandardMaterial({ color: C.c, metalness: 0.1, roughness: 0.25, transparent: true, opacity: 0.9 });
    const wire = new LineBasicMaterial({ color: C.a, transparent: true, opacity: 0.55 });

    type Item = { mesh: Object3D; base: Vector3; spin: Vector3; depth: number; phase: number };
    const items: Item[] = [];
    const disposables: { dispose(): void }[] = [blue, sky, pearl, wire];

    const add = (geo: BufferGeometry, mat: Material, pos: [number, number, number], scale: number, withEdges = false) => {
      disposables.push(geo);
      const mesh: Object3D = new Mesh(geo, mat);
      if (withEdges) {
        const edgeGeo = new EdgesGeometry(geo);
        disposables.push(edgeGeo);
        mesh.add(new LineSegments(edgeGeo, wire));
      }
      mesh.scale.setScalar(scale);
      mesh.position.set(...pos);
      scene.add(mesh);
      items.push({
        mesh,
        base: new Vector3(...pos),
        spin: new Vector3((Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.2),
        depth: 0.4 + Math.abs(pos[2]) * 0.06 + Math.random() * 0.3,
        phase: Math.random() * Math.PI * 2,
      });
    };

    // The left ~45% of the hero holds the headline, so every shape sits right of centre or along the top edge.
    add(new IcosahedronGeometry(1, 0), blue, tone === "gold" ? [-2.2, 2.4, -3] : [-1.2, 3.3, -2], tone === "gold" ? 0.8 : 0.95, true);
    add(new TorusGeometry(1, 0.34, 20, 48), sky, tone === "gold" ? [-4.7, -1.9, -2] : [5.8, -3.4, 0], tone === "gold" ? 0.7 : 0.8);
    add(new OctahedronGeometry(1, 0), pearl, [1.2, -3.9, -3], 0.7, true);
    if (tone !== "gold") add(new TorusKnotGeometry(0.8, 0.26, 90, 14), blue, [7.8, -0.4, -6], 0.5);
    add(new BoxGeometry(1, 1, 1), sky, tone === "gold" ? [6.0, -0.6, -4.5] : [6.6, 3.6, -2], 0.8, true);
    add(new SphereGeometry(1, 28, 20), pearl, [3.6, 4.1, -4], 0.5);

    const size = () => {
      const w = mount.clientWidth || 1;
      const h = mount.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(mount);

    const target = new Vector2();
    const current = new Vector2();
    const onPointer = (e: PointerEvent) => {
      target.set((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
    };
    window.addEventListener("pointermove", onPointer, { passive: true });

    let visible = true;
    const io = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting), { threshold: 0 });
    io.observe(mount);

    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (!visible || document.hidden) {
        last = now;
        return;
      }
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const t = now / 1000;

      current.lerp(target, 1 - Math.pow(0.001, dt)); // smooth follow
      camera.position.x = current.x * 0.9;
      camera.position.y = -current.y * 0.6;
      camera.lookAt(0, 0, 0);

      for (const it of items) {
        it.mesh.rotation.x += it.spin.x * dt;
        it.mesh.rotation.y += it.spin.y * dt;
        it.mesh.rotation.z += it.spin.z * dt;
        it.mesh.position.x = it.base.x + Math.cos(t * 0.35 + it.phase) * 0.25 + current.x * it.depth * 0.8;
        it.mesh.position.y = it.base.y + Math.sin(t * 0.55 + it.phase) * 0.45 - current.y * it.depth * 0.5;
      }
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onPointer);
      io.disconnect();
      ro.disconnect();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [tone]);

  return <div ref={mountRef} aria-hidden="true" className="absolute inset-0 w-full h-full" />;
}
