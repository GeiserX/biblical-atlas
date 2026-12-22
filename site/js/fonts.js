/* biblical-atlas · the letters of the site (kit/fonts.css, 197 KB on the landing page) come after the data: until then the
   text is read in a system letter of the same width (kit/tokens.css). A later visit has them in the service worker, so
   they go first. window.atlasFonts.add() is called by base.js; .ready settles when they are there. */
'use strict';
{
  let done;
  const ready = new Promise((ok) => { done = ok; });
  let asked = false;
  const add = () => {
    if (asked) return;
    asked = true;
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = 'kit/fonts.css';
    l.onload = () => Promise.all(['400 16px Inter', '500 16px "EB Garamond"'].map((f) => document.fonts.load(f))).then(done, done);
    document.head.appendChild(l);
  };
  window.atlasFonts = { add, ready };
  if (navigator.serviceWorker?.controller) add();
}
