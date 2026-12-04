// End-of-call text message: the sections the caller heard, so they can show them to an officer,
// a landlord or a lawyer. Sent with Twilio's Messages REST API; off unless SMS_FROM and credentials are set.
import { getSection } from './corpus.js';
import { spokenLabel } from './citations.js';

const SID = process.env.TWILIO_ACCOUNT_SID || '';
const TOKEN = process.env.TWILIO_AUTH_TOKEN || '';
const FROM = process.env.SMS_FROM || '';

export const smsEnabled = () => Boolean(SID && TOKEN && FROM);

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Plain-text summary, kept short enough for 2-3 SMS segments. */
export function buildSummary(cited: string[]): string | null {
  const lines = cited
    .map((id) => getSection(id))
    .filter((s): s is NonNullable<typeof s> => Boolean(s))
    .slice(0, 4)
    .map((s) => `- ${cap(spokenLabel(s.id))}: ${s.title}`);
  if (!lines.length) return null;
  return [
    'Wetin: the laws from your call',
    ...lines,
    'Free legal help: Legal Aid Council of Nigeria. This is information, not legal advice.',
  ].join('\n');
}

/** Only numbers that look like real E.164 phone numbers get a text. */
export function textableNumber(n: string | undefined): n is string {
  return Boolean(n && /^\+\d{8,15}$/.test(n));
}

export async function sendSummary(to: string, cited: string[], log: (e: string, d?: unknown) => void): Promise<void> {
  const body = buildSummary(cited);
  if (!body || !smsEnabled() || !textableNumber(to)) return;
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${SID}/Messages.json`, {
      method: 'POST',
      headers: {
        authorization: 'Basic ' + Buffer.from(`${SID}:${TOKEN}`).toString('base64'),
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ To: to, From: FROM, Body: body }),
      signal: AbortSignal.timeout(10_000),
    });
    log('sms', { status: res.status, sections: cited.length });
  } catch (err) {
    log('sms_error', String(err));
  }
}
