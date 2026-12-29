import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { app, isDatabaseReachable, loginAs } from './helpers/testContext.js';
import { escapeHtml, renderClinicalEmailHtml } from '../src/modules/notifications/email.service.js';

let dbReady = false;

beforeAll(async () => {
  dbReady = await isDatabaseReachable();
});

describe('Email Notifications & Transactional Outbox Dispatch', () => {
  it('renders branded clinical HTML email and strictly escapes XSS payloads', () => {
    const html = renderClinicalEmailHtml({
      to: 'patient@carepulse.health',
      recipientName: 'Amina <script>alert(1)</script>',
      subject: 'Lab Report Ready — Lipid Panel',
      eventType: 'LAB_REPORT_READY',
      bodyText: 'Your results are ready.\nRef <img src=x onerror=alert(2)>',
      branchName: 'Downtown Medical Center (DTN)',
      referenceCode: 'LAB-2026-0001',
    });

    expect(html).toContain('CarePulse');
    expect(html).toContain('LAB REPORT READY');
    expect(html).toContain('LAB-2026-0001');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain(escapeHtml('<script>alert(1)</script>'));
  });

  it('dispatches clinical email via outbox, stores delivery receipt & HTML preview, and blocks open-relay abuse', async () => {
    if (!dbReady) {
      throw new Error('PostgreSQL database is not reachable.');
    }

    const admin = await loginAs('admin@carepulse.health');
    const patient = await loginAs('patient@carepulse.health');

    // 1. Check transport status endpoint (must not leak secrets)
    const statusRes = await request(app)
      .get('/api/v1/notifications/email-status')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(statusRes.status).toBe(200);
    expect(['resend', 'smtp', 'sandbox-preview']).toContain(statusRes.body.data.mode);

    // 2. Non-admin cannot relay test emails to arbitrary third-party addresses
    const relayBlocked = await request(app)
      .post('/api/v1/notifications/test-email')
      .set('Authorization', `Bearer ${patient.token}`)
      .send({ recipientEmail: 'stranger@external.example' });
    expect(relayBlocked.status).toBe(403);

    // 3. Super Admin dispatches test email through Transactional Outbox
    const dispatchRes = await request(app)
      .post('/api/v1/notifications/test-email')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        recipientEmail: 'admin@carepulse.health',
        subject: 'CarePulse Live Email Dispatch Check',
        message: 'Confirming transactional HTML email generation and outbox delivery.',
      });

    expect(dispatchRes.status).toBe(201);
    expect(dispatchRes.body.data.channel).toBe('EMAIL');
    expect(dispatchRes.body.data.status).toBe('SENT');
    expect(dispatchRes.body.data.metadata?.emailDelivery?.messageId).toBeTruthy();
    expect(dispatchRes.body.data.metadata?.emailDelivery?.htmlPreview).toContain('CarePulse Live Email Dispatch Check');
  });
});
