// Copyright © 2026 Betttech Global Ventures (BGV) Limited. All rights reserved. See LICENSE.
// Shared prices. Leave these empty and the app works on its own, with prices saved on each phone only.
// To turn sharing on, paste in your project's details from Supabase: Project Settings > API.
// The anon key is meant to be public. The database rules in supabase/schema.sql decide what it can do.
const SHARING = {
  url: "https://rpkzylmnnizvwjunpmdh.supabase.co",      // like "https://abcdefgh.supabase.co"
  anonKey: "sb_publishable_rJelk2yI9uyKD7GWyeezUw_FP0cQSwP",  // the "anon public" key
  minPrices: 10, // how many traveller prices an item needs before they replace the sample range
};

// Where "Leave a tip" goes, like "https://ko-fi.com/yourpage". Leave it empty and the tip links stay hidden.
const TIP_URL = "https://ko-fi.com/bulelife";

// Booking links shown under "Useful in [city]", and next to taxi and tour prices.
// Each url can use {city}, {country} and {country_slug} (like "sri-lanka"), filled in from the city the traveller has picked.
// Leave a url empty and that link stays hidden. They never change any prices or verdicts.
// Set up: see "Affiliate links" in BULE-GUIDE.md.
const AFFILIATES = {
  esim:     { url: "https://tp.media/r?campaign_id=541&marker=790864&p=8310&trs=586401&u=https%3A%2F%2Fwww.airalo.com%2F{country_slug}-esim", title: "Get an eSIM for {country}", line: "Data from the moment you land, with no SIM shop queue." },
  // Kiwitaxi calls the UAE "uae", and has no pages for Fiji, Nepal or Sri Lanka, so those go to its home page.
  transfer: { url: "https://tp.media/r?campaign_id=1&marker=790864&p=647&trs=586401&u=https%3A%2F%2Fkiwitaxi.com%2Fen%2F{country_slug}",
              fallback: "https://tp.media/r?campaign_id=1&marker=790864&p=647&trs=586401&u=https%3A%2F%2Fkiwitaxi.com",
              slugs: { "united-arab-emirates": "uae", "fiji": "", "nepal": "", "sri-lanka": "" }, title: "Book an airport transfer in {city}", line: "Not landed yet? Book a fixed price before you fly and skip the haggle." },
  // GetYourGuide's own page for each city (its search link ignores the search). A new city needs its page added here,
  // like lombok: "lombok-l2412" from getyourguide.com/lombok-l2412/. Until then it goes to the GetYourGuide home page.
  tours:    { url: "https://www.getyourguide.com/{place}/?partner_id=K5S0IZY",
              fallback: "https://www.getyourguide.com/?partner_id=K5S0IZY",
              places: { lombok: "lombok-l2412", bangkok: "bangkok-l169", bali: "bali-l347", cairo: "cairo-l92", marrakech: "marrakesh-l208", nairobi: "nairobi-l267", cusco: "cusco-l359", mexicocity: "mexico-city-l194", rio: "rio-de-janeiro-l9", delhi: "new-delhi-l231", hanoi: "hanoi-l205", kathmandu: "kathmandu-l101", siemreap: "siem-reap-l274", istanbul: "istanbul-l56", rome: "rome-l33", zanzibar: "zanzibar-l871", capetown: "cape-town-l103", cartagena: "cartagena-l362", colombo: "colombo-l112", kualalumpur: "kuala-lumpur-l171", manila: "manila-l235", dubai: "dubai-l173", beijing: "beijing-l186", athens: "athens-l91", lisbon: "lisbon-l42", nadi: "nadi-l2472",
                        chiangmai: "chiang-mai-l271", phuket: "phuket-l32123", hochiminh: "ho-chi-minh-city-l272", hoian: "hoi-an-l831",
                        luangprabang: "luang-prabang-l397", phnompenh: "phnom-penh-l273", mumbai: "mumbai-l201", medellin: "medellin-l1215" }, title: "Tours and trips in {city}", line: "Compare prices and reviews before you book on the street." },
};

// Bule's sister app, for planning the trip before you go. Leave it empty to hide the link.
const MTP_URL = "https://mrtravelpants.co.uk/?utm_source=bule&utm_medium=app";

// Paid featured partner listings: top of "Partners", with a photo, a longer description and a deal code,
// marked "Featured: paid listing". Off until the paid tier starts: while it's false, a row marked featured in
// data/partners.csv shows as an ordinary free listing. Featured listings never change any prices or verdicts.
const FEATURED_PARTNERS = true;
