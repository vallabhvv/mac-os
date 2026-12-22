/** True inside the macOS app (WKWebView reports "MacIntel" on every Mac). */
export const isMacOS = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || '');
