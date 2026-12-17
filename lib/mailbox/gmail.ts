import 'server-only';

import { ImapFlow } from 'imapflow';
import { simpleParser, type AddressObject } from 'mailparser';
import { ingestEmail, tokenFromRecipients } from '@/lib/leads/ingest';

// Réception gratuite sans nom de domaine : une boîte Gmail du projet reçoit les demandes de tous
// les espaces sur des adresses « boite+<jeton>@gmail.com ». Cette relève (IMAP, mot de passe
// d'application Google) lit les messages non lus de ces adresses et les transforme en demandes.
// Les autres e-mails de la boîte (contact, support) ne sont ni lus ni modifiés.

export function gmailConfigured(): boolean {
  return Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
}

const addressesOf = (value: AddressObject | AddressObject[] | undefined) =>
  (Array.isArray(value) ? value : value ? [value] : []).map((entry) => entry.text).join(' ');

const MAX_PER_RUN = 50;
const LOOKBACK_DAYS = 7;

export async function pollGmailInbox(): Promise<{ checked: number; created: number; attached: number; duplicates: number; ignored: number }> {
  const stats = { checked: 0, created: 0, attached: 0, duplicates: 0, ignored: 0 };
  if (!gmailConfigured()) return stats;

  const client = new ImapFlow({
    host: 'imap.gmail.com', port: 993, secure: true, logger: false,
    auth: { user: process.env.GMAIL_USER!, pass: process.env.GMAIL_APP_PASSWORD!.replace(/\s/g, '') },
  });
  await client.connect();
  const lock = await client.getMailboxLock('INBOX');
  try {
    const since = new Date(Date.now() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
    const found = await client.search({ seen: false, since }, { uid: true });
    const uids = (found || []).slice(-200);

    // Premier passage léger (enveloppe + en-têtes de destination) pour repérer les adresses « +jeton ».
    const candidates: number[] = [];
    for await (const message of client.fetch(uids, { uid: true, envelope: true, headers: ['delivered-to', 'x-original-to'] }, { uid: true })) {
      const recipients = [
        ...(message.envelope?.to ?? []).map((entry) => entry.address ?? ''),
        ...(message.envelope?.cc ?? []).map((entry) => entry.address ?? ''),
        message.headers?.toString() ?? '',
      ].join(' ');
      if (tokenFromRecipients(recipients.replace(/[<>,]/g, ' '))) candidates.push(message.uid);
    }

    for (const uid of candidates.slice(0, MAX_PER_RUN)) {
      stats.checked++;
      const message = await client.fetchOne(String(uid), { source: true }, { uid: true });
      if (!message || !message.source) continue;
      const parsed = await simpleParser(message.source);
      const headerRecipients = parsed.headerLines
        .filter((line) => ['delivered-to', 'x-original-to', 'envelope-to'].includes(line.key))
        .map((line) => line.line.split(':').slice(1).join(':'))
        .join(' ');
      const result = await ingestEmail({
        from: parsed.from?.text ?? null,
        replyTo: parsed.replyTo?.text ?? null,
        subject: parsed.subject ?? null,
        text: parsed.text ?? null,
        html: typeof parsed.html === 'string' ? parsed.html : null,
        messageId: parsed.messageId ?? null,
        to: `${addressesOf(parsed.to)} ${addressesOf(parsed.cc)} ${headerRecipients}`.replace(/[<>,]/g, ' '),
      });
      if (result.status === 'created') {
        stats.created++;
      } else if (result.status === 'attached') stats.attached++;
      else if (result.status === 'duplicate') stats.duplicates++;
      else stats.ignored++;
      // Marqué comme lu seulement une fois traité : en cas d'erreur, il sera repris au prochain passage.
      await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true });
    }
  } finally {
    lock.release();
    await client.logout().catch(() => undefined);
  }
  return stats;
}

/** Vérifie les identifiants Gmail (utilisé par l'assistant de configuration et la page Automatisations). */
export async function testGmailLogin(): Promise<boolean> {
  if (!gmailConfigured()) return false;
  const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, logger: false, auth: { user: process.env.GMAIL_USER!, pass: process.env.GMAIL_APP_PASSWORD!.replace(/\s/g, '') } });
  try { await client.connect(); await client.logout(); return true; } catch { return false; }
}
