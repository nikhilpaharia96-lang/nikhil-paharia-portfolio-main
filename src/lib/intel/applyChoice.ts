import { setConsent as setClarityConsent } from "@/lib/analytics";
import { notifyVisit } from "@/lib/visitNotify";
import { setIntelConsent } from "./index";

/** One place that applies a privacy choice: the first-party tracker, mirrored to the existing Clarity consent. */
export async function applyPrivacyChoice(c: { analytics: boolean; personalization: boolean; location: boolean }, src: "banner" | "center" = "banner") {
  const location = c.analytics && c.location;
  setClarityConsent(c.analytics ? "granted" : "denied");
  if (c.analytics) notifyVisit();
  await setIntelConsent({ analytics: c.analytics, personalization: c.personalization, location, src });
}
