import { motion, useReducedMotion } from "framer-motion";
import { Star } from "lucide-react";
import { allTestimonials, ratingPlatforms, trustStats } from "@/constants/testimonials";
import g2Logo from "@/assets/images/testimonials/g2-logo.png";
import AvatarImage from "./AvatarImage";
import { ease } from "@/animations/videoShowcase.motion";

/** Official multi-colour Google "G". */
function GoogleG({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

/** Overlapping client faces + dark "+N" bubble (social-proof stack). */
function AvatarStack({ reduce }: { reduce: boolean }) {
  const people = allTestimonials.slice(0, 5);
  const extra = trustStats[0]?.value ?? 0;
  return (
    <motion.ul
      aria-label={`Trusted by ${extra}+ clients`}
      initial="hidden"
      whileInView="show"
      viewport={{ once: false, amount: 0.4 }}
      variants={{ hidden: {}, show: { transition: { staggerChildren: reduce ? 0 : 0.09 } } }}
      className="flex items-center mb-3.5 pl-1"
    >
      {people.map((t, i) => (
        <motion.li
          key={t.id}
          variants={{ hidden: { opacity: 0, x: reduce ? 0 : -14, scale: reduce ? 1 : 0.85 }, show: { opacity: 1, x: 0, scale: 1, transition: { duration: reduce ? 0.01 : 0.5, ease } } }}
          className="relative shrink-0 w-[clamp(2.6rem,11vw,3.5rem)] aspect-square rounded-full overflow-hidden bg-white ring-[3px] ring-white shadow-[0_6px_18px_-6px_rgba(15,45,90,0.4)] grid place-items-center text-xs font-bold text-white -ml-3 first:ml-0 transition-transform duration-300 hover:-translate-y-1 hover:z-10"
          style={{ zIndex: people.length - i, backgroundImage: `linear-gradient(135deg, ${t.avatarFrom}, ${t.avatarTo})` }}
        >
          <AvatarImage src={t.avatarImg} alt={t.name} fallback={t.initials} />
        </motion.li>
      ))}
      <motion.li
        variants={{ hidden: { opacity: 0, scale: reduce ? 1 : 0.85 }, show: { opacity: 1, scale: 1, transition: { duration: reduce ? 0.01 : 0.5, ease } } }}
        className="relative shrink-0 w-[clamp(2.6rem,11vw,3.5rem)] aspect-square rounded-full bg-[#0b1530] ring-[3px] ring-white shadow-[0_6px_18px_-6px_rgba(15,45,90,0.5)] grid place-items-center -ml-3 text-white font-extrabold text-[clamp(0.7rem,3vw,1rem)] tracking-tight"
        style={{ zIndex: 0 }}
      >
        +{extra}
      </motion.li>
    </motion.ul>
  );
}

export default function TestimonialStats() {
  const reduce = !!useReducedMotion();

  return (
    <div>
      <AvatarStack reduce={reduce} />
      <RatingsGrid reduce={reduce} />
    </div>
  );
}

/** Google + G2 rating cards (logo, 5 stars, score, review count). */
function RatingsGrid({ reduce }: { reduce: boolean }) {
  return (
    <motion.ul
      aria-label="Ratings on review platforms"
      initial="hidden"
      whileInView="show"
      viewport={{ once: false, amount: 0.3 }}
      variants={{ hidden: { opacity: 0 }, show: { opacity: 1, transition: { duration: reduce ? 0.01 : 0.8, ease, staggerChildren: 0.12, delayChildren: 0.15 } } }}
      className="grid grid-cols-2 gap-[clamp(0.4rem,2vw,1rem)] rounded-[clamp(1rem,4.5vw,1.25rem)] bg-white/55 backdrop-blur-md border border-white/70 p-[clamp(0.5rem,2.4vw,1rem)]"
    >
      {ratingPlatforms.map((p) => {
        const body = (
          <>
            <span className="relative shrink-0 grid place-items-center w-[clamp(2rem,9.5vw,3rem)] h-[clamp(2rem,9.5vw,3rem)] rounded-full bg-white shadow-[0_6px_16px_-8px_rgba(15,45,90,0.45)]">
              {p.id === "google" ? (
                <GoogleG className="w-[58%] h-[58%]" />
              ) : (
                <img src={g2Logo} alt="" width={116} height={116} loading="lazy" decoding="async" className="w-[64%] h-[64%] object-contain" />
              )}
            </span>
            <span className="min-w-0 leading-none">
              <span className="flex gap-[1px]" aria-hidden="true">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Star key={i} className="w-[clamp(0.7rem,3.3vw,1.1rem)] h-[clamp(0.7rem,3.3vw,1.1rem)]" fill={p.starColor} stroke="none" />
                ))}
              </span>
              <span className="mt-1.5 block text-[clamp(0.62rem,2.8vw,0.9rem)] leading-tight text-slate-500">
                <span className="font-extrabold text-[#0b1530] text-[clamp(0.8rem,3.6vw,1.2rem)]">{p.rating}</span>/{p.outOf}
                <span className="hidden sm:inline"> · </span>
                <span className="block sm:inline whitespace-nowrap">{p.reviews}</span>
              </span>
            </span>
          </>
        );
        const cls = "group flex items-center gap-[clamp(0.4rem,2vw,0.75rem)] min-w-0";
        return (
          <motion.li
            key={p.id}
            variants={{ hidden: { opacity: 0, y: reduce ? 0 : 14 }, show: { opacity: 1, y: 0, transition: { duration: reduce ? 0.01 : 0.6, ease } } }}
            aria-label={`${p.name}: rated ${p.rating} out of ${p.outOf}, ${p.reviews}`}
            className="min-w-0"
          >
            {p.url ? (
              <a href={p.url} target="_blank" rel="noopener noreferrer" className={`${cls} focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40 rounded-xl`}>
                {body}
              </a>
            ) : (
              <div className={cls}>{body}</div>
            )}
          </motion.li>
        );
      })}
    </motion.ul>
  );
}
