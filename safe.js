// Copyright © 2026 Betttech Global Ventures (BGV) Limited. All rights reserved. See LICENSE.
// Three small safety nets, loaded first on every page, with no page code, so tools/test_safe.js can test them.
//
// 1. BuleSafe.store: the phone's storage, but it never throws. Some phones block site storage (Safari with
//    "Block All Cookies") and any phone's storage can be full. Reading or writing then throws, which used to stop
//    the whole app. Here a failed write is kept in memory instead, so the app carries on until the page is closed.
//
// 2. BuleSafe.cleanUrl: the page's address, made safe to send to analytics. After Google sign-in or an email
//    link, the address carries sign-in tokens after the #, and a scout's link carries their code. None of that
//    may ever reach Google Analytics or PostHog. Campaign tags (utm_...) and the city are kept.
//
// 3. Campaign tags and the phone's first visit: cleanTag, readTags, startVisit, firstTouchBodies and carryTags.
//    A link in a post or an advert says where it was shown (utm_source, utm_medium, utm_campaign, utm_content).
//    These read the tags whatever shape an ad platform sends them in, make the phone's random ID, and keep the
//    first tags a phone ever arrived with. tags.js and account.js use them. They hold nothing about the person.
const BuleSafe = (() => {
  // `backend` returns the real storage. It's a function because even touching localStorage can throw.
  function makeStore(backend) {
    const memory = {}; // only what couldn't be written, so it's always newer than what storage holds
    return {
      get(key) {
        if (key in memory) return memory[key];
        try { return backend().getItem(key); } catch { return null; }
      },
      set(key, value) {
        try { backend().setItem(key, value); delete memory[key]; }
        catch { memory[key] = String(value); }
      },
      remove(key) {
        delete memory[key];
        try { backend().removeItem(key); } catch {}
      },
    };
  }

  // Parts of an address that can sign someone in or name them. Anything after the # always goes.
  const SECRET = /^(access_token|refresh_token|provider_token|provider_refresh_token|token|token_hash|code|email)$/i;
  const plain = (s) => { try { return decodeURIComponent(s.replace(/\+/g, " ")); } catch { return s; } };
  function cleanUrl(href) {
    const noHash = String(href == null ? "" : href).split("#")[0];
    const q = noHash.indexOf("?");
    if (q < 0) return noHash;
    const kept = noHash.slice(q + 1).split("&").filter((pair) => {
      if (!pair) return false;
      const eq = pair.indexOf("=");
      const name = plain(eq < 0 ? pair : pair.slice(0, eq)), value = plain(eq < 0 ? "" : pair.slice(eq + 1));
      return !SECRET.test(name) && !value.includes("@"); // an @ means an email address, whatever it's called
    });
    return noHash.slice(0, q) + (kept.length ? "?" + kept.join("&") : "");
  }

  // For PostHog's before_send: every address in an event goes through cleanUrl before it leaves the phone.
  // PostHog adds the page's address to each event itself, and to the person's first-visit details.
  function cleanEvent(ev) {
    if (!ev) return ev;
    for (const bag of [ev.properties, ev.$set, ev.$set_once]) {
      if (!bag) continue;
      for (const k of Object.keys(bag)) if (typeof bag[k] === "string" && /^https?:\/\//i.test(bag[k])) bag[k] = cleanUrl(bag[k]);
    }
    return ev;
  }

  // ---------- campaign tags ----------
  // The four tags Bule keeps. utm_content tells two adverts in one campaign apart.
  const TAG_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content"];
  // What the database accepts for a tag (supabase/utm-first-visit.sql): anything else is refused with the whole row.
  const tagOk = (v) => typeof v === "string" && /^[A-Za-z0-9_.-]{1,40}$/.test(v);

  // One tag, made safe to keep. Ad platforms send campaign names as people typed them, like "Bali Jan: Reel 1",
  // which used to be thrown away. Now spaces and punctuation become dashes ("Bali-Jan-Reel-1"), accents are
  // dropped, and it's cut to 40 characters, so it always fits the database's rule.
  // A placeholder the platform never filled in, like Meta's {{campaign.name}}, says nothing, so it's dropped whole.
  // `lower` is for the source and medium, which reports match exactly ("meta", "paid"): "Meta" must count too.
  function cleanTag(raw, lower) {
    let v = String(raw == null ? "" : raw).trim();
    if (/[{}]/.test(v)) return "";
    try { v = v.normalize("NFKD").replace(/[\u0300-\u036f]/g, ""); } catch {}
    v = v.replace(/[^A-Za-z0-9_.-]+/g, "-").replace(/-{2,}/g, "-").slice(0, 40).replace(/^[-.]+|[-.]+$/g, "");
    return lower ? v.toLowerCase() : v;
  }

  // The tags in an address's query, like "?utm_source=meta&utm_campaign=bali-jan", cleaned. Empty ones are left out.
  function readTags(search) {
    const tags = {};
    let params;
    try { params = new URLSearchParams(String(search == null ? "" : search)); } catch { return tags; }
    for (const k of TAG_KEYS) {
      const v = cleanTag(params.get(k), k === "utm_source" || k === "utm_medium");
      if (tagOk(v)) tags[k] = v;
    }
    return tags;
  }

  const DEVICE = "bule.device.v1", UTM = "bule.utm.v1";
  function newId() {
    return crypto.randomUUID ? crypto.randomUUID()
      : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
  }

  // Run once, at the top of the app's page, before any analytics starts. It makes the phone's random ID if
  // there isn't one, so the very first visit is counted under the same ID as every later one. A phone with no
  // ID is on its first visit, and only then are the tags it arrived with kept: the first post or advert wins,
  // and a later one never replaces it. Both happen here, together, because "no ID yet" is how a first visit
  // is known: make the ID anywhere earlier and no phone's tags would ever be kept.
  // Returns { device, first, tags (this visit's), firstTags (the ones kept) }.
  function startVisit(store, search, makeId) {
    let device = store.get(DEVICE);
    const first = !device, tags = readTags(search);
    if (first) {
      device = (makeId || newId)();
      store.set(DEVICE, device);
      if (!store.get(UTM) && Object.keys(tags).length) store.set(UTM, JSON.stringify(tags));
    }
    let firstTags = {};
    try { firstTags = JSON.parse(store.get(UTM)) || {}; } catch {}
    return { device, first, tags, firstTags };
  }

  // What to send the database for a phone's first tags, in the order to try. Usually one row. When there's a
  // utm_content, a second row without it follows: until supabase/utm-content-and-funnel.sql has been run the
  // table has no such column and refuses the first, and the other three tags mustn't be lost with it.
  // Nothing to send gives an empty list.
  function firstTouchBodies(device, tags) {
    const body = { device_id: device };
    for (const k of TAG_KEYS) if (tags && tagOk(tags[k])) body[k] = tags[k];
    if (Object.keys(body).length === 1) return [];
    if (!body.utm_content) return [body];
    const { utm_content, ...rest } = body;
    return Object.keys(rest).length > 1 ? [body, rest] : [body];
  }

  // A link on a price page, carrying the tags the visitor arrived with instead of its own. Someone who came
  // from an advert, read a price page and then opened the app still counts for that advert. With no tags
  // to carry, the link is left exactly as it was.
  function carryTags(href, tags) {
    const keys = TAG_KEYS.filter((k) => tags && tagOk(tags[k]));
    if (!keys.length) return href;
    const [rest, hash] = String(href).split("#");
    const q = rest.indexOf("?");
    const params = new URLSearchParams(q < 0 ? "" : rest.slice(q + 1));
    [...params.keys()].filter((k) => k.startsWith("utm_")).forEach((k) => params.delete(k));
    for (const k of keys) params.set(k, tags[k]);
    return (q < 0 ? rest : rest.slice(0, q)) + "?" + params.toString() + (hash ? "#" + hash : "");
  }

  return { makeStore, store: makeStore(() => localStorage), cleanUrl, cleanEvent,
           TAG_KEYS, tagOk, cleanTag, readTags, startVisit, firstTouchBodies, carryTags };
})();
if (typeof module !== "undefined") module.exports = BuleSafe;
