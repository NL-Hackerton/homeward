/** Whether a message says that only part of a named place was covered. */
const PART = /\b(up to|as far as|until|between|half ?way|half (of )?|part of|partly|only the|lower|upper|(north|south|east|west)ern? (side|end|half|bank)|hasta|entre|mitad|parte)\b|까지|사이|절반|일부|쪽만|まで|間|半分|一部/i;
export const coversPart = (text: string) => PART.test(text);

/** Shorter names inside a phrase, most likely first: "Mist Trail trailhead near Vernal Fall" gives "Vernal Fall", then "Mist Trail". */
export function shorterNames(phrase: string): string[] {
  const parts = phrase.split(/,|\b(?:near|by|at|on|in|off|past|behind|below|above|next to|close to|cerca de|junto a|en)\b|근처|부근|옆|앞|付近|近く|の/i).map((s) => s.trim()).filter((s) => s.length > 1);
  const found = parts.length > 1 ? parts.reverse() : [];
  const plain = phrase.replace(/\b(the|trail ?head|parking( lot| area)?|car park|area|entrance|visitor cent(er|re))\b/gi, " ").replace(/\s+/g, " ").trim();
  return [...new Set([...found, plain])].filter((s) => s.length > 1 && s !== phrase).slice(0, 3);
}
