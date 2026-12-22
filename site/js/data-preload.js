/* biblical-atlas · asks for the core of the data while the application is still on its way (js/data-chunks.js picks this
   same download up when it runs). Runs in <head> without defer. Low priority: the styles and the scripts go first, or the
   first paint would wait for the data. Not from file://, where the data is a script, nor with ?datos=, which names
   another file. */
'use strict';
if (location.protocol !== 'file:' && !new URLSearchParams(location.search).has('datos')) {
  const l = document.createElement('link');
  l.rel = 'preload'; l.as = 'fetch'; l.crossOrigin = 'anonymous'; l.fetchPriority = 'low'; l.href = 'data.core.json';
  document.head.appendChild(l);
}
