const { createApp } = require('../app');

let cachedApp = null;

function getApp() {
  if (!cachedApp) {
    const { app } = createApp();
    cachedApp = app;
  }
  return cachedApp;
}

module.exports = (req, res) => {
  if (!process.env.DATABASE_URL && !process.env.DB_HOST) {
    if (req.url === '/api/v1/health') {
      return res.status(200).json({ success: true, status: 'ok', database: 'not_configured' });
    }
    return res.status(503).send(
      '<!doctype html><html><body style="font-family:system-ui;padding:40px;max-width:640px;margin:auto">' +
      '<h2>INSURVEXA — Database Not Configured</h2>' +
      '<p>Please add <code>DATABASE_URL</code> (Neon / Supabase / Render PostgreSQL), <code>SESSION_SECRET</code>, and <code>ENCRYPTION_KEY</code> in your <strong>Vercel Project Settings &rarr; Environment Variables</strong>, then redeploy.</p>' +
      '</body></html>'
    );
  }

  try {
    return getApp()(req, res);
  } catch (err) {
    console.error('Vercel handler init error:', err);
    return res.status(500).send(
      '<!doctype html><html><body style="font-family:system-ui;padding:40px;max-width:640px;margin:auto">' +
      '<h2>INSURVEXA — Startup Error</h2>' +
      '<pre style="background:#f1f5f9;padding:12px;border-radius:8px;overflow:auto">' +
      String(err && err.message ? err.message : err) +
      '</pre></body></html>'
    );
  }
};
