// Arc origin helpers shared by the popup and the options page (plain script, no modules).
//
// The background worker proxies the Arc Sync panel's calls to the configured Arc origin. Local Arc
// (http://localhost, http://127.0.0.1) is covered by the manifest's host_permissions; a remote Arc
// must be https and needs the optional host permission, which Chrome only grants from a user
// gesture, so callers invoke request() first thing inside a click handler.
(() => {
  const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

  /** The origin of a configured Arc URL, or null when it is not http(s). */
  function normalize(value) {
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
    const u = new URL(o);
    return u.protocol === "https:" && !LOCAL_HOSTS.has(u.hostname);
  }

  /** The host-permission pattern for an origin. */
  function pattern(origin) {
    return normalize(origin) + "/*";
  }

  /**
   * Ask Chrome for the origin's host permission when it needs one. Call synchronously from a user
   * gesture (before any await). Resolves true when access is in place (granted now, already
   * granted, or not needed).
   */
  function request(perms, origin) {
    if (!needsGrant(origin)) return Promise.resolve(true);
    return Promise.resolve(perms.request({ origins: [pattern(origin)] })).then(Boolean);
  }

  /** Whether the origin's host permission is already granted (true when none is needed). */
  function has(perms, origin) {
    if (!needsGrant(origin)) return Promise.resolve(true);
    return Promise.resolve(perms.contains({ origins: [pattern(origin)] })).then(Boolean);
  }

  globalThis.ArcOrigin = { normalize, needsGrant, pattern, request, has };
})();
