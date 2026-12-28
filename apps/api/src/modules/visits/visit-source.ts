/** Sites that send people here from more than one address. */
const names: [RegExp, string][] = [
  [/^(.+\.)?google(\.[a-z]{2,3}){1,2}$|^com\.google\.android\.googlequicksearchbox$/, "google.com"],
  [/^([a-z-]+\.)?facebook\.com$/, "facebook.com"],
  [/^([a-z-]+\.)?instagram\.com$/, "instagram.com"],
  [/^t\.me$|^(.+\.)?telegram\.org$|^org\.telegram\..+$/, "telegram.org"],
  [/^t\.co$|^(.+\.)?twitter\.com$/, "x.com"],
  [/^([a-z-]+\.)?tiktok\.com$/, "tiktok.com"]
];

/** The site that someone came from, as we count it. Empty when the browser didn't say, or said something that isn't a site. */
export function toSource(from = "") {
  const site = from.toLowerCase().replace(/^www\./, "");

  if (site.length > 80 || !/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z][a-z0-9-]+$/.test(site)) {
    return "";
  }

  return names.find(([pattern]) => pattern.test(site))?.[1] ?? site;
}

/** Search engines and other programs, which say so themselves. */
export const isRobot = (browser = "") => !browser || /bot|crawl|spider|slurp|preview|headless|lighthouse|monitor|https?:|curl|python|java\//i.test(browser);
