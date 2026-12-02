import { Router } from 'express';
import { db } from '../db';
import { ApiError } from '../lib/errors';
import { sendMail } from '../lib/mailer';
import { escapeHtml, sendInBackground } from '../lib/order-emails';
import { requireEmail, requireString } from '../lib/validate';

export const contactRouter = Router();

contactRouter.post('/', async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const name = requireString(body, 'name');
  const email = requireEmail(body);
  const message = requireString(body, 'message', 10);
  if (name.length > 100 || message.length > 3000) {
    throw new ApiError(400, 'Your message is too long.');
  }

  await db.run('INSERT INTO contact_messages (name, email, message) VALUES ($1, $2, $3)', [name, email, message]);

  const inbox = process.env.CONTACT_INBOX || process.env.MAIL_FROM || process.env.SMTP_USER;
  if (inbox) {
    sendInBackground(
      sendMail(
        inbox,
        `Gather contact form: ${name}`,
        `From: ${name} <${email}>\n\n${message}`,
        `<p><strong>From:</strong> ${escapeHtml(name)} &lt;${escapeHtml(email)}&gt;</p><p>${escapeHtml(message).replace(/\n/g, '<br>')}</p>`,
      ),
    );
  }
  res.status(201).json({ message: "Thanks — we've received your message and will reply by email." });
});
