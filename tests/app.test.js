const request = require('supertest');
process.env.NODE_ENV = 'test';
const { createApp } = require('../app');
const db = require('../models');

describe('Express app, security headers, CSRF & model graph', () => {
  const { app } = createApp({ useMemorySession: true });

  test('All Sequelize models load and expose expected tenant FKs', () => {
    const tenantModels = [
      'Lead', 'Customer', 'CallLog', 'FollowUp', 'Sale', 'Product',
      'Team', 'Note', 'AutomationRule', 'AutomationExecution',
      'EmailTemplate', 'EmailLog', 'WhatsAppTemplate', 'WhatsAppMessage',
      'Integration', 'LeadStatus', 'LeadSource',
    ];
    for (const name of tenantModels) {
      expect(db[name]).toBeDefined();
      expect(db[name].rawAttributes.organization_id).toBeDefined();
    }
    expect(db.ScheduledJobLock).toBeDefined();
    expect(db.SubscriptionPlan).toBeUndefined();
    expect(db.Subscription).toBeUndefined();
    expect(db.PaymentRecord).toBeUndefined();
  });

  test('Health endpoint returns 200 JSON with Helmet security headers', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBeDefined();
  });

  test('Login page renders cleanly with CSRF token', async () => {
    const res = await request(app).get('/auth/login');
    expect(res.status).toBe(200);
    expect(res.text).toContain('Welcome back');
    expect(res.text).toContain('name="_csrf"');
  });

  test('State-changing request without CSRF token is rejected with 403', async () => {
    const res = await request(app).post('/api/v1/leads').send({ full_name: 'Test', phone: '9999999999' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('INVALID_CSRF_TOKEN');
  });

  test('Protected API route denies unauthenticated GET with 401', async () => {
    const res = await request(app).get('/api/v1/leads');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHORIZED');
  });

  test('Protected web route redirects unauthenticated user to /auth/login', async () => {
    const res = await request(app).get('/dashboard');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/auth/login');
  });

  test('Telephony webhook rejects missing/invalid HMAC signature', async () => {
    const res = await request(app)
      .post('/api/v1/webhooks/telephony')
      .send({ organization_id: 'x', user_id: 'y', phone_number: '9999999999' });
    expect(res.status).toBe(401);
  });

  test('WhatsApp webhook verification returns 403 on wrong verify token', async () => {
    const res = await request(app).get('/api/v1/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1234');
    expect(res.status).toBe(403);
  });
});
