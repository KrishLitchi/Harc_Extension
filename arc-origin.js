// Arc origin helpers shared by the popup and the options page (plain script, no modules).
//
// The background worker proxies the Arc Sync panel's calls to the configured Arc origin. Local Arc
// (http://localhost, http://127.0.0.1) is covered by the manifest's host_permissions; a remote Arc
// must be https and needs the optional host permission, which Chrome only grants from a user
// gesture, so callers invoke request() first thing inside a click handler.
//
// Arc on Google Apps Script (arc/arc-gas.js, loaded first) keeps its full web app URL and needs two
// hosts: https://script.google.com/* and https://script.googleusercontent.com/* (its redirect target).
(() => {
  const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
  const gasUrl = (value) => (globalThis.ArcGas ? globalThis.ArcGas.parse(value) : null);

  /** The Arc URL to store: an Apps Script web app URL, else the origin; null when it is not http(s). */
  function normalize(value) {
    const gas = gasUrl(value);
    if (gas) return gas;
    try {
      const u = new URL(String(value || "").trim());
      return u.protocol === "http:" || u.protocol === "https:" ? u.origin : null;
    } catch (e) {
      return null;
    }
  }

  /** True when the origin is https on a non-localhost host: it needs an optional host permission. */
  function needsGrant(origin) {
    const o = normalize(origin);
    if (!o) return false;
    if (gasUrl(o)) return true;
    const u = new URL(o);
    return u.protocol === "https:" && !LOCAL_HOSTS.has(u.hostname);
  }

  /** The host-permission patterns an Arc URL needs (two for Apps Script, one otherwise). */
  function patterns(origin) {
    return gasUrl(origin) ? globalThis.ArcGas.patterns() : [normalize(origin) + "/*"];
  }

  /** The (first) host-permission pattern for an origin. */
  function pattern(origin) {
    return patterns(origin)[0];
  }

  /**
   * Ask Chrome for the origin's host permission when it needs one. Call synchronously from a user
   * gesture (before any await). Resolves true when access is in place (granted now, already
   * granted, or not needed).
   */
  function request(perms, origin) {
    if (!needsGrant(origin)) return Promise.resolve(true);
    return Promise.resolve(perms.request({ origins: patterns(origin) })).then(Boolean);
  }

  /** Whether the origin's host permission is already granted (true when none is needed). */
  function has(perms, origin) {
    if (!needsGrant(origin)) return Promise.resolve(true);
    return Promise.resolve(perms.contains({ origins: patterns(origin) })).then(Boolean);
  }

  globalThis.ArcOrigin = { normalize, needsGrant, pattern, patterns, isGas: (v) => Boolean(gasUrl(v)), request, has };
})();
