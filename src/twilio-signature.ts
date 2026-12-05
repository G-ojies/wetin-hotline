// Twilio request signatures (X-Twilio-Signature), so only Twilio can start a call session.
// Without this, anyone who found the server's address could open /relay and spend the model quota.
//
// Twilio's scheme: base64( HMAC-SHA1( auth token, full URL + each POST parameter name and value,
// sorted by name ) ). The ConversationRelay WebSocket handshake is signed over its URL alone.
// Uses Web Crypto, so it runs unchanged on Node.js 20+ and Cloudflare Workers.

const enc = new TextEncoder();

export async function twilioSignature(authToken: string, url: string, params: Record<string, string> = {}): Promise<string> {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join('');
  const key = await crypto.subtle.importKey('raw', enc.encode(authToken), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
  let bin = '';
  for (const b of mac) bin += String.fromCharCode(b);
  return btoa(bin);
}

function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * True if `signature` matches any of the URL spellings Twilio may have signed. A host or proxy can
 * hand us the URL with a different scheme (http vs https, ws vs wss), so each form is tried.
 */
export async function validTwilioRequest(
  authToken: string,
  signature: string | null | undefined,
  url: string,
  params: Record<string, string> = {},
): Promise<boolean> {
  if (!authToken || !signature) return false;
  for (const u of urlVariants(url)) {
    if (sameString(await twilioSignature(authToken, u, params), signature)) return true;
  }
  return false;
}

export function urlVariants(url: string): string[] {
  const rest = url.replace(/^[a-z]+:\/\//i, '');
  return [...new Set([url, `https://${rest}`, `wss://${rest}`, `http://${rest}`, `ws://${rest}`])];
}
