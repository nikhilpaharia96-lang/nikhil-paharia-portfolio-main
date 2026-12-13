import { motion, useReducedMotion } from "framer-motion";

/** The centred "What I Offer"-style heading shared by About, Projects and Videos. */
export default function SectionHeading({ lead, accent, sub }: { lead: string; accent: string; sub?: string }) {
  const rm = useReducedMotion();
  return (
    <motion.div
      initial={{ opacity: 0, y: rm ? 0 : 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-60px" }}
      transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
      className="text-center mb-12 sm:mb-16"
    >
      <h2
        className="section-title mb-4 inline-block"
        style={{ fontFamily: 'Futura, "Futura PT", "Jost", "Century Gothic", sans-serif', fontWeight: 700, letterSpacing: "-0.02em" }}
      >
        {lead} <span className="text-gradient">{accent}</span>
      </h2>
      <div className="section-divider mx-auto" />
      {sub && <p className="mt-4 text-slate-600 max-w-xl mx-auto text-base sm:text-lg">{sub}</p>}
    </motion.div>
  );
}
