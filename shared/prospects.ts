/**
 * Client acquisition ("Clients" tab): people Nikhil wants to approach. A prospect is NOT a lead — it becomes one only
 * after they reply (see api/_lib/prospects.ts). Nothing here sends anything: the owner reads, sends and marks as sent.
 */
import { SERVICE_PRICES, type ServiceSlug } from "./servicePricing.js";
import { SERVICE_INFO } from "./serviceInfo.js";

export const PROSPECT_KINDS = ["new", "past"] as const;          // new business · past client (check-in / referral)
export const PROSPECT_LANGS = ["hinglish", "hindi", "english"] as const;
export const PROSPECT_STATUSES = ["to_contact", "contacted", "replied", "won", "lost", "stop"] as const;
export const PROSPECT_ACTIONS = ["sent", "replied", "won", "lost", "stop", "to_lead"] as const;
export type ProspectKind = (typeof PROSPECT_KINDS)[number];
export type ProspectLang = (typeof PROSPECT_LANGS)[number];
export type ProspectStatus = (typeof PROSPECT_STATUSES)[number];
export type ProspectAction = (typeof PROSPECT_ACTIONS)[number];

export const PROSPECT_STATUS_LABELS: Record<ProspectStatus, string> = {
  to_contact: "Message bhejna hai", contacted: "Message gaya", replied: "Jawab aaya",
  won: "Client bana", lost: "Nahi chahiye", stop: "Dobara message nahi",
};

/** First message + 2 follow-ups (day 3 and day 7), then stop. */
export const MAX_SENDS = 3;
export const DAILY_TARGET = 10;

export interface Prospect {
  id: string;
  createdAt: string;
  updatedAt: string;
  name: string;
  phone: string;         // 10 digits or ""
  instagram: string;     // handle without @, or ""
  area: string;
  service: ServiceSlug;
  kind: ProspectKind;
  lang: ProspectLang;
  /** new: one true thing seen about the business · past: the work done for them */
  observation: string;
  status: ProspectStatus;
  sends: string[];       // IST dates (YYYY-MM-DD), one per message actually sent
  nextAt: string;        // next follow-up date, or ""
  leadId?: string;
  notes?: string;        // free note: who decides, what they said on the call
}

/** Due today: never contacted, or a follow-up date that has arrived. */
export const isProspectDue = (p: Prospect, today: string): boolean =>
  p.status === "to_contact" || (p.status === "contacted" && !!p.nextAt && p.nextAt <= today);

/** The next message for this prospect. Short, one true observation, one small question, never a price. */
export function draftMessage(p: Pick<Prospect, "name" | "service" | "kind" | "lang" | "observation" | "status" | "sends" | "area">): string {
  const n = p.name;
  const work = SERVICE_PRICES[p.service].title;
  const o = p.observation.trim().replace(/[.।\s]+$/, "");
  const pick = (hinglish: string, hindi: string, english: string) => ({ hinglish, hindi, english })[p.lang];

  if (p.status === "replied" || p.status === "won") {
    return pick(
      `${n} ji, ek chhoti madad chahiye thi. Aapki pehchaan mein kisi ko website ya video ka kaam ho to mera number de denge?`,
      `${n} जी, एक छोटी मदद चाहिए थी। आपकी पहचान में किसी को वेबसाइट या वीडियो का काम हो तो मेरा नंबर दे देंगे?`,
      `Hi ${n}, a small favour: if someone you know needs a website or video work, could you share my number?`,
    );
  }
  if (p.sends.length === 1) {
    return pick(
      `Namaste ${n} ji, bas yaad dila raha tha. Kya main 2 line ka idea bhej doon?`,
      `नमस्ते ${n} जी, बस याद दिला रहा था। क्या मैं 2 लाइन का आइडिया भेज दूँ?`,
      `Hi ${n}, just a quick reminder. Shall I send a 2-line idea?`,
    );
  }
  if (p.sends.length >= 2) {
    return pick(
      `Namaste ${n} ji, ye mera aakhri message hai taaki aapko baar-baar pareshaan na karun. Kabhi zaroorat ho to bas "Hi" bhej dena.`,
      `नमस्ते ${n} जी, यह मेरा आखिरी मैसेज है ताकि आपको बार-बार परेशान न करूँ। कभी ज़रूरत हो तो बस "Hi" भेज दीजिए।`,
      `Hi ${n}, this is my last message so I don't keep bothering you. If you ever need help, just send "Hi".`,
    );
  }
  if (p.kind === "past") {
    const done = o || work;
    return pick(
      `Namaste ${n} ji, main Nikhil. Aapke liye ${done} ka kaam kiya tha, wo theek chal raha hai? Koi chhota change chahiye to bata dena.`,
      `नमस्ते ${n} जी, मैं निखिल। आपके लिए ${done} का काम किया था, वह ठीक चल रहा है? कोई छोटा बदलाव चाहिए तो बताइए।`,
      `Hi ${n}, this is Nikhil. I worked on ${done} for you. Is it going well? Tell me if you need any small change.`,
    );
  }
  return pick(
    `Namaste ${n} ji, main Nikhil, Guwahati se. ${o}. Iske liye ek chhota sa idea hai, bhej doon?`,
    `नमस्ते ${n} जी, मैं निखिल, गुवाहाटी से। ${o}। इसके लिए एक छोटा सा आइडिया है, भेज दूँ?`,
    `Hi ${n}, I'm Nikhil from Guwahati. ${o}. I have a small idea for this. Shall I send it?`,
  );
}

const SITE = "https://www.nikhilpaharia.online";

/** The service page on the portfolio, to show work along with a message. */
export const sampleLink = (service: ServiceSlug): string => `${SITE}/services/${service}`;

/** Ready answers for the usual replies. No discounts, no guarantees; the only price is the listed starting price. */
export function replyOptions(p: Pick<Prospect, "service" | "lang">): { label: string; text: string }[] {
  const s = SERVICE_PRICES[p.service];
  const price = `₹${s.startingPrice.toLocaleString("en-IN")}${s.unit}`;
  const link = sampleLink(p.service);
  const r = (label: string, hinglish: string, hindi: string, english: string) => ({ label, text: { hinglish, hindi, english }[p.lang] });
  return [
    r("Price kitna?",
      `${s.title} ${price} se shuru hota hai. Exact quote aapki zaroorat jaan kar dunga. Aapko kya-kya chahiye?`,
      `${s.title} ${price} से शुरू होता है। सही कीमत आपकी ज़रूरत जानकर बताऊँगा। आपको क्या-क्या चाहिए?`,
      `${s.title} starts at ${price}. I will give an exact quote once I know what you need. What do you need?`),
    r("Mehenga hai",
      `Samajh sakta hoon. Aapka budget kya hai? Usmein sabse zaroori kaam pehle karne ka tareeka dekhte hain.`,
      `समझ सकता हूँ। आपका बजट क्या है? उसमें सबसे ज़रूरी काम पहले करने का तरीका देखते हैं।`,
      `I understand. What is your budget? Let's see how to do the most important part first within it.`),
    r("Kaam dikhao",
      `Zaroor. Yahan dekh sakte hain: ${link}\nAapko kis tarah ka kaam chahiye?`,
      `ज़रूर। यहाँ देख सकते हैं: ${link}\nआपको किस तरह का काम चाहिए?`,
      `Sure. You can see it here: ${link}\nWhat kind of work do you need?`),
    r("Baad mein",
      `Bilkul. Jab sahi lage, bas "Hi" bhej dena. Tab tak ye dekh lijiye: ${link}`,
      `बिल्कुल। जब सही लगे, बस "Hi" भेज दीजिए। तब तक यह देख लीजिए: ${link}`,
      `Of course. Just send "Hi" when the time is right. Meanwhile, have a look: ${link}`),
    r("Kitne din?",
      `Aam taur par ${SERVICE_INFO[p.service].delivery} lagte hain. Aapko kab tak chahiye?`,
      `आम तौर पर ${SERVICE_INFO[p.service].delivery} लगते हैं। आपको कब तक चाहिए?`,
      `It usually takes ${SERVICE_INFO[p.service].delivery}. By when do you need it?`),
    r("Advance kyun?",
      `Kaam shuru karne ke liye chhota token hota hai, baaki payment kaam ke hisaab se hissoon mein. Sab pehle likh kar dunga.`,
      `काम शुरू करने के लिए छोटा टोकन होता है, बाकी पेमेंट काम के हिसाब से हिस्सों में। सब पहले लिखकर दूँगा।`,
      `There is a small token to start, and the rest is paid in stages as the work moves. I will put it all in writing first.`),
    r("Pehle se hai",
      `Ye to achhi baat hai. Kabhi extra kaam ya backup chahiye ho to bata dijiyega.`,
      `यह तो अच्छी बात है। कभी अतिरिक्त काम या बैकअप चाहिए हो तो बताइएगा।`,
      `That's good. If you ever need extra help or a backup, just tell me.`),
    r("Bharosa kaise?",
      `Samajh sakta hoon. Mera kaam yahan dekh lijiye: ${link}\nChahein to pehle ek chhoti call kar lete hain.`,
      `समझ सकता हूँ। मेरा काम यहाँ देख लीजिए: ${link}\nचाहें तो पहले एक छोटी कॉल कर लेते हैं।`,
      `I understand. You can see my work here: ${link}\nWe can also have a short call first.`),
    r("Pata nahi / kuch aur",
      `Achha sawal hai. Main check karke aapko pakka jawab deta hoon.`,
      `अच्छा सवाल है। मैं देखकर आपको पक्का जवाब देता हूँ।`,
      `Good question. Let me check and give you a proper answer.`),
    r("Haan, batao",
      `Badhiya. 10 minute ki call kar lein? Aap kab free hain?`,
      `बढ़िया। 10 मिनट की कॉल कर लें? आप कब फ्री हैं?`,
      `Great. Can we have a 10-minute call? When are you free?`),
  ];
}

/** Words that mean "do not message me". No reply is suggested: the owner should press "Message band". */
const STOP = /\bstop\b|unsubscribe|not interested|mat (bhej|karo|karna)|(message|msg) (band|na karein)|interest(ed)? nahi|nahi chahiye|मत भेज|नहीं चाहिए/i;

/** Checked in order: the first match wins. */
const INTENTS: [RegExp, string][] = [
  [/mehe?nga|mahanga|costly|expensive|zyada (hai|lag)|budget (kam|nahi)|discount|kam (karo|kijiye)|महंगा|महँगा/i, "Mehenga hai"],
  [/advance|token|pehle paisa|payment pehle|एडवांस/i, "Advance kyun?"],
  [/price|rate|charge|kitn[ae] (ka|ke|paisa|rupa?ye|lagega)|cost|fees?\b|कीमत|कितने (का|के|रुपये)|दाम/i, "Price kitna?"],
  [/kitne din|kab tak|time lag|how long|delivery|कितने दिन|कब तक/i, "Kitne din?"],
  [/bharosa|trust|fraud|scam|guarantee|भरोसा/i, "Bharosa kaise?"],
  [/already|pehle se|koi (aur )?(hai|karta)|developer hai|editor hai|पहले से/i, "Pehle se hai"],
  [/sample|portfolio|kaam dikha|work|example|काम दिखा|सैंपल/i, "Kaam dikhao"],
  [/baad (mein|me)|later|soch|abhi nahi|बाद में|सोच/i, "Baad mein"],
  [/^\s*(haan?|yes|ok(ay)?|thik|theek|sure|batao|bhej(o| do| dijiye)|हाँ|हां|ठीक)\b|interested|call kar/i, "Haan, batao"],
];

/** Picks a ready reply for a pasted client message. Plain keyword matching: the owner reads it before sending. */
export function suggestReply(message: string, p: Pick<Prospect, "service" | "lang">): { stop: boolean; label: string; text: string } {
  const m = message.trim();
  if (STOP.test(m)) return { stop: true, label: "", text: "" };
  const label = INTENTS.find(([re]) => re.test(m))?.[1] ?? "Pata nahi / kuch aur";
  return { stop: false, ...replyOptions(p).find((o) => o.label === label)! };
}

/** What to say on a call, in order. */
export const CALL_SCRIPT = [
  "Namaste, main Nikhil. Abhi 10 minute baat kar sakte hain?",
  "Aapka business kya hai, aur customer abhi aap tak kaise pahunchte hain?",
  "Sabse badi dikkat kya hai jo aap theek karwana chahte hain?",
  "Ye kab tak chahiye?",
  "Aapne kitna budget socha hai?",
  "Theek hai, main aaj hi likh kar bhejunga ki kya banega, kitne din aur kitna paisa.",
];

/** A message still holding the "check first" placeholder must never be sent. */
export const PLACEHOLDER_RE = /\[PEHLE CHECK KARO/i;
export const hasPlaceholder = (text: string): boolean => PLACEHOLDER_RE.test(text);

/** Weekly picture of the pipeline. Counts only what the owner marked, nothing is guessed. */
export function funnel(list: Prospect[], today: string, now = Date.now()) {
  const weekAgo = new Date(now - 6 * 86_400_000 + 5.5 * 3_600_000).toISOString().slice(0, 10);
  const sent = list.reduce((n, p) => n + p.sends.length, 0);
  const sentWeek = list.reduce((n, p) => n + p.sends.filter((d) => d >= weekAgo && d <= today).length, 0);
  const contacted = list.filter((p) => p.sends.length > 0).length;
  const replied = list.filter((p) => p.sends.length > 0 && (p.status === "replied" || p.status === "won" || !!p.leadId)).length;
  const won = list.filter((p) => p.status === "won").length;
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  const todo = list.filter((p) => p.status === "to_contact").length;
  const blocked = list.filter((p) => p.status === "to_contact" && p.kind === "new" && hasPlaceholder(p.observation)).length;
  return { sent, sentWeek, contacted, replied, won, replyRate: pct(replied, contacted), winRate: pct(won, contacted), todo, blocked };
}
