/** Flat ivory page backdrop. Nothing animates and nothing competes with the content. */
export default function GlobalBackground() {
  return <div aria-hidden="true" className="fixed inset-0 -z-50 pointer-events-none bg-[#f7f6f2]" />;
}
