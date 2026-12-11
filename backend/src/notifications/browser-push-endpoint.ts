const pushHosts = new Set([
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
]);

export function isBrowserPushEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:'
      && !url.username && !url.password && !url.port && !url.hash
      && url.pathname !== '/'
      && (pushHosts.has(url.hostname) || url.hostname.endsWith('.notify.windows.com'));
  } catch {
    return false;
  }
}
