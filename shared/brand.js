// Wikimedia logos for all games. The files are in shared/brand/ (see its README).
// The logos are trademarks of the Wikimedia Foundation.
(function () {
  "use strict";

  // Find shared/brand/ relative to this script, so the same file works from
  // the library page and from games/<id>/, also on file:// URLs.
  let base = "shared/brand/";
  try {
    const script = document.currentScript;
    if (script && script.src) base = script.src.replace(/brand\.js(\?.*)?$/, "brand/");
  } catch (e) {
    /* No DOM (tests). Keep the default path. */
  }

  const LOGOS = {
    wikimedia: "Wikimedia",
    "wikimedia-foundation": "Wikimedia Foundation",
    meta: "Meta-Wiki",
    wikipedia: "Wikipedia",
    "wikipedia-wordmark": "Wikipedia",
    wikidata: "Wikidata",
    commons: "Wikimedia Commons",
    mediawiki: "MediaWiki",
    wikitech: "Wikitech",
    "cloud-services": "Wikimedia Cloud Services",
    toolforge: "Toolforge",
    wiktionary: "Wiktionary",
    wikibooks: "Wikibooks",
    wikiquote: "Wikiquote",
    wikisource: "Wikisource",
    wikivoyage: "Wikivoyage",
    wikiversity: "Wikiversity",
    wikispecies: "Wikispecies",
  };

  // The sister projects, in the order they appear in orbits and strips.
  const SISTERS = ["wikidata", "commons", "wiktionary", "mediawiki", "wikiquote", "wikibooks", "wikisource", "wikivoyage", "wikiversity", "wikispecies", "wikitech", "meta"];

  // Hosts whose pages the game links to as sources, mapped to a logo.
  const HOSTS = [
    [/(^|\.)wikitech\.wikimedia\.org$/, "wikitech"],
    [/(^|\.)meta\.wikimedia\.org$/, "meta"],
    [/(^|\.)commons\.wikimedia\.org$/, "commons"],
    [/(^|\.)(foundation|diff)\.wikimedia\.org$/, "wikimedia-foundation"],
    [/(^|\.)wikimedia\.org$/, "wikimedia"],
    [/(^|\.)wikimediafoundation\.org$/, "wikimedia-foundation"],
    [/(^|\.)mediawiki\.org$/, "mediawiki"],
    [/(^|\.)wikipedia\.org$/, "wikipedia"],
    [/(^|\.)wikidata\.org$/, "wikidata"],
    [/(^|\.)wiktionary\.org$/, "wiktionary"],
    [/(^|\.)toolforge\.org$/, "toolforge"],
    [/(^|\.)wmcloud\.org$/, "cloud-services"],
  ];

  function esc(text) {
    return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }

  function url(name) {
    return LOGOS[name] ? `${base}${name}.svg` : "";
  }

  // An <img> tag. Pass alt "" for a decorative logo.
  function img(name, className, alt) {
    if (!LOGOS[name]) return "";
    const altText = alt === undefined ? LOGOS[name] : alt;
    return `<img class="brand-logo ${className || ""}" src="${esc(url(name))}" alt="${esc(altText)}" ${altText ? "" : 'aria-hidden="true"'} draggable="false" decoding="async" />`;
  }

  // An SVG <image> centered on (x, y), for use inside a larger SVG.
  function svgImage(name, x, y, size, className) {
    if (!LOGOS[name]) return "";
    return `<image class="${className || ""}" href="${esc(url(name))}" x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid meet" />`;
  }

  // The logo for a source link, or null when the host is not a Wikimedia site.
  function forUrl(link) {
    const match = /^https?:\/\/([^/:?#]+)/i.exec(String(link || ""));
    if (!match) return null;
    const host = match[1].toLowerCase();
    const found = HOSTS.find(([pattern]) => pattern.test(host));
    return found ? found[1] : null;
  }

  window.LL_BRAND = { url, img, svgImage, forUrl, label: (name) => LOGOS[name] || "", names: Object.keys(LOGOS), sisters: SISTERS };
})();
