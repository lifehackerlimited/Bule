// Copyright © 2026 Betttech Global Ventures (BGV) Limited. All rights reserved. See LICENSE.
// The first visit: which city to start in, which money to show, whether this is an app's built-in browser,
// and the example price for someone who hasn't been quoted anything yet. No page or storage code, so
// tools/test_first.js can test it. app.js and account.js do the drawing.
//
// Nothing here asks for a location or sends anything anywhere. The phone's clock setting (its time zone) and
// its language are all that's read. Money never comes into it: nothing here reads partners, affiliates or
// featured listings, and nothing here changes a price, a range or a verdict.
const BuleFirst = (() => {
  // ---------- which city ----------
  // Each time zone lists the Bule cities in it. The first one is the guess. When there's more than one, the
  // app shows the others as a small choice ("We guessed Bangkok. Not there? Chiang Mai, Phuket"),
  // because one time zone can never say which of them the traveller is in.
  // A new city needs its zone added here, or it's never guessed: tools/test_first.js fails until it is.
  // Browsers still report some zones by an older name (Calcutta, Saigon, Katmandu), so both are listed.
  const THAILAND = ["bangkok", "chiangmai", "phuket"], VIETNAM = ["hanoi", "hochiminh", "hoian"],
    CAMBODIA = ["siemreap", "phnompenh"], LAOS = ["luangprabang"], INDIA = ["delhi", "mumbai"],
    COLOMBIA = ["cartagena", "medellin"], LOMBOK_BALI = ["lombok", "bali"]; // Lombok first: most Bule travellers are there
  const ZONES = {
    "Africa/Cairo": ["cairo"], "Africa/Casablanca": ["marrakech"], "Africa/Nairobi": ["nairobi"],
    "Africa/Dar_es_Salaam": ["zanzibar"], "Africa/Johannesburg": ["capetown"],
    "America/Lima": ["cusco"], "America/Mexico_City": ["mexicocity"], "America/Sao_Paulo": ["rio"], "America/Bogota": COLOMBIA,
    "Asia/Makassar": LOMBOK_BALI, "Asia/Ujung_Pandang": LOMBOK_BALI,
    "Asia/Bangkok": THAILAND, // Vietnam, Cambodia and Laos too on some phones: see ZONE_LANGS
    "Asia/Ho_Chi_Minh": VIETNAM, "Asia/Saigon": VIETNAM, "Asia/Phnom_Penh": CAMBODIA, "Asia/Vientiane": LAOS,
    "Asia/Kolkata": INDIA, "Asia/Calcutta": INDIA, "Asia/Kathmandu": ["kathmandu"], "Asia/Katmandu": ["kathmandu"],
    "Asia/Colombo": ["colombo"], "Asia/Kuala_Lumpur": ["kualalumpur"], "Asia/Manila": ["manila"], "Asia/Dubai": ["dubai"],
    "Asia/Shanghai": ["beijing"], "Europe/Istanbul": ["istanbul"], "Asia/Istanbul": ["istanbul"],
    "Europe/Rome": ["rome"], "Europe/Athens": ["athens"], "Europe/Lisbon": ["lisbon"], "Pacific/Fiji": ["nadi"],
  };
  // Some phones report Vietnam, Cambodia and Laos as Asia/Bangkok. There the phone's language can settle it.
  const ZONE_LANGS = { "Asia/Bangkok": { vi: VIETNAM, km: CAMBODIA, lo: LAOS } };

  const short = (l) => String(l || "").toLowerCase().split("-")[0];
  // The guess for a phone in `zone` whose languages are `langs`. `cities` is CITIES from cities.js.
  // Gives { city, choices } (choices always starts with city), or null when the zone matches no Bule city.
  function guess(zone, langs, cities) {
    const byLang = ZONE_LANGS[zone] || {};
    const lang = (langs || []).map(short).find(l => byLang[l]);
    const choices = ((lang && byLang[lang]) || ZONES[zone] || []).filter(id => cities && cities[id]);
    return choices.length ? { city: choices[0], choices } : null;
  }
  // Every city some zone can lead to, for the test that no city is left out.
  const reachable = () => [...new Set([...Object.values(ZONES), ...Object.values(ZONE_LANGS).flatMap(Object.values)].flat())];

  // ---------- which money ----------
  // "About £3.20" starts in dollars for a phone set up for the US or sitting in the Americas, in euros for a
  // eurozone phone, and in pounds otherwise. The phone's region setting wins over where it happens to be, so an
  // American in Bangkok still sees dollars. It only picks the starting point: the footer changes it in one tap.
  const EURO = ["AT", "BE", "BG", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PT", "SI", "SK"];
  const EURO_ZONES = ["Amsterdam", "Andorra", "Athens", "Berlin", "Bratislava", "Brussels", "Busingen", "Dublin", "Helsinki", "Lisbon",
    "Ljubljana", "Luxembourg", "Madrid", "Malta", "Mariehamn", "Monaco", "Paris", "Podgorica", "Riga", "Rome", "San_Marino", "Sofia",
    "Tallinn", "Vatican", "Vienna", "Vilnius", "Zagreb"].map(z => "Europe/" + z)
    .concat(["Asia/Nicosia", "Atlantic/Canary", "Atlantic/Madeira", "Atlantic/Azores", "Africa/Ceuta"]);
  function homeCurrency(langs, zone) {
    for (const l of langs || []) {
      const region = (String(l || "").split("-").slice(1).find(p => /^[A-Za-z]{2}$/.test(p)) || "").toUpperCase();
      if (region === "US") return "USD";
      if (region === "GB") return "GBP";
      if (EURO.includes(region)) return "EUR";
    }
    const z = String(zone || "");
    if (/^(America|US)\//.test(z) || z === "Pacific/Honolulu") return "USD";
    if (EURO_ZONES.includes(z)) return "EUR";
    return "GBP";
  }

  // ---------- an app's built-in browser ----------
  // Links tapped in Instagram, Facebook, TikTok and the like open inside that app, not in Safari or Chrome.
  // There a website can't be added to the home screen, Google refuses to sign anyone in, and whatever is saved
  // stays behind in that app. Gives the app's name to show ("Instagram"), "this app" for one we can't name,
  // or "" in a normal browser. The user agent is only a hint, so nothing is ever blocked because of it.
  function inApp(ua) {
    const s = String(ua || "");
    if (/Instagram/i.test(s)) return "Instagram";
    if (/FBAN|FBAV|FB_IAB|FBIOS|FB4A/.test(s)) return /Messenger|Orca/i.test(s) ? "Messenger" : "Facebook";
    if (/musical_ly|BytedanceWebview|TikTok|trill_/i.test(s)) return "TikTok";
    if (/Snapchat/i.test(s)) return "Snapchat";
    if (/\bLine\//.test(s)) return "Line";
    if (/; wv\)/.test(s)) return "this app"; // any other Android app showing a web page
    return "";
  }

  // ---------- an example price ----------
  // Someone trying Bule at home has no quote to type. One tap shows an example instead: a price well over the
  // top of the item's own range, the kind a tourist is asked for, rounded to the city's usual step.
  // It's a demonstration only. app.js marks it as an example, never counts it as a check and never shares it.
  function examplePrice(it, step) {
    const s = step > 0 ? step : 1;
    let p = Math.round((it.high * 1.8) / s) * s;
    while (p <= it.high * 1.5) p += s; // always past the "way over" line, however coarse the step
    return Math.round(p * 100) / 100;
  }

  // ---------- the first real price check ----------
  // Analytics hears "first_check" once per phone: the moment a visitor from a post or an advert first gets
  // something from Bule. `flagged` is true once it's been sent or ruled out. `earlier` counts signs that this
  // phone was already checking prices before the event existed (checks, a trip, prices added): such a phone
  // isn't new, so it's never sent for it.
  function firstCheck({ flagged, earlier }) {
    return !flagged && !(earlier > 0);
  }

  // ---------- the keypad, the number and the verdict on one phone screen ----------
  // The verdict card sits above the keypad and changes height as a price is typed. app.js scrolls the page by
  // the same amount, so the keys stay still under the thumb. But the keypad staying still is worth nothing if
  // the number being typed has gone off the top: the scroll is capped so the number stays on screen.
  // `moved` is how far the keypad moved down (minus for up). `entryTop` is where the top of the number is now,
  // measured from the top of the screen, before any scrolling. Gives how far to scroll.
  function steadyScroll(moved, entryTop) {
    if (!(moved > 0)) return moved < 0 ? moved : 0;  // scrolling back up never hides the number
    return Math.max(0, Math.min(moved, entryTop));
  }
  // On a phone the card above the keypad has to stay short. With haggling numbers on it (Offer, Settle at,
  // Walk away above) there's no room for the advice and the buttons too, so those go under the keypad.
  // `phone` is the one-column layout. Without haggling numbers everything stays in the one card.
  const adviceBelow = ({ phone, moves }) => !!phone && !!moves;

  // "Saved. Bule now works with no signal." can wait, and on a short screen it covers the bottom row of keys. So it
  // holds back until nothing has been tapped or typed for a few seconds, and never replaces an Undo on screen.
  // Gives how many milliseconds to wait: 0 means now.
  const QUIET_MS = 4000;
  const quietWait = ({ now, lastTouch, undoUntil }) => Math.max(0, (lastTouch || 0) + QUIET_MS - now, (undoUntil || 0) - now);

  return { ZONES, guess, reachable, homeCurrency, inApp, examplePrice, firstCheck, steadyScroll, adviceBelow, QUIET_MS, quietWait };
})();
if (typeof module !== "undefined") module.exports = BuleFirst;
