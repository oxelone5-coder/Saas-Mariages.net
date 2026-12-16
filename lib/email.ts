import 'server-only';

import nodemailer, { type Transporter } from 'nodemailer';
import { Resend } from 'resend';

// Envoi des e-mails, au nom du prestataire ; les réponses du client vont à son adresse (reply-to).
// Trois fournisseurs, par ordre de priorité :
// - Resend : une fois un nom de domaine vérifié (meilleure délivrabilité) ;
// - Gmail (gratuit, ~500 e-mails/jour) : la boîte du projet envoie via SMTP avec un mot de passe
//   d'application ; l'expéditeur affiché porte le nom du prestataire, les réponses vont chez lui ;
// - Brevo (gratuit, 300 e-mails/jour) : fonctionne sans nom de domaine. L'expéditeur EMAIL_FROM peut
//   être une adresse Gmail vérifiée dans Brevo ; Brevo la remplace alors par une adresse technique
//   conforme, mais le nom affiché et l'adresse de réponse restent ceux du prestataire.

type Provider = 'brevo' | 'resend' | 'gmail';

function provider(): Provider | null {
  if (process.env.RESEND_API_KEY && process.env.EMAIL_FROM) return 'resend';
  if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) return 'gmail';
  if (process.env.BREVO_API_KEY && process.env.EMAIL_FROM) return 'brevo';
  return null;
}

export function emailConfigured(): boolean {
  return provider() !== null;
}

function senderAddress(): string {
  const from = process.env.EMAIL_FROM || process.env.GMAIL_USER || '';
  return (from.match(/<([^>]+)>/)?.[1] ?? from).trim();
}

const safeName = (name: string) => name.replace(/["<>\r\n]/g, '').slice(0, 80);

type SendArgs = { to: string; subject: string; text: string; fromName: string; replyTo?: string | null; idempotencyKey?: string };
/**
 * `certainty` d'un échec : « failed » = le fournisseur a explicitement refusé (rien n'est parti) ;
 * « uncertain » = on ne sait pas (réseau coupé, délai dépassé, erreur serveur) : l'e-mail est peut-être parti.
 */
type SendResult = { ok: true; id: string | null } | { ok: false; error: string; certainty: 'failed' | 'uncertain' };

/** Clé d'idempotence adaptée à chaque API (caractères autorisés, 160 max). */
const safeKey = (key: string | undefined) => key?.replace(/[^A-Za-z0-9_.:-]/g, '').slice(0, 160);

async function sendWithBrevo(args: SendArgs): Promise<SendResult> {
  try {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': process.env.BREVO_API_KEY!, 'content-type': 'application/json', accept: 'application/json',
        ...(safeKey(args.idempotencyKey) ? { 'idempotency-key': safeKey(args.idempotencyKey)! } : {}),
      },
      body: JSON.stringify({
        sender: { name: safeName(args.fromName), email: senderAddress() },
        to: [{ email: args.to }],
        replyTo: args.replyTo ? { email: args.replyTo } : undefined,
        subject: args.subject.slice(0, 255),
        textContent: args.text,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await response.json().catch(() => ({}))) as { messageId?: string; message?: string };
    if (!response.ok) {
      console.error('Brevo', response.status, body.message);
      // 5xx : erreur serveur du fournisseur, l'envoi est incertain ; 4xx : refus explicite.
      return { ok: false, error: body.message ?? `HTTP ${response.status}`, certainty: response.status >= 500 ? 'uncertain' : 'failed' };
    }
    return { ok: true, id: body.messageId ?? null };
  } catch (error) {
    console.error('Brevo', error);
    return { ok: false, error: 'unreachable', certainty: 'uncertain' };
  }
}

async function sendWithResend(args: SendArgs): Promise<SendResult> {
  const resend = new Resend(process.env.RESEND_API_KEY);
  try {
    const key = safeKey(args.idempotencyKey);
    const { data, error } = await resend.emails.send({
      from: `"${safeName(args.fromName)}" <${senderAddress()}>`,
      to: [args.to],
      subject: args.subject.slice(0, 255),
      text: args.text,
      replyTo: args.replyTo ?? undefined,
    }, key ? { idempotencyKey: key } : undefined);
    if (error) {
      console.error('Resend', error.name, error.message);
      // Resend renvoie une erreur (jamais d'exception) : réseau coupé ou 5xx = incertain ; refus 4xx = certain.
      const code = (error as { statusCode?: number | null }).statusCode;
      const network = code === null || code === undefined || code >= 500 || error.name === 'application_error' && !code;
      return { ok: false, error: error.message, certainty: network ? 'uncertain' : 'failed' };
    }
    return { ok: true, id: data?.id ?? null };
  } catch (error) {
    // Exception (réseau, délai) : l'e-mail est peut-être parti.
    console.error('Resend', error instanceof Error ? error.message : error);
    return { ok: false, error: 'unreachable', certainty: 'uncertain' };
  }
}

const globalForMail = globalThis as unknown as { __gmailTransport?: Transporter };

async function sendWithGmail(args: SendArgs): Promise<SendResult> {
  globalForMail.__gmailTransport ??= nodemailer.createTransport({
    host: 'smtp.gmail.com', port: 465, secure: true,
    auth: { user: process.env.GMAIL_USER!, pass: process.env.GMAIL_APP_PASSWORD!.replace(/\s/g, '') },
  });
  try {
    // Gmail impose son adresse comme expéditeur : seul le nom affiché change.
    const info = await globalForMail.__gmailTransport.sendMail({
      from: { name: safeName(args.fromName), address: process.env.GMAIL_USER! },
      to: args.to,
      replyTo: args.replyTo ?? undefined,
      subject: args.subject.slice(0, 255),
      text: args.text,
    });
    return { ok: true, id: info.messageId ?? null };
  } catch (error) {
    console.error('Gmail SMTP', error instanceof Error ? error.message : error);
    return { ok: false, error: 'smtp_failed', certainty: 'uncertain' };
  }
}

export async function sendEmail(args: SendArgs): Promise<SendResult> {
  const chosen = provider();
  if (!chosen) return { ok: false, error: 'not_configured', certainty: 'failed' };
  if (chosen === 'gmail') return sendWithGmail(args);
  return chosen === 'brevo' ? sendWithBrevo(args) : sendWithResend(args);
}
