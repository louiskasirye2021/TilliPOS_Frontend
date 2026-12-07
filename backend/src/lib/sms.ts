/**
 * Where verification codes go. In dev and tests they are kept in memory and
 * printed; a real SMS or WhatsApp provider plugs in behind the same function.
 */
export interface SentMessage { to: string; text: string; code?: string; at: Date }
export const outbox: SentMessage[] = [];

export async function sendCode(to: string, code: string, purpose: 'verify_phone' | 'reset_password'): Promise<void> {
  const text = purpose === 'verify_phone'
    ? `Your Tilli code is ${code}. It expires in 10 minutes.`
    : `Your Tilli password reset code is ${code}. If you didn't ask for this, ignore it.`;
  outbox.push({ to, text, code, at: new Date() });
  if (process.env.SMS_MODE !== 'silent') console.log(`[sms] to ${to}: ${text}`);
}

export const lastCodeFor = (to: string) => [...outbox].reverse().find((m) => m.to === to)?.code;
