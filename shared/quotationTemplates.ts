import { bookStorePreset, type Quotation, type TemplateId, type TermGroup } from "./quotation.js";

export type { TemplateId };
export const TEMPLATES: { id: TemplateId; label: string }[] = [
  { id: "bookstore", label: "Online book store (e-commerce)" },
  { id: "restaurant", label: "Restaurant / hotel website + marketing" },
  { id: "business", label: "Business website" },
];

const marketingTerms: TermGroup = { heading: "Digital marketing (monthly)", points: [
  "Monthly fees are payable in advance, before each monthly service period starts.",
  "Meta/Facebook/Instagram advertising spend is not included and is paid separately by the client directly to the ad platform.",
  "Professional photography or video production, influencer fees and paid tools are excluded unless agreed in writing.",
  "Marketing performance and sales cannot be guaranteed; results depend on the offer, location, competition, content and ad budget.",
] };

export function fromTemplate(id: TemplateId, date: string, number: string): Quotation {
  const base: Quotation = { ...bookStorePreset(date, number), template: id };
  if (id === "bookstore") return base;
  if (id === "restaurant") {
    return { ...base,
      title: "Restaurant / Hotel Website & Digital Marketing",
      subtitle: "Mobile-friendly business website with monthly digital marketing",
      intro: "This quotation covers a mobile-friendly business website and monthly digital marketing services designed to improve online visibility and customer enquiries. The scope covers:",
      modules: [
        { name: "Website", details: "Professional restaurant/hotel website with Home, About, Menu/Services, Gallery, Contact and enquiry section, optimised for mobile, tablet and desktop." },
        { name: "WhatsApp / enquiry", details: "Click-to-WhatsApp button, contact details and enquiry call-to-action." },
        { name: "Basic SEO & launch", details: "Page titles, meta descriptions, image alt text and basic launch checks." },
        { name: "Social media management", details: "Content planning and up to 8 posts/creatives per month for Facebook and Instagram (monthly service)." },
        { name: "Meta Ads management", details: "Campaign setup, audience targeting, monitoring and a monthly performance summary (monthly service)." },
      ],
      items: [
        { item: "Website design & development", basis: "Home, About, Menu/Services, Gallery, Contact, enquiry", amount: 8000 },
        { item: "Mobile responsive layout", basis: "Mobile, tablet and desktop", amount: 2000 },
        { item: "WhatsApp / enquiry integration", basis: "Click-to-WhatsApp and enquiry CTA", amount: 1000 },
        { item: "Basic on-page SEO & launch setup", basis: "Titles, meta descriptions, alt text, launch checks", amount: 1000 },
      ],
      recurring: [
        { item: "Social media management", basis: "Up to 8 posts/creatives per month (Facebook, Instagram)", amount: 4000 },
        { item: "Meta Ads management", basis: "Setup, targeting, monitoring, monthly summary", amount: 4000 },
        { item: "Marketing reporting & optimisation", basis: "Monthly review and recommendations", amount: 2000 },
      ],
      commercialNote: "The one-time website fee is fixed for the scope above. Monthly services are billed separately each month. Ad spend, domain, hosting, paid tools and taxes (if applicable) are excluded unless agreed in writing.",
      milestones: [{ label: "Advance, to start work", percent: 50 }, { label: "Before final handover / launch", percent: 50 }],
      timeline: [
        { phase: "Content and requirement collection", duration: "Day 1 to 3" },
        { phase: "Design and development", duration: "Day 4 to 10" },
        { phase: "Review, launch and handover", duration: "Day 11 to 14" },
      ],
      timelineNote: "Approximately 7–14 working days after receiving the required content, images and advance payment. Marketing starts after the website is live or as agreed.",
      termGroups: [...base.termGroups, marketingTerms],
    };
  }
  return { ...base,
    title: "Business Website",
    subtitle: "Professional responsive website for your business",
    intro: "I will design, develop and launch a professional website for the client's business. The scope covers:",
    modules: [
      { name: "Website", details: "Up to 5 pages (Home, About, Services, Gallery, Contact) with a modern, mobile-first design." },
      { name: "Enquiry", details: "Contact form, click-to-WhatsApp button and Google Maps location." },
      { name: "SEO & launch", details: "Page titles, meta descriptions, image alt text, basic analytics and launch checks." },
      { name: "Delivery", details: "Deployment on client-provided domain and hosting, basic training and 15 days of free support." },
    ],
    items: [
      { item: "Website design & development", basis: "Up to 5 pages, mobile-first", amount: 4000 },
      { item: "Enquiry & WhatsApp integration", basis: "Contact form, WhatsApp button, map", amount: 1000 },
      { item: "Basic SEO & analytics", basis: "Titles, meta, alt text, analytics", amount: 1000 },
    ],
    commercialNote: "The project cost is fixed for the scope above. Domain, hosting and taxes (if applicable) are separate.",
    timeline: [
      { phase: "Content collection and design", duration: "Day 1 to 3" },
      { phase: "Development and review", duration: "Day 4 to 8" },
      { phase: "Launch and handover", duration: "Day 9 to 10" },
    ],
    timelineNote: "Indicative timeline of 7–10 working days from receipt of the advance and all required content.",
  };
}
