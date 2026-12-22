export interface Branding {
  brand: string;
  support: string;
  siteUrl: string;
}

export interface Mail {
  to: string;
  subject: string;
  html: string;
  text: string;
  fromName: string;
  replyTo: string;
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function layout(b: Branding, to: string, subject: string, lines: string[], code?: string): Mail {
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;border:1px solid #e8e5dc;border-radius:16px;overflow:hidden">
<div style="background:#111116;color:#fed65b;padding:18px 24px;font:bold 20px Georgia,serif">${escape(b.brand)}</div>
<div style="padding:24px;color:#111116;font-size:14px;line-height:1.6">${lines.map((l) => `<p>${escape(l)}</p>`).join('')}
${code ? `<p style="font:bold 32px monospace;letter-spacing:8px;text-align:center;background:#fdfaf0;border-radius:12px;padding:14px">${code}</p>` : ''}
<p style="color:#62626e;font-size:12px">Need help? Write to ${escape(b.support)}</p></div></div>`;
  const text = [...lines, ...(code ? [`Code: ${code}`] : []), `Need help? Write to ${b.support}`].join('\n\n');
  return { to, subject, html, text, fromName: b.brand, replyTo: b.support };
}

const CODE_NOTE = 'It works for 10 minutes. If you did not ask for it, ignore this email. Never share this code.';

export const signupCodeMail = (b: Branding, to: string, code: string) =>
  layout(b, to, `${code} is your ${b.brand} sign-up code`, ['Use this code to finish creating your account.', CODE_NOTE], code);

export const resetCodeMail = (b: Branding, to: string, code: string) =>
  layout(b, to, `${code} is your ${b.brand} password reset code`, ['Use this code to set a new password.', CODE_NOTE], code);

export const alreadyRegisteredMail = (b: Branding, to: string) =>
  layout(b, to, `You already have a ${b.brand} account`, [
    'Someone (hopefully you) tried to sign up with this email, but an account already exists.',
    `To get in, log in or use "Forgot password" at ${b.siteUrl}/login`,
  ]);

export const useGrMail = (b: Branding, to: string) =>
  layout(b, to, `Sign up to ${b.brand} with your GR number`, [
    'This email belongs to a university record, so a guest account is not needed.',
    `Sign up with your 6-digit GR number at ${b.siteUrl}/signup`,
  ]);
