/** Plain facts about the owner, served by the public MCP tools. Keep in sync with the site (Contact, Projects). */
export const OWNER = {
  name: "Nikhil Paharia",
  role: "Freelance web developer, video editor and digital marketer",
  location: "Guwahati, Assam, India",
  email: "nikhilpaharia96@gmail.com",
  whatsapp: "https://wa.me/919395722454",
  phone: "+91 93957 22454",
  github: "https://github.com/nikhilpaharia96-lang",
  languages: ["English", "Hindi", "Assamese"],
  about:
    "I build websites and web apps, edit videos for clients (reels, long-form and YouTube edits, marketing videos), shoot and create cinematic films, and run digital marketing and automation for small businesses.",
} as const;

export const PROJECT_SUMMARIES = [
  { title: "StudyNova", category: "AI & EdTech", status: "Live", tech: ["React", "Node.js", "MongoDB"], timeline: "6 weeks", url: "https://theoutdoorbackpacker.com/" },
  { title: "Abodiverse", category: "PropTech / Web App", status: "Case Study", tech: ["React", "Firebase", "Tailwind"], timeline: "4 weeks", url: "https://drmap.in/" },
  { title: "Xarena", category: "Gaming / Web App", status: "In Progress", tech: ["React Native", "Node.js", "MongoDB"], timeline: "5 weeks (ongoing)", url: "https://www.apunbazar.shop/" },
  { title: "Travel Diaries", category: "Video Editing", status: "Live", tech: ["Adobe Premiere Pro", "After Effects"], timeline: "1 week shoot + edit", url: "https://trulyassamtea.com/" },
  { title: "CreatorHub", category: "Marketplace / Dashboard", status: "Case Study", tech: ["React", "Tailwind", "Chart.js"], timeline: "3 weeks", url: "https://prideofassam.shop/" },
  { title: "Gopal Krishna Tea", category: "Website", status: "Live", tech: ["React", "Tailwind", "Framer Motion"], timeline: "Ongoing", url: "https://www.gopalkrishnatea.com/" },
] as const;
