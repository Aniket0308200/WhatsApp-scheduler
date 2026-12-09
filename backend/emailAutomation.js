const cron = require('node-cron');
let nodemailer = null;
try {
  nodemailer = require('nodemailer');
} catch (_) {
  console.warn('[EmailAutomation] Nodemailer not available.');
}

const db = require('./db');

const DEFAULT_WORKFLOWS = [
  {
    key: 'on_signup',
    name: 'Welcome Email (New Signup)',
    description: 'Triggers automatically for brand-new users after they create an account or sign up via Google.',
    triggerEvent: 'signup',
    enabled: false,
    delayMinutes: 1,
    subject: 'Welcome to WA Scheduler, {{name}}!',
    body: `Hi {{name}},\n\nThank you for joining WA Scheduler!\n\nYou can now connect your WhatsApp in a few seconds and start scheduling personal or group messages, polls, and media automatically.\n\nIf you need any help getting started, just reply to this email — we are always happy to help.\n\nBest regards,\nWA Scheduler Support`
  },
  {
    key: 'on_whatsapp_connect',
    name: 'WhatsApp Connected Email',
    description: 'Triggers automatically after a new user connects their WhatsApp account for the first time.',
    triggerEvent: 'whatsapp_connect',
    enabled: false,
    delayMinutes: 1,
    subject: 'Your WhatsApp is connected on WA Scheduler!',
    body: `Hi {{name}},\n\nGreat news — your WhatsApp is now connected to WA Scheduler!\n\nHere is what you can try next:\n1. Pick a contact or WhatsApp group\n2. Type your message (or attach image/audio/poll)\n3. Choose date & time and click Schedule\n\nNeed any assistance? Just reply to this email anytime.\n\nBest regards,\nWA Scheduler Support`
  }
];

let isProcessing = false;
let cronTask = null;

function getSmtpConfig() {
  const user = String(process.env.EMAIL_SMTP_USER || process.env.SMTP_USER || '').trim();
  const pass = String(process.env.EMAIL_SMTP_PASS || process.env.SMTP_PASS || '').trim();
  const host = String(process.env.EMAIL_SMTP_HOST || process.env.SMTP_HOST || 'smtp.zoho.in').trim();
  const port = Number(process.env.EMAIL_SMTP_PORT || process.env.SMTP_PORT || 465);
  const secureEnv = process.env.EMAIL_SMTP_SECURE ?? process.env.SMTP_SECURE;
  const secure = secureEnv !== undefined ? String(secureEnv).toLowerCase() === 'true' : port === 465;
  const fromName = String(process.env.EMAIL_FROM_NAME || 'WA Scheduler Support').trim();
  const fromAddress = String(process.env.EMAIL_FROM_ADDRESS || user || '').trim();

  return {
    configured: Boolean(nodemailer && user && pass && host),
    hasNodemailer: Boolean(nodemailer),
    host,
    port,
    secure,
    user,
    pass,
    fromName,
    fromAddress
  };
}

function getSafeSmtpStatus() {
  const cfg = getSmtpConfig();
  return {
    configured: cfg.configured,
    hasNodemailer: cfg.hasNodemailer,
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    user: cfg.user ? cfg.user : null,
    fromName: cfg.fromName,
    fromAddress: cfg.fromAddress ? cfg.fromAddress : null
  };
}

function createTransporter(cfg = getSmtpConfig()) {
  if (!nodemailer) {
    throw new Error('Nodemailer package is not installed.');
  }
  if (!cfg.user || !cfg.pass) {
    throw new Error('SMTP credentials (EMAIL_SMTP_USER / EMAIL_SMTP_PASS) are not configured in .env.');
  }
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: {
      user: cfg.user,
      pass: cfg.pass
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000
  });
}

function renderTemplate(template, vars = {}) {
  const name = String(vars.name || 'there').trim() || 'there';
  const email = String(vars.email || '').trim();
  return String(template || '')
    .replace(/\{\{\s*name\s*\}\}/gi, name)
    .replace(/\{\{\s*email\s*\}\}/gi, email);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function textToCleanHtml(text) {
  const escaped = escapeHtml(text);
  const paragraphs = escaped
    .split(/\n{2,}/)
    .map(p => `<p style="margin:0 0 14px 0;line-height:1.6;">${p.replace(/\n/g, '<br/>')}</p>`)
    .join('');
  return `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;color:#1e293b;max-width:600px;margin:0 auto;padding:20px 16px;">
      ${paragraphs}
    </div>
  `.trim();
}

async function ensureDefaultWorkflows() {
  try {
    const now = new Date();
    for (const def of DEFAULT_WORKFLOWS) {
      await db.EmailWorkflow.updateOne(
        { key: def.key },
        {
          $setOnInsert: {
            key: def.key,
            name: def.name,
            description: def.description,
            triggerEvent: def.triggerEvent,
            enabled: def.enabled,
            delayMinutes: def.delayMinutes,
            subject: def.subject,
            body: def.body,
            activeSince: now,
            updatedAt: now
          }
        },
        { upsert: true }
      );
    }
  } catch (err) {
    console.error('[EmailAutomation] Failed to seed default workflows:', err.message);
  }
}

async function sendMailRaw({ to, subject, body }) {
  const cfg = getSmtpConfig();
  const transporter = createTransporter(cfg);
  const cleanFromName = cfg.fromName.replace(/"/g, '');
  const info = await transporter.sendMail({
    from: `"${cleanFromName}" <${cfg.fromAddress}>`,
    to,
    replyTo: cfg.fromAddress,
    subject,
    text: body,
    html: textToCleanHtml(body)
  });
  return info;
}

async function verifySmtpConnection() {
  const cfg = getSmtpConfig();
  const transporter = createTransporter(cfg);
  await transporter.verify();
  return getSafeSmtpStatus();
}

/**
 * Safely schedules an automated email job ONLY if:
 * 1. Workflow exists & is enabled
 * 2. User account was created on/after workflow.activeSince (never blasts existing users!)
 * 3. User has not already received/queued this workflow email (unique index protection)
 */
async function enqueueEmailForTrigger(workflowKey, { userId, email, name, accountCreatedAt }) {
  try {
    if (!userId || !email) return { queued: false, reason: 'missing_user_or_email' };
    const cleanEmail = String(email).trim().toLowerCase();
    if (!cleanEmail.includes('@')) return { queued: false, reason: 'invalid_email' };

    const workflow = await db.EmailWorkflow.findOne({ key: workflowKey }).lean();
    if (!workflow || !workflow.enabled) {
      return { queued: false, reason: 'workflow_disabled' };
    }

    // Strict cutoff guard: never send to pre-existing users
    if (workflow.activeSince) {
      const cutoff = new Date(workflow.activeSince).getTime();
      const created = accountCreatedAt ? new Date(accountCreatedAt).getTime() : Date.now();
      if (created < cutoff) {
        return { queued: false, reason: 'existing_user_before_cutoff' };
      }
    }

    const delayMin = Math.max(0, Number(workflow.delayMinutes ?? 1));
    const scheduledFor = new Date(Date.now() + delayMin * 60_000);
    const vars = { name: name || 'there', email: cleanEmail };

    const job = await db.EmailJob.create({
      workflowKey: workflow.key,
      workflowName: workflow.name,
      userId: String(userId),
      recipientEmail: cleanEmail,
      recipientName: String(name || 'there').trim() || 'there',
      subject: renderTemplate(workflow.subject, vars),
      body: renderTemplate(workflow.body, vars),
      status: 'pending',
      scheduledFor
    });

    console.log(`[EmailAutomation] Queued "${workflow.key}" for ${cleanEmail} (due in ${delayMin}m)`);
    return { queued: true, jobId: job._id.toString() };
  } catch (err) {
    // 11000 = duplicate (workflowKey + userId) -> already sent/queued, safely ignore
    if (err && err.code === 11000) {
      return { queued: false, reason: 'already_sent_or_queued' };
    }
    console.error(`[EmailAutomation] Enqueue error (${workflowKey}):`, err.message);
    return { queued: false, reason: err.message };
  }
}

async function processDueEmailJobs() {
  if (isProcessing) return;
  isProcessing = true;

  try {
    const now = new Date();
    for (let i = 0; i < 10; i++) {
      const job = await db.EmailJob.findOneAndUpdate(
        { status: 'pending', scheduledFor: { $lte: now } },
        { $set: { status: 'sending' } },
        { sort: { scheduledFor: 1 }, new: true }
      );

      if (!job) break;

      try {
        // Re-check if workflow is still enabled when due time arrives
        const wf = await db.EmailWorkflow.findOne({ key: job.workflowKey }).lean();
        if (wf && !wf.enabled) {
          await db.EmailJob.updateOne(
            { _id: job._id },
            { $set: { status: 'cancelled', error: 'Workflow paused before send time' } }
          );
          continue;
        }

        const info = await sendMailRaw({
          to: job.recipientEmail,
          subject: job.subject,
          body: job.body
        });

        await db.EmailJob.updateOne(
          { _id: job._id },
          {
            $set: {
              status: 'sent',
              sentAt: new Date(),
              messageId: info?.messageId || null,
              error: null
            }
          }
        );
        console.log(`[EmailAutomation] Sent "${job.workflowKey}" to ${job.recipientEmail} (msgId=${info?.messageId || 'ok'})`);
      } catch (sendErr) {
        await db.EmailJob.updateOne(
          { _id: job._id },
          {
            $set: {
              status: 'failed',
              error: sendErr?.message || 'Failed to send email'
            }
          }
        );
        console.error(`[EmailAutomation] Failed "${job.workflowKey}" for ${job.recipientEmail}:`, sendErr?.message);
      }
    }
  } catch (err) {
    console.error('[EmailAutomation] Processor tick error:', err.message);
  } finally {
    isProcessing = false;
  }
}

function startEmailAutomation() {
  ensureDefaultWorkflows().catch(() => {});

  if (cronTask) return;
  cronTask = cron.schedule('*/20 * * * * *', () => {
    processDueEmailJobs().catch((err) => {
      console.error('[EmailAutomation] Cron tick error:', err.message);
    });
  });

  console.log('[EmailAutomation] Background email workflow processor started (every 20s, isolated from WhatsApp scheduler).');
}

module.exports = {
  getSafeSmtpStatus,
  verifySmtpConnection,
  sendMailRaw,
  renderTemplate,
  ensureDefaultWorkflows,
  enqueueEmailForTrigger,
  processDueEmailJobs,
  startEmailAutomation
};
