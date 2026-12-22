/* biblical-atlas · visit counter (Umami), loaded only on the published domain.
   Sends a constant page title and strips query and hash so what passage, person or place is being studied is never
   sent. Honours Do Not Track and Global Privacy Control. No cookies. */
'use strict';
(() => {
  const HOST = 'biblical-atlas.geiser.cloud';
  const WEBSITE_ID = '6bd73384-068e-46b3-9c1b-3f3aa887edbe';
  const FIXED_TITLE = 'biblical-atlas';

  const dntOn = () => (
    ['1', 'yes'].includes(navigator.doNotTrack)
    || window.doNotTrack === '1'
    || navigator.msDoNotTrack === '1'
    || navigator.globalPrivacyControl === true
  );

  const stripQueryAndHash = (url) => String(url || location.pathname || '/').split('#')[0].split('?')[0] || '/';

  window.beUmamiBeforeSend = (_type, payload) => {
    if (dntOn()) return false;
    if (!payload || typeof payload !== 'object') return payload;
    return {
      ...payload,
      title: FIXED_TITLE,
      url: stripQueryAndHash(payload.url),
    };
  };

  if (location.hostname !== HOST || dntOn()) return;
  const s = document.createElement('script');
  s.src = 'https://umami.geiser.cloud/script.js';
  s.defer = true;
  Object.assign(s.dataset, {
    websiteId: WEBSITE_ID,
    domains: HOST,
    doNotTrack: 'true',
    excludeSearch: 'true',
    excludeHash: 'true',
    beforeSend: 'beUmamiBeforeSend',
  });
  document.head.appendChild(s);
})();
