import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../../config/env.js';

export type EmailTransportMode = 'resend' | 'smtp' | 'sandbox-preview';

export interface ClinicalEmailPayload {
  to: string;
  recipientName?: string | null;
  subject: string;
  eventType: string;
  bodyText: string;
  branchName?: string | null;
  referenceCode?: string | null;
}

export interface EmailDispatchResult {
  mode: EmailTransportMode;
  recipientEmail: string;
  subject: string;
  messageId: string;
  sentAt: string;
  htmlPreview: string;
}

export function getEmailTransportStatus(): { mode: EmailTransportMode; fromAddress: string } {
  if (env.RESEND_API_KEY && env.RESEND_API_KEY.trim().length > 0) {
    return { mode: 'resend', fromAddress: env.SMTP_FROM };
  }
  if (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS) {
    return { mode: 'smtp', fromAddress: env.SMTP_FROM };
  }
  return { mode: 'sandbox-preview', fromAddress: env.SMTP_FROM };
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function accentColorForEvent(eventType: string): { badgeBg: string; badgeText: string; bar: string } {
  switch (eventType) {
    case 'SCHEDULE_OVERRIDE_ALERT':
      return { badgeBg: '#fef2f2', badgeText: '#b42318', bar: '#d94826' };
    case 'LAB_REPORT_READY':
      return { badgeBg: '#ecfeff', badgeText: '#0e7490', bar: '#0e7490' };
    case 'QUEUE_CALLED':
      return { badgeBg: '#fff7ed', badgeText: '#c2410c', bar: '#ea580c' };
    case 'PAYMENT_RECEIVED':
    case 'REFUND_ISSUED':
      return { badgeBg: '#ecfdf3', badgeText: '#067647', bar: '#067647' };
    default:
      return { badgeBg: '#eef2ff', badgeText: '#3730a3', bar: '#1e3a8a' };
  }
}

export function renderClinicalEmailHtml(payload: ClinicalEmailPayload): string {
  const palette = accentColorForEvent(payload.eventType);
  const safeName = escapeHtml(payload.recipientName?.trim() || 'Patient');
  const safeSubject = escapeHtml(payload.subject);
  const safeBody = escapeHtml(payload.bodyText).replace(/\n/g, '<br/>');
  const safeEvent = escapeHtml(payload.eventType.replace(/_/g, ' '));
  const safeBranch = escapeHtml(payload.branchName?.trim() || 'CarePulse Multi-Branch Network');
  const safeRef = payload.referenceCode ? escapeHtml(payload.referenceCode) : null;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeSubject}</title>
</head>
<body style="margin:0;padding:24px;background-color:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="height:5px;background:${palette.bar};"></td>
    </tr>
    <tr>
      <td style="padding:24px 28px 16px;border-bottom:1px solid #f1f5f9;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
          <tr>
            <td style="font-size:18px;font-weight:800;letter-spacing:-0.02em;color:#0f172a;">CarePulse</td>
            <td align="right">
              <span style="display:inline-block;padding:4px 10px;border-radius:6px;background:${palette.badgeBg};color:${palette.badgeText};font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">${safeEvent}</span>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:24px 28px;">
        <p style="margin:0 0 8px;font-size:13px;color:#64748b;">Hello ${safeName},</p>
        <h1 style="margin:0 0 14px;font-size:20px;line-height:1.3;font-weight:700;color:#0f172a;">${safeSubject}</h1>
        <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#334155;">${safeBody}</p>
        ${
          safeRef
            ? `<div style="margin:0 0 20px;padding:12px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#0f172a;">Reference: <strong>${safeRef}</strong></div>`
            : ''
        }
        <p style="margin:0;font-size:12px;line-height:1.5;color:#64748b;">
          Sign in to your CarePulse portal anytime to check live queue progress, reschedule visits, or print digitally signed laboratory reports.
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding:16px 28px;background:#f8fafc;border-top:1px solid #f1f5f9;font-size:11px;color:#64748b;">
        <strong>${safeBranch}</strong> · Automated Transactional Outbox Dispatch<br/>
        Do not share sensitive passwords by email. All CarePulse clinical notifications are audit-logged.
      </td>
    </tr>
  </table>
</body>
</html>`;
}

let cachedSmtpTransport: Transporter | null = null;

function getSmtpTransport(): Transporter {
  if (!cachedSmtpTransport) {
    cachedSmtpTransport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
    });
  }
  return cachedSmtpTransport;
}

export async function sendClinicalEmail(payload: ClinicalEmailPayload): Promise<EmailDispatchResult> {
  const { mode, fromAddress } = getEmailTransportStatus();
  const html = renderClinicalEmailHtml(payload);
  const sentAt = new Date().toISOString();

  // Mode 1: Production Resend REST API
  if (mode === 'resend') {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [payload.to],
        subject: payload.subject,
        html,
        text: payload.bodyText,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`Resend email delivery failed (${res.status}): ${errText.slice(0, 180)}`);
    }

    const data = (await res.json()) as { id?: string };
    return {
      mode: 'resend',
      recipientEmail: payload.to,
      subject: payload.subject,
      messageId: data.id ?? `resend-${Date.now()}`,
      sentAt,
      htmlPreview: html,
    };
  }

  // Mode 2: Real SMTP Transport (Gmail App Password, Brevo, SES, Postmark, Mailtrap)
  if (mode === 'smtp') {
    const transporter = getSmtpTransport();
    const info = await transporter.sendMail({
      from: fromAddress,
      to: payload.to,
      subject: payload.subject,
      text: payload.bodyText,
      html,
    });

    return {
      mode: 'smtp',
      recipientEmail: payload.to,
      subject: payload.subject,
      messageId: info.messageId || `smtp-${Date.now()}`,
      sentAt,
      htmlPreview: html,
    };
  }

  // Mode 3: Built-in RFC-2822 Nodemailer JSON Transport (zero external keys needed for demo/CI)
  const previewTransporter = nodemailer.createTransport({ jsonTransport: true });
  const info = await previewTransporter.sendMail({
    from: fromAddress,
    to: payload.to,
    subject: payload.subject,
    text: payload.bodyText,
    html,
  });

  return {
    mode: 'sandbox-preview',
    recipientEmail: payload.to,
    subject: payload.subject,
    messageId: info.messageId || `<sandbox-${Date.now()}@carepulse.health>`,
    sentAt,
    htmlPreview: html,
  };
}
