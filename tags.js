// Copyright © 2026 Betttech Global Ventures (BGV) Limited. All rights reserved. See LICENSE.
// Analytics for every Bule page, in one file, so the app, the price pages and the scout form can't drift apart.
// Loaded straight after safe.js, like <script src="tags.js" data-page="app"></script>.
// data-page is "app", "prices" or "scout".
//
// What it promises, and the privacy texts say the same:
// * No cookies. Google Analytics is told before anything else that storage is denied (consent mode), so it
//   sets none and only gets cookieless counts. PostHog keeps nothing on the phone either.
// * Nothing is loaded or sent when "Send usage counts" is unticked in Privacy.
// * Every address goes through BuleSafe.cleanUrl first, so a sign-in token or scout code never leaves the phone.
// * Only the app makes the phone's random ID. A price page uses it if it's already there, and never makes one.
// * No advertising pixel. Nothing here is used to show anyone adverts.
(() => {
  const GA = "G-DRYF42HMZE";
  const me = document.currentScript, kind = (me && me.getAttribute("data-page")) || "app";
  const off = BuleSafe.store.get("bule.usage.off") === "yes";

  // The phone's ID and the tags it arrived with, worked out before any analytics starts (see safe.js).
  // account.js reads the result from BuleSafe.visit.
  const visit = kind === "app" ? BuleSafe.startVisit(BuleSafe.store, location.search)
    : { device: BuleSafe.store.get("bule.device.v1"), first: false, tags: BuleSafe.readTags(location.search), firstTags: {} };
  BuleSafe.visit = visit;

  // ---------- Google Analytics, without cookies ----------
  window.dataLayer = window.dataLayer || [];
  const ga = function () { dataLayer.push(arguments); };
  if (off) window["ga-disable-" + GA] = true;
  // Must come before "config": with storage denied from the start, Google's script never writes a cookie.
  ga("consent", "default", { analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
  ga("js", new Date());
  // The address as it arrived, because account.js tidies the utm_ tags out of it before Google's script loads.
  // Never the part after the #, or a token, code or email in it (see safe.js).
  ga("config", GA, { page_location: BuleSafe.cleanUrl(location.href), allow_google_signals: false, allow_ad_personalization_signals: false });
  // Every page calls gtag("event", name, details). The same named events go to PostHog, when it's on.
  window.gtag = function () {
    ga.apply(this, arguments);
    if (arguments[0] === "event" && window.posthog && posthog.capture) posthog.capture(arguments[1], arguments[2] || {});
  };
  if (!off) {
    const s = document.createElement("script");
    s.async = true; s.src = "https://www.googletagmanager.com/gtag/js?id=" + GA;
    document.head.appendChild(s);
  }

  // ---------- PostHog (EU), without cookies ----------
  // It keeps nothing on the phone, and counts under Bule's own random phone ID when there is one.
  // The scout form doesn't use it.
  if (!off && kind !== "scout") {
    !function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="init capture register register_once register_for_session unregister opt_out_capturing has_opted_out_capturing opt_in_capturing reset isFeatureEnabled getFeatureFlag identify alias set_config".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);
    posthog.init("phc_vHxPBKr9iaKeUaeGTABLjJtrGdUstAm78RdgayT6NJpi", {
      api_host: "https://eu.i.posthog.com",
      persistence: "memory",              // no cookie, nothing stored
      autocapture: false,                 // only named events: never anything typed, like a price
      disable_session_recording: true,
      capture_pageview: true,
      person_profiles: "identified_only",
      before_send: BuleSafe.cleanEvent,   // sign-in tokens in the address never leave the phone (see safe.js)
      // The first visit is counted under the same ID as every later one, because the ID was made just above.
      bootstrap: visit.device ? { distinctID: visit.device } : undefined
    });
    // PostHog's script loads later, after account.js has tidied the tags out of the address, so it's told
    // them here: this visit's tags, and the first ones this phone ever arrived with (first_utm_...).
    const about = { site: "bule", page: kind, first_visit: visit.first ? "yes" : "no" };
    for (const k of BuleSafe.TAG_KEYS) {
      if (visit.tags[k]) about[k] = visit.tags[k];
      if (BuleSafe.tagOk(visit.firstTags[k])) about["first_" + k] = visit.firstTags[k];
    }
    posthog.register(about);
  }

  // ---------- price pages ----------
  // Someone who arrived with tags keeps them on every link, into the app and to other price pages.
  // A tap on "Check your price in Bule" is counted, with the city and item from the page's own address.
  if (kind === "prices") document.addEventListener("DOMContentLoaded", () => {
    if (Object.keys(visit.tags).length) document.querySelectorAll('a[href^="/"]').forEach((a) => {
      a.setAttribute("href", BuleSafe.carryTags(a.getAttribute("href"), visit.tags));
    });
    document.addEventListener("click", (e) => {
      const a = e.target.closest && e.target.closest("a.cta");
      if (!a) return;
      const parts = location.pathname.split("/").filter(Boolean); // prices, city, item
      gtag("event", "prices_open_app", { city_id: parts[1] || "", item_id: parts[2] || "" });
    });
  });
})();
