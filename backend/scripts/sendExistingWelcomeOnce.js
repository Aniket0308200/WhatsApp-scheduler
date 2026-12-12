/**
 * One-time safe script to send the saved `on_signup` Welcome Email
 * to existing registered users who have NOT received it yet.
 *
 * Default mode = DRY RUN (prints exact send/skip lists, sends NOTHING).
 * Pass `--send` only after verifying the dry-run output:
 *   node backend/scripts/sendExistingWelcomeOnce.js
 *   node backend/scripts/sendExistingWelcomeOnce.js --send
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const mongoose = require('mongoose');
const db = require('../db');
const emailAutomation = require('../emailAutomation');

const ADMIN_EMAIL_LOWER = 'aniketchouhan314@gmail.com';
const EXCLUDED_TEST_PATTERN = /\b(pinki|pinkee)\b|pinki\s*chouhan/i;
const SEND_GAP_MS = 1500;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isExcludedTestAccount(acc) {
  const name = String(acc?.name || '');
  const email = String(acc?.email || '');
  return EXCLUDED_TEST_PATTERN.test(name) || /pinki|pinkee/i.test(email);
}

async function waitForMongo() {
  if (mongoose.connection.readyState === 1) return;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('MongoDB connection timed out')), 15000);
    mongoose.connection.once('connected', () => {
      clearTimeout(timer);
      resolve();
    });
    mongoose.connection.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function main() {
  const isSendMode = process.argv.includes('--send');
  console.log('\n==================================================');
  console.log(isSendMode ? '  MODE: LIVE SEND (--send)' : '  MODE: DRY RUN (Preview Only — No Emails Sent)');
  console.log('==================================================\n');

  await waitForMongo();
  await emailAutomation.ensureDefaultWorkflows();

  const workflow = await db.EmailWorkflow.findOne({ key: 'on_signup' }).lean();
  if (!workflow) {
    throw new Error('`on_signup` workflow template not found in MongoDB.');
  }

  console.log(`Template Subject : ${workflow.subject}`);
  console.log(`Body Preview     : ${String(workflow.body || '').split('\n').slice(0, 3).join(' ')}...\n`);

  const accounts = await db.AuthAccount.find().sort({ createdAt: 1 }).lean();
  const existingJobs = await db.EmailJob.find({
    workflowKey: 'on_signup',
    status: { $in: ['pending', 'sending', 'sent'] }
  })
    .select('userId recipientEmail')
    .lean();

  const alreadySentIds = new Set(existingJobs.map((j) => String(j.userId)));
  const alreadySentEmails = new Set(
    existingJobs.map((j) => String(j.recipientEmail || '').trim().toLowerCase())
  );

  const toSend = [];
  const skipped = [];

  for (const acc of accounts) {
    const uid = acc._id.toString();
    const cleanEmail = String(acc.email || '').trim().toLowerCase();
    const cleanName = String(acc.name || '').trim() || 'there';

    if (!cleanEmail || !cleanEmail.includes('@')) {
      skipped.push({ name: cleanName, email: cleanEmail || '(none)', reason: 'Invalid email' });
      continue;
    }
    if (cleanEmail === ADMIN_EMAIL_LOWER) {
      skipped.push({ name: cleanName, email: cleanEmail, reason: 'Admin email' });
      continue;
    }
    if (isExcludedTestAccount(acc)) {
      skipped.push({ name: cleanName, email: cleanEmail, reason: 'Excluded test account (Pinki/Pinkee)' });
      continue;
    }
    if (acc.isLocked) {
      skipped.push({ name: cleanName, email: cleanEmail, reason: 'Locked account' });
      continue;
    }
    if (alreadySentIds.has(uid) || alreadySentEmails.has(cleanEmail)) {
      skipped.push({ name: cleanName, email: cleanEmail, reason: 'Already sent/queued' });
      continue;
    }

    toSend.push({
      userId: uid,
      name: cleanName,
      email: cleanEmail
    });
  }

  console.log(`WILL SEND TO (${toSend.length} users):`);
  toSend.forEach((u, idx) => {
    console.log(`  ${String(idx + 1).padStart(2, ' ')}. ${u.name} <${u.email}>`);
  });

  console.log(`\nSKIPPED (${skipped.length} accounts):`);
  skipped.forEach((s, idx) => {
    console.log(`  ${String(idx + 1).padStart(2, ' ')}. ${s.name} <${s.email}> — [${s.reason}]`);
  });

  if (!isSendMode) {
    console.log('\nDry run complete. No emails were sent.');
    console.log('Verify the list above, then run with --send to dispatch:');
    console.log('  node backend/scripts/sendExistingWelcomeOnce.js --send\n');
    return;
  }

  if (toSend.length === 0) {
    console.log('\nNo eligible users left to send. Exiting cleanly.\n');
    return;
  }

  const smtp = emailAutomation.getSafeSmtpStatus();
  if (!smtp.configured) {
    throw new Error('SMTP credentials (EMAIL_SMTP_USER / EMAIL_SMTP_PASS) are not configured in .env.');
  }

  console.log(`\nSending ${toSend.length} welcome emails via ${smtp.fromAddress}...\n`);

  let sentCount = 0;
  let failedCount = 0;

  for (let i = 0; i < toSend.length; i++) {
    const user = toSend[i];
    const vars = { name: user.name, email: user.email };
    const subject = emailAutomation.renderTemplate(workflow.subject, vars);
    const body = emailAutomation.renderTemplate(workflow.body, vars);
    const now = new Date();

    try {
      const info = await emailAutomation.sendMailRaw({
        to: user.email,
        subject,
        body
      });

      await db.EmailJob.create({
        workflowKey: workflow.key,
        workflowName: workflow.name,
        userId: user.userId,
        dedupKey: `${workflow.key}:${user.userId}`,
        recipientEmail: user.email,
        recipientName: user.name,
        subject,
        body,
        status: 'sent',
        scheduledFor: now,
        sentAt: new Date(),
        messageId: info?.messageId || null
      });

      sentCount++;
      console.log(`  [${i + 1}/${toSend.length}] ✓ Sent to ${user.email} (${user.name})`);
    } catch (err) {
      failedCount++;
      console.error(`  [${i + 1}/${toSend.length}] ✕ Failed for ${user.email}: ${err.message}`);

      await db.EmailJob.create({
        workflowKey: workflow.key,
        workflowName: workflow.name,
        userId: user.userId,
        recipientEmail: user.email,
        recipientName: user.name,
        subject,
        body,
        status: 'failed',
        scheduledFor: now,
        error: err.message
      }).catch(() => {});
    }

    if (i < toSend.length - 1) {
      await sleep(SEND_GAP_MS);
    }
  }

  console.log(`\nFinished: ${sentCount} sent, ${failedCount} failed.\n`);
}

main()
  .catch((err) => {
    console.error('\n[Error]', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await mongoose.disconnect();
    } catch (_) {}
  });
