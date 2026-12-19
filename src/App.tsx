import { Suspense, lazy, useEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Route, Switch } from "wouter";

import GlobalBackground from "@/components/GlobalBackground";
import Navbar from "@/components/Navbar";
import Hero from "@/components/Hero";
import Marquee from "@/components/Marquee";
import StoryScroll from "@/components/StoryScroll";
// About section is switched off for now: re-add `import AboutBooks` and <AboutBooks /> below to bring it back.
import Projects from "@/components/Projects";
import VideoShowcase from "@/components/video-showcase/VideoShowcase";
import Services from "@/components/Services";
import Analytics from "@/components/Analytics";
import { captureAttribution } from "@/lib/attribution";

// Everything that is not needed for the first screen is loaded on demand, so the landing page
// downloads less JavaScript before it becomes interactive.
// Routes other than the home page:
const QuotationView = lazy(() => import("@/pages/QuotationView")); // private client quotation link (/q#…), kept out of analytics
const DocumentView = lazy(() => import("@/pages/DocumentView")); // private client document link (/d#…), kept out of analytics
const Admin = lazy(() => import("@/pages/Admin")); // private dashboard — adds nothing to the public bundle
const BookingReturn = lazy(() => import("@/pages/BookingReturn"));
const ServiceDetail = lazy(() => import("@/pages/ServiceDetail"));
const Support = lazy(() => import("@/pages/Support"));
const Guwahati = lazy(() => import("@/pages/Guwahati"));
const About = lazy(() => import("@/pages/About"));
const Privacy = lazy(() => import("@/pages/Privacy"));
const NotFound = lazy(() => import("@/pages/not-found"));

// Home-page sections that sit far below the first screen.
const importTestimonials = () => import("@/components/testimonials/Testimonials");
const importContact = () => import("@/components/Contact");
const importFooter = () => import("@/components/Footer");
const importLeadFunnelPopup = () => import("@/components/LeadFunnelPopup");
const Testimonials = lazy(importTestimonials);
const Contact = lazy(importContact);
const Footer = lazy(importFooter);
const LeadFunnelPopup = lazy(importLeadFunnelPopup);

// Once the browser is idle, fetch those chunks in the background so that scrolling down, the
// navbar links and the "Contact" button feel instant (the chunks are normally already cached).
function preloadBelowTheFold() {
  const run = () => {
    importTestimonials();
    importContact();
    importFooter();
    importLeadFunnelPopup();
  };
  const w = window as typeof window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 4000 });
  else window.setTimeout(run, 2000);
}

// Holds the section's place (and its #anchor) in the page while its code is still loading, so a
// link like /#contact never lands on nothing and the page height does not jump around.
const SectionPlaceholder = ({ id, minHeight }: { id: string; minHeight: string }) => (
  <div id={id} aria-hidden="true" style={{ minHeight }} />
);

const queryClient = new QueryClient();

// Section order matches the design reference. Everything renders statically:
// no loading screen, no reveal wrappers, no smooth scrolling, no custom cursor.
function Portfolio() {
  // Arriving from a service page via "/#services" etc. — scroll to that section once it has rendered.
  // Some sections load lazily, so keep looking for the target for a few seconds before giving up.
  useEffect(() => {
    preloadBelowTheFold();
    const hash = window.location.hash;
    if (!hash) return;
    let tries = 0;
    let timer = 0;
    const attempt = () => {
      let el: HTMLElement | null = null;
      try {
        el = document.querySelector<HTMLElement>(hash) ?? (hash === "#skills" ? document.querySelector<HTMLElement>("#about") : null);
      } catch {
        return; // not a valid selector (e.g. "#a b"); nothing to scroll to
      }
      if (el) {
        window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 24, behavior: "auto" });
      } else if (++tries < 25) {
        timer = window.setTimeout(attempt, 120);
      }
    };
    timer = window.setTimeout(attempt, 120);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <>
      <Navbar />
      <main className="max-w-full overflow-x-hidden">
        <Hero />
        <Marquee />
        <StoryScroll />
        <Projects />
        <VideoShowcase />
        <Services />
        <Suspense fallback={<SectionPlaceholder id="testimonials" minHeight="70vh" />}>
          <Testimonials />
        </Suspense>
        <Suspense fallback={<SectionPlaceholder id="contact" minHeight="90vh" />}>
          <Contact />
        </Suspense>
      </main>
      <Suspense fallback={<div aria-hidden="true" style={{ minHeight: "50vh" }} />}>
        <Footer />
      </Suspense>
      <Suspense fallback={null}>
        <LeadFunnelPopup />
      </Suspense>
    </>
  );
}

function App() {
  // Remember utm_* / referrer so a later enquiry or booking can be attributed to the campaign.
  useEffect(() => { captureAttribution(); }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
          <GlobalBackground />
          <div className="relative overflow-x-hidden max-w-full">
            <Suspense fallback={<div aria-hidden="true" style={{ minHeight: "100vh" }} />}>
              <Switch>
                <Route path="/" component={Portfolio} />
                <Route path="/services/:slug" component={ServiceDetail} />
                <Route path="/guwahati" component={Guwahati} />
                <Route path="/about" component={About} />
                <Route path="/privacy" component={Privacy} />
                <Route path="/payment" component={Support} />
                <Route path="/booking/return" component={BookingReturn} />
                <Route path="/admin" component={Admin} />
                <Route path="/q" component={QuotationView} />
                <Route path="/d" component={DocumentView} />
                <Route component={NotFound} />
              </Switch>
            </Suspense>
          </div>
          <Toaster position="bottom-right" />
          <Analytics />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
