const cron = require('node-cron');
let nodemailer = null;
try {
  nodemailer = require('nodemailer');
} catch (_) {
  console.warn('[EmailAutomation] Nodemailer not available.');
}

const db = require('./db');

const ADMIN_EMAIL_LOWER = 'aniketchouhan314@gmail.com';
const MAX_REMINDERS_PER_RUN = 40;

const DEFAULT_WORKFLOWS = [
  {
    key: 'on_signup',
    name: 'Welcome Email (New Signup)',
    description: 'Triggers automatically for brand-new users after they create an account or sign up via Google.',
    triggerEvent: 'signup',
    isManual: false,
    enabled: false,
    delayMinutes: 1,
    subject: 'Welcome to WA Scheduler!',
    body: `Hi {{name}},\n\nThank you for visiting and exploring WA Scheduler! We are really glad to have you with us.\n\nIf you haven't already, feel free to connect your WhatsApp account and try scheduling your first message for free. Whenever you are ready to send more messages, attach media, or use advanced features, you can also explore our affordable Starter and Pro plans right inside the dashboard.\n\nIf you have any questions or feedback, just reply to this email — I would be happy to help.\n\nBest regards,\nAniket Chouhan\nFounder, WA Scheduler\nhttps://wascheduler.site`
  },
  {
    key: 'on_whatsapp_connect',
    name: 'WhatsApp Connected Email',
    description: 'Triggers automatically after a new user connects their WhatsApp account for the first time.',
    triggerEvent: 'whatsapp_connect',
    isManual: false,
    enabled: false,
    delayMinutes: 1,
    subject: 'Your WhatsApp is connected on WA Scheduler!',
    body: `Hi {{name}},\n\nThank you for connecting your WhatsApp account with WA Scheduler! You are all set to start scheduling your messages, reminders, and follow-ups automatically.\n\nTry scheduling your first message from your dashboard now. Whenever you need higher limits, media attachments, or recurring schedules, feel free to check out our budget-friendly plans anytime.\n\nLet me know if you need any help getting started!\n\nBest regards,\nAniket Chouhan\nFounder, WA Scheduler\nhttps://wascheduler.site`
  },
  {
    key: 'inactivity_reminder',
    name: 'Usage & Re-Engagement Reminder (2 Days/Week)',
    description: 'Sends a gentle reminder on 2 chosen days each week to users who connected/signed up but have not used WA Scheduler recently.',
    triggerEvent: 'inactivity_reminder',
    isManual: false,
    enabled: false,
    delayMinutes: 0,
    scheduleDays: [2, 5], // Tuesday & Friday
    scheduleHourIST: 11,  // 11:00 AM IST
    inactivityDays: 5,
    cooldownDays: 3,
    targetAudience: 'connected_only',
    subject: 'Your WhatsApp is waiting on WA Scheduler!',
    body: `Hi {{name}},\n\nWe noticed it has been a little while since you last used WA Scheduler.\n\nSince your account is already set up, you can log in anytime and schedule your personal or group WhatsApp messages, reminders, and polls in just a few clicks — completely automated.\n\nIf you faced any trouble connecting or scheduling, just reply to this email and I will personally help you get everything running smoothly.\n\nBest regards,\nAniket Chouhan\nFounder, WA Scheduler\nhttps://wascheduler.site`
  },
  {
    key: 'plan_starter_monthly',
    name: 'Starter Plan — Monthly Approved',
    description: 'Manual template: send after approving a customer’s Starter Monthly payment directly from Admin Panel.',
    triggerEvent: 'manual_template',
    isManual: true,
    enabled: false,
    delayMinutes: 0,
    subject: 'Your WA Scheduler Starter Plan (Monthly) is Now Active!',
    body: `Hi {{name}},\n\nThank you for your payment! Your WA Scheduler Starter Plan (Monthly) has been verified and activated on your account.\n\nYou can now schedule up to 250 WhatsApp messages per month along with images, audio, documents, and polls — all delivered automatically on your chosen time.\n\nLog in to your dashboard and enjoy seamless scheduling. If you need any help at all, just reply to this email!\n\nBest regards,\nAniket Chouhan\nFounder, WA Scheduler\nhttps://wascheduler.site`
  },
  {
    key: 'plan_starter_yearly',
    name: 'Starter Plan — Yearly Approved',
    description: 'Manual template: send after approving a customer’s Starter Yearly payment directly from Admin Panel.',
    triggerEvent: 'manual_template',
    isManual: true,
    enabled: false,
    delayMinutes: 0,
    subject: 'Your WA Scheduler Starter Plan (Yearly) is Now Active!',
    body: `Hi {{name}},\n\nThank you for upgrading with us! Your WA Scheduler Starter Plan (Yearly) has been verified and activated for the next 12 months.\n\nYou now have 250 scheduled messages every month along with media attachments, polls, and automated delivery all year round.\n\nHead over to your dashboard to start scheduling right away. Feel free to reply to this email anytime if you need assistance!\n\nBest regards,\nAniket Chouhan\nFounder, WA Scheduler\nhttps://wascheduler.site`
  },
  {
    key: 'plan_pro_monthly',
    name: 'Pro Plan — Monthly Approved',
    description: 'Manual template: send after approving a customer’s Pro Monthly payment directly from Admin Panel.',
    triggerEvent: 'manual_template',
    isManual: true,
    enabled: false,
    delayMinutes: 0,
    subject: 'Your WA Scheduler Pro Plan (Monthly) is Now Active!',
    body: `Hi {{name}},\n\nWelcome to Pro! Thank you for your payment — your WA Scheduler Pro Plan (Monthly) is now active on your account.\n\nYou now have unlimited scheduled messages, full media & audio support, group broadcasts, polls, and priority support.\n\nOpen your dashboard and start automating without limits. Reply to this email anytime if you need help!\n\nBest regards,\nAniket Chouhan\nFounder, WA Scheduler\nhttps://wascheduler.site`
  },
  {
    key: 'plan_pro_yearly',
    name: 'Pro Plan — Yearly Approved',
    description: 'Manual template: send after approving a customer’s Pro Yearly payment directly from Admin Panel.',
    triggerEvent: 'manual_template',
    isManual: true,
    enabled: false,
    delayMinutes: 0,
    subject: 'Your WA Scheduler Pro Plan (Yearly) is Now Active!',
    body: `Hi {{name}},\n\nThank you for choosing WA Scheduler Pro! Your Pro Plan (Yearly) has been verified and activated for a full 12 months.\n\nYou have full access to unlimited scheduled messages, media & audio delivery, group scheduling, polls, and priority support all year long.\n\nJump into your dashboard anytime and enjoy stress-free WhatsApp automation. Reply directly to this email whenever you need anything!\n\nBest regards,\nAniket Chouhan\nFounder, WA Scheduler\nhttps://wascheduler.site`
  }
];

let isProcessing = false;
let isCheckingReminder = false;
let lastReminderCheckMinute = -1;
let cronTask = null;

function getKolkataTimeParts(date = new Date()) {
  const istDateStr = db.getKolkataDateString(date);
  let weekday = date.getUTCDay();
  let hour = date.getUTCHours();

  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      weekday: 'short',
      hour: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(date);

    const wdMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    for (const p of parts) {
      if (p.type === 'weekday' && wdMap[p.value] !== undefined) {
        weekday = wdMap[p.value];
      } else if (p.type === 'hour') {
        const parsed = parseInt(p.value, 10);
        if (!Number.isNaN(parsed)) hour = parsed;
      }
    }
  } catch {
    // Fallback IST offset (+5:30)
    const ist = new Date(date.getTime() + 330 * 60_000);
    weekday = ist.getUTCDay();
    hour = ist.getUTCHours();
  }

  return { istDateStr, weekday, hour };
}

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

let indexMigrated = false;

async function ensureDefaultWorkflows() {
  try {
    if (!indexMigrated) {
      indexMigrated = true;
      // Migrate away from old { workflowKey, userId } unique index so weekly reminders can repeat cleanly
      await db.EmailJob.collection.dropIndex('workflowKey_1_userId_1').catch(() => {});
      await db.EmailJob.syncIndexes().catch(() => {});
    }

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
            isManual: Boolean(def.isManual),
            enabled: Boolean(def.enabled),
            delayMinutes: def.delayMinutes ?? 0,
            scheduleDays: def.scheduleDays || [2, 5],
            scheduleHourIST: def.scheduleHourIST ?? 11,
            inactivityDays: def.inactivityDays ?? 5,
            cooldownDays: def.cooldownDays ?? 3,
            targetAudience: def.targetAudience || 'connected_only',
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
 * Safely schedules a one-time automated email job (on_signup / on_whatsapp_connect) ONLY if:
 * 1. Workflow exists, is automated (!isManual), and is enabled
 * 2. User account was created on/after workflow.activeSince (never blasts existing users!)
 * 3. User has not already received/queued this workflow email (unique dedupKey protection)
 */
async function enqueueEmailForTrigger(workflowKey, { userId, email, name, accountCreatedAt }) {
  try {
    if (!userId || !email) return { queued: false, reason: 'missing_user_or_email' };
    const cleanEmail = String(email).trim().toLowerCase();
    if (!cleanEmail.includes('@') || cleanEmail === ADMIN_EMAIL_LOWER) {
      return { queued: false, reason: 'invalid_or_admin_email' };
    }

    const workflow = await db.EmailWorkflow.findOne({ key: workflowKey }).lean();
    if (!workflow || workflow.isManual || !workflow.enabled) {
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
      dedupKey: `${workflow.key}:${String(userId)}`,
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
    if (err && err.code === 11000) {
      return { queued: false, reason: 'already_sent_or_queued' };
    }
    console.error(`[EmailAutomation] Enqueue error (${workflowKey}):`, err.message);
    return { queued: false, reason: err.message };
  }
}

/**
 * Checks the weekly inactivity reminder workflow once per minute (when enabled).
 * Queues gentle reminders on configured IST days & hour for users who haven't been active recently.
 */
async function processScheduledReminderWorkflow() {
  if (isCheckingReminder) return;

  const currentMinute = Math.floor(Date.now() / 60_000);
  if (currentMinute === lastReminderCheckMinute) return;
  lastReminderCheckMinute = currentMinute;

  isCheckingReminder = true;
  try {
    const now = new Date();
    const { istDateStr, weekday, hour } = getKolkataTimeParts(now);

    const wf = await db.EmailWorkflow.findOne({ key: 'inactivity_reminder' }).lean();
    if (!wf || !wf.enabled) return;

    const allowedDays = Array.isArray(wf.scheduleDays) ? wf.scheduleDays : [2, 5];
    if (!allowedDays.includes(weekday)) return;

    const targetHour = Number(wf.scheduleHourIST ?? 11);
    if (hour < targetHour) return;

    if (wf.lastRunDateIST === istDateStr) return;

    // Atomically claim today's run so it never runs twice on the same IST date
    const claimed = await db.EmailWorkflow.findOneAndUpdate(
      {
        key: 'inactivity_reminder',
        enabled: true,
        lastRunDateIST: { $ne: istDateStr }
      },
      { $set: { lastRunDateIST: istDateStr } },
      { new: true }
    ).lean();

    if (!claimed) return;

    const inactivityDays = Math.max(1, Number(claimed.inactivityDays ?? 5));
    const cooldownDays = Math.max(1, Number(claimed.cooldownDays ?? 3));
    const inactivityCutoff = new Date(now.getTime() - inactivityDays * 86_400_000);
    const cooldownCutoff = new Date(now.getTime() - cooldownDays * 86_400_000);

    const accountFilter = {
      isLocked: { $ne: true },
      email: { $ne: ADMIN_EMAIL_LOWER },
      createdAt: { $lte: inactivityCutoff },
      $or: [
        { lastSeenAt: { $lte: inactivityCutoff } },
        { lastSeenAt: null }
      ]
    };

    if (claimed.targetAudience !== 'all_inactive') {
      accountFilter.linkedWhatsAppPhone = { $exists: true, $ne: null, $ne: '' };
    }

    const candidates = await db.AuthAccount.find(accountFilter)
      .sort({ lastSeenAt: 1 })
      .limit(120)
      .select('_id name email linkedWhatsAppPhone lastSeenAt createdAt')
      .lean();

    let queuedCount = 0;
    for (const acc of candidates) {
      if (queuedCount >= MAX_REMINDERS_PER_RUN) break;
      const uid = acc._id.toString();
      const cleanEmail = String(acc.email || '').trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@')) continue;

      // Skip if user actually scheduled/used WhatsApp messages recently
      const sessionId = `user_acc_${uid}`;
      const recentSchedule = await db.ScheduledMessage.findOne({
        sessionId,
        createdAt: { $gte: inactivityCutoff }
      }).select('_id').lean();
      if (recentSchedule) continue;

      // Skip if already reminded within cooldownDays
      const recentReminder = await db.EmailJob.findOne({
        workflowKey: 'inactivity_reminder',
        userId: uid,
        status: { $in: ['pending', 'sending', 'sent'] },
        createdAt: { $gte: cooldownCutoff }
      }).select('_id').lean();
      if (recentReminder) continue;

      const vars = { name: acc.name || 'there', email: cleanEmail };
      try {
        await db.EmailJob.create({
          workflowKey: claimed.key,
          workflowName: claimed.name,
          userId: uid,
          dedupKey: `${claimed.key}:${uid}:${istDateStr}`,
          recipientEmail: cleanEmail,
          recipientName: String(acc.name || 'there').trim() || 'there',
          subject: renderTemplate(claimed.subject, vars),
          body: renderTemplate(claimed.body, vars),
          status: 'pending',
          scheduledFor: now
        });
        queuedCount++;
      } catch (jobErr) {
        if (jobErr?.code !== 11000) {
          console.error('[EmailAutomation] Reminder queue item failed:', jobErr.message);
        }
      }
    }

    console.log(`[EmailAutomation] Weekly inactivity reminder run (${istDateStr}) queued ${queuedCount} emails.`);
  } catch (err) {
    console.error('[EmailAutomation] Weekly reminder check error:', err.message);
  } finally {
    isCheckingReminder = false;
  }
}

/**
 * Sends a manual template email immediately (NO [TEST] prefix) and records it in EmailJob logs.
 */
async function sendManualTemplateEmail({ workflowKey, workflowName, toEmail, recipientName, subject, body }) {
  const cleanEmail = String(toEmail || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid recipient email address.');
  }
  const cleanName = String(recipientName || '').trim() || 'there';
  const cleanSubject = renderTemplate(String(subject || '').trim(), { name: cleanName, email: cleanEmail });
  const cleanBody = renderTemplate(String(body || ''), { name: cleanName, email: cleanEmail });

  if (!cleanSubject || !cleanBody.trim()) {
    throw new Error('Subject and body are required.');
  }

  const now = new Date();
  try {
    const info = await sendMailRaw({
      to: cleanEmail,
      subject: cleanSubject,
      body: cleanBody
    });

    const logDoc = await db.EmailJob.create({
      workflowKey: workflowKey || 'manual_template',
      workflowName: workflowName || 'Manual Plan Email',
      userId: `manual_${cleanEmail}`,
      recipientEmail: cleanEmail,
      recipientName: cleanName,
      subject: cleanSubject,
      body: cleanBody,
      status: 'sent',
      scheduledFor: now,
      sentAt: new Date(),
      messageId: info?.messageId || null
    });

    return {
      success: true,
      messageId: info?.messageId || null,
      logId: logDoc._id.toString()
    };
  } catch (err) {
    await db.EmailJob.create({
      workflowKey: workflowKey || 'manual_template',
      workflowName: workflowName || 'Manual Plan Email',
      userId: `manual_${cleanEmail}`,
      recipientEmail: cleanEmail,
      recipientName: cleanName,
      subject: cleanSubject,
      body: cleanBody,
      status: 'failed',
      scheduledFor: now,
      error: err?.message || 'Failed to send email'
    }).catch(() => {});
    throw err;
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
  cronTask = cron.schedule('*/20 * * * * *', async () => {
    await processScheduledReminderWorkflow().catch((err) => {
      console.error('[EmailAutomation] Reminder tick error:', err.message);
    });
    await processDueEmailJobs().catch((err) => {
      console.error('[EmailAutomation] Cron tick error:', err.message);
    });
  });

  console.log('[EmailAutomation] Background email workflow processor started (every 20s, isolated from WhatsApp scheduler).');
}

module.exports = {
  getSafeSmtpStatus,
  verifySmtpConnection,
  sendMailRaw,
  sendManualTemplateEmail,
  renderTemplate,
  ensureDefaultWorkflows,
  enqueueEmailForTrigger,
  processScheduledReminderWorkflow,
  processDueEmailJobs,
  startEmailAutomation
};
