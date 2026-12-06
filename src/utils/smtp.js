const nodemailer = require('nodemailer');

// The SMTP connection the digest and the web app's mailer (web/lib/mailer.ts)
// share, or null when EMAIL_SERVER_* isn't set. Plain SMTP: a Gmail account
// with an App Password, or any other provider, by env vars alone.
function smtpTransport() {
  const host = process.env.EMAIL_SERVER_HOST;
  const user = process.env.EMAIL_SERVER_USER;
  const pass = process.env.EMAIL_SERVER_PASSWORD;
  if (!host || !user || !pass) return null;
  const port = Number(process.env.EMAIL_SERVER_PORT || 587);
  // Bounded waits: the scrape keeps its run lock until the digest is sent.
  return nodemailer.createTransport({
    host, port, secure: port === 465, auth: { user, pass },
    connectionTimeout: 30000, greetingTimeout: 30000, socketTimeout: 60000,
  });
}

module.exports = { smtpTransport };
