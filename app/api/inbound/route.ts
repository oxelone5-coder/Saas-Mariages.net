import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { ingestEmail, type IncomingEmail } from '@/lib/leads/ingest';

export const dynamic = 'force-dynamic';


function pick(record: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value;
    if (value && typeof value === 'object' && 'Email' in value && typeof (value as { Email: unknown }).Email === 'string') return (value as { Email: string }).Email;
  }
  return null;
}

/** Postmark (TextBody…), Mailgun/SendGrid (body-plain, sender…) ou JSON générique (from, to, text…). */
async function readEmail(request: NextRequest): Promise<IncomingEmail> {
  const type = request.headers.get('content-type') ?? '';
  const record: Record<string, unknown> = type.includes('application/json')
    ? await request.json()
    : Object.fromEntries((await request.formData()).entries());
  return {
    from: pick(record, 'From', 'from', 'sender', 'Sender'),
    to: [pick(record, 'OriginalRecipient', 'To', 'to', 'recipient'), request.nextUrl.searchParams.get('token')].filter(Boolean).join(' '),
    replyTo: pick(record, 'ReplyTo', 'replyTo', 'reply_to', 'Reply-To'),
    subject: pick(record, 'Subject', 'subject'),
    text: pick(record, 'TextBody', 'StrippedTextReply', 'text', 'body-plain', 'plain'),
    html: pick(record, 'HtmlBody', 'html', 'body-html'),
    messageId: pick(record, 'MessageID', 'messageId', 'message_id', 'Message-Id'),
  };
}

function authorized(request: NextRequest): boolean {
  const secret = process.env.INBOUND_WEBHOOK_SECRET;
  if (!secret) return false;
  const basic = request.headers.get('authorization')?.match(/^Basic (.+)$/)?.[1];
  const candidates = [
    request.headers.get('x-webhook-secret'),
    request.nextUrl.searchParams.get('secret'),
    basic ? Buffer.from(basic, 'base64').toString().split(':').slice(1).join(':') : null,
  ];
  const expected = Buffer.from(secret);
  return candidates.some((value) => value && value.length === secret.length && timingSafeEqual(Buffer.from(value), expected));
}

export async function POST(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const result = await ingestEmail(await readEmail(request));
  if (result.status === 'unknown_recipient') return NextResponse.json({ error: 'unknown_recipient' }, { status: 202 });
  if (result.status !== 'created') return NextResponse.json(result);
  // La création et `lead.created` sont déjà atomiques. Le dispatcher/outbox ou le fallback
  // historique prend le relais ; aucun traitement métier post-réponse n'est requis ici.
  return NextResponse.json({ status: 'created', leadId: result.leadId }, { status: 201 });
}
