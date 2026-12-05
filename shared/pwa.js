// Make the library and the games one installable app.
// Every page loads this file. It registers the service worker at the site root
// (sw.js), and keeps the browser's install prompt so pages can show an
// "Install app" button: LL_PWA.canInstall(), LL_PWA.install(), LL_PWA.onChange(fn).
// Service workers need http(s), so this does nothing on file:// pages.
(function () {
  "use strict";

  const listeners = [];
  let prompt = null;
  let installed = false;

  // The site root, found from this script's own URL: <root>/shared/pwa.js.
  let root = "";
  try {
    const script = document.currentScript;
    if (script && script.src) root = script.src.replace(/shared\/pwa\.js(\?.*)?$/, "");
  } catch (e) {
    /* No DOM (tests). */
  }

  function notify() {
    listeners.forEach((fn) => {
      try {
        fn();
      } catch (e) {
        /* A page's handler failed; keep going. */
      }
    });
  }

  const api = {
    canInstall: () => !!prompt,
    isInstalled: () => installed,
    install() {
      if (!prompt) return;
      const event = prompt;
      prompt = null;
      event.prompt();
      notify();
    },
    onChange(fn) {
      listeners.push(fn);
    },
  };
  window.LL_PWA = api;

  try {
    installed = typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches;
  } catch (e) {
    installed = false;
  }

  if (root && /^https?:/.test(root) && typeof navigator !== "undefined" && navigator.serviceWorker) {
    navigator.serviceWorker.register(`${root}sw.js`, { scope: root }).catch(() => {
      /* Offline play is optional. */
    });
  }

  if (typeof window.addEventListener === "function") {
    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      prompt = event;
      notify();
    });
    window.addEventListener("appinstalled", () => {
      prompt = null;
      installed = true;
      notify();
    });
  }
})();
