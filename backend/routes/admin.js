const express = require('express');
const router = express.Router();
const db = require('../db');
const emailAutomation = require('../emailAutomation');

// ─── Super Admin Credentials ────────────────────────────────────────────────
const ADMIN_NAME = 'Aniket Chouhan';
const ADMIN_EMAIL = 'aniketchouhan314@gmail.com';
const ADMIN_PASS = '(ac0308)';

/**
 * Middleware: Verify Admin Session
 */
function requireAdminAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || req.headers['x-admin-token'];
    let token = '';
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.split(' ')[1];
    } else if (authHeader) {
      token = authHeader;
    }

    if (!token) {
      return res.status(401).json({ error: 'Admin session required.' });
    }

    const decryptedStr = db.decrypt(token);
    const decrypted = JSON.parse(decryptedStr);

    if (
      !decrypted ||
      decrypted.role !== 'admin' ||
      String(decrypted.email || '').toLowerCase() !== ADMIN_EMAIL.toLowerCase()
    ) {
      return res.status(401).json({ error: 'Unauthorized or expired admin session.' });
    }

    req.admin = decrypted;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid admin credentials or token.' });
  }
}

/**
 * POST /api/admin/login
 * Validates admin name, email, and password.
 */
router.post('/login', (req, res) => {
  try {
    const { name, email, password } = req.body || {};

    const inputName = String(name || '').trim().toLowerCase();
    const inputEmail = String(email || '').trim().toLowerCase();
    const inputPass = String(password || '');

    if (!inputName || !inputEmail || !inputPass) {
      return res.status(400).json({ error: 'Name, email, and password are all required.' });
    }

    const isNameMatch = inputName === ADMIN_NAME.toLowerCase();
    const isEmailMatch = inputEmail === ADMIN_EMAIL.toLowerCase();
    const isPassMatch = inputPass === ADMIN_PASS || inputPass === 'ac0308';

    if (!isNameMatch || !isEmailMatch || !isPassMatch) {
      return res.status(401).json({ error: 'Invalid admin credentials. Access denied.' });
    }

    // Generate secure admin token
    const token = db.encrypt(JSON.stringify({
      role: 'admin',
      name: ADMIN_NAME,
      email: ADMIN_EMAIL,
      timestamp: Date.now()
    }));

    return res.json({
      success: true,
      admin: {
        name: ADMIN_NAME,
        email: ADMIN_EMAIL
      },
      token
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/admin/me
 * Checks if current admin session is valid.
 */
router.get('/me', requireAdminAuth, (req, res) => {
  return res.json({
    success: true,
    admin: {
      name: req.admin.name || ADMIN_NAME,
      email: req.admin.email || ADMIN_EMAIL
    }
  });
});

/**
 * GET /api/admin/stats
 * Overview dashboard metrics (Users count, online now, plan distribution, locked accounts)
 */
router.get('/stats', requireAdminAuth, async (req, res) => {
  try {
    const users = await db.getAllUsersForAdmin();

    let onlineCount = 0;
    let freeCount = 0;
    let starterCount = 0;
    let proCount = 0;
    let lockedCount = 0;

    for (const u of users) {
      if (u.isOnline) onlineCount++;
      if (u.isLocked) lockedCount++;
      if (u.plan === 'pro') proCount++;
      else if (u.plan === 'starter') starterCount++;
      else freeCount++;
    }

    const pendingSubs = await db.SubscriptionRequest.countDocuments({ status: 'pending' });

    return res.json({
      success: true,
      stats: {
        totalUsers: users.length,
        onlineUsers: onlineCount,
        lockedUsers: lockedCount,
        pendingSubscriptions: pendingSubs,
        plans: {
          free: freeCount,
          starter: starterCount,
          pro: proCount
        }
      }
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/admin/users
 * Returns list of all visitors & users.
 * STRICT PRIVACY GUARANTEE: Does NOT return messages, captions, or contact phonebooks.
 */
router.get('/users', requireAdminAuth, async (req, res) => {
  try {
    const users = await db.getAllUsersForAdmin();
    return res.json({
      success: true,
      count: users.length,
      users
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/admin/users/:id/activity
 * Overview of schedules (counts, status, schedule times) with ZERO message text leakage.
 */
router.get('/users/:id/activity', requireAdminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const activity = await db.getUserActivityOverviewForAdmin(id);
    return res.json({
      success: true,
      activity
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/admin/users/:id/plan
 * Unlocks or changes user plan (free, starter, pro) with 1 click.
 */
router.post('/users/:id/plan', requireAdminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const { plan, billingCycle } = req.body || {};

    if (!plan || !['free', 'starter', 'pro'].includes(plan)) {
      return res.status(400).json({ error: 'Valid plan required: free, starter, or pro.' });
    }

    const updated = await db.updateUserPlanByAdmin(id, plan, billingCycle || 'monthly');
    return res.json({
      success: true,
      message: `Plan successfully set to ${plan.toUpperCase()} (${(billingCycle || 'monthly').toUpperCase()})`,
      user: updated
    });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

/**
 * POST /api/admin/users/:id/lock
 * Locks (suspends) or unlocks (restores) a user account.
 */
router.post('/users/:id/lock', requireAdminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const { isLocked } = req.body || {};

    const updated = await db.updateUserLockByAdmin(id, Boolean(isLocked));
    return res.json({
      success: true,
      message: isLocked ? 'Account has been locked.' : 'Account has been unlocked.',
      user: updated
    });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

/**
 * GET /api/admin/subscriptions
 * Fetches UPI subscription requests for manual verification
 */
router.get('/subscriptions', requireAdminAuth, async (req, res) => {
  try {
    const status = req.query.status || null;
    const requests = await db.getAllSubscriptionRequests(status);
    return res.json({
      success: true,
      requests
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/admin/subscriptions/:id/approve
 */
router.post('/subscriptions/:id/approve', requireAdminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const { adminNotes } = req.body || {};
    const approved = await db.approveSubscriptionRequest(id, adminNotes);
    return res.json({
      success: true,
      message: `Plan ${approved.plan.toUpperCase()} activated for ${approved.email}!`,
      request: approved
    });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

/**
 * POST /api/admin/subscriptions/:id/reject
 */
router.post('/subscriptions/:id/reject', requireAdminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const { adminNotes } = req.body || {};
    const rejected = await db.rejectSubscriptionRequest(id, adminNotes);
    return res.json({
      success: true,
      message: `Subscription request rejected.`,
      request: rejected
    });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

/**
 * DELETE /api/admin/subscriptions/:id
 * Permanently deletes a subscription request from the database to save space.
 */
router.delete('/subscriptions/:id', requireAdminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const deleted = await db.SubscriptionRequest.findByIdAndDelete(id);
    if (!deleted) {
      return res.status(404).json({ error: 'Subscription request not found.' });
    }
    return res.json({
      success: true,
      message: 'Subscription request permanently deleted from database.'
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/admin/feedbacks
 * Fetches all in-app feedback and support queries from users
 */
router.get('/feedbacks', requireAdminAuth, async (req, res) => {
  try {
    const feedbacks = await db.Feedback.find().sort({ createdAt: -1 }).lean();
    return res.json({
      success: true,
      count: feedbacks.length,
      feedbacks
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/admin/feedbacks/:id/reply
 * Admin replies to a user's feedback or support query.
 * Appends to adminReplies thread so consecutive replies are supported like a chatbox.
 */
router.post('/feedbacks/:id/reply', requireAdminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const { reply } = req.body || {};
    if (reply === undefined || reply === null) {
      return res.status(400).json({ error: 'Reply text is required.' });
    }

    const cleanReply = String(reply).trim();
    if (!cleanReply) {
      return res.status(400).json({ error: 'Reply message cannot be empty.' });
    }

    const feedback = await db.Feedback.findById(id);
    if (!feedback) {
      return res.status(404).json({ error: 'Feedback message not found.' });
    }

    if (!Array.isArray(feedback.adminReplies)) {
      feedback.adminReplies = [];
    }

    // Append new reply to thread
    feedback.adminReplies.push({
      text: cleanReply,
      createdAt: new Date()
    });

    feedback.adminReply = cleanReply; // Latest reply for backward compatibility
    feedback.isReplied = true;
    await feedback.save();

    return res.json({
      success: true,
      message: 'Private reply saved and dispatched to user support view.',
      feedback
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

/**
 * PUT /api/admin/feedbacks/:id/reply/:replyIndex
 * Edit an existing admin reply in the thread.
 */
router.put('/feedbacks/:id/reply/:replyIndex', requireAdminAuth, async (req, res) => {
  try {
    const { id, replyIndex } = req.params;
    const { reply } = req.body || {};
    const cleanReply = String(reply || '').trim();
    if (!cleanReply) {
      return res.status(400).json({ error: 'Reply text cannot be empty.' });
    }

    const feedback = await db.Feedback.findById(id);
    if (!feedback) {
      return res.status(404).json({ error: 'Feedback message not found.' });
    }

    const idx = parseInt(replyIndex, 10);
    if (Array.isArray(feedback.adminReplies) && feedback.adminReplies[idx]) {
      feedback.adminReplies[idx].text = cleanReply;
      feedback.adminReply = feedback.adminReplies[feedback.adminReplies.length - 1].text;
    } else {
      feedback.adminReply = cleanReply;
      if (!Array.isArray(feedback.adminReplies)) feedback.adminReplies = [];
      feedback.adminReplies.push({ text: cleanReply, createdAt: new Date() });
    }

    await feedback.save();
    return res.json({
      success: true,
      message: 'Reply updated successfully.',
      feedback
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

/**
 * DELETE /api/admin/feedbacks/:id/reply/:replyIndex
 * Delete a specific admin reply from the thread.
 */
router.delete('/feedbacks/:id/reply/:replyIndex', requireAdminAuth, async (req, res) => {
  try {
    const { id, replyIndex } = req.params;
    const feedback = await db.Feedback.findById(id);
    if (!feedback) {
      return res.status(404).json({ error: 'Feedback message not found.' });
    }

    const idx = parseInt(replyIndex, 10);
    if (Array.isArray(feedback.adminReplies) && feedback.adminReplies[idx]) {
      feedback.adminReplies.splice(idx, 1);
      feedback.adminReply = feedback.adminReplies.length > 0
        ? feedback.adminReplies[feedback.adminReplies.length - 1].text
        : '';
    } else {
      feedback.adminReply = '';
    }

    // If no replies left, keep isReplied state unless manually toggled or reset if no replies
    if ((!feedback.adminReplies || feedback.adminReplies.length === 0) && !feedback.adminReply) {
      feedback.isReplied = false;
    }

    await feedback.save();
    return res.json({
      success: true,
      message: 'Reply deleted successfully.',
      feedback
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/admin/feedbacks/:id/toggle-replied
 * Marks a feedback inquiry as Replied / Resolved or toggles it.
 */
router.post('/feedbacks/:id/toggle-replied', requireAdminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const { isReplied } = req.body || {};

    const feedback = await db.Feedback.findById(id);
    if (!feedback) {
      return res.status(404).json({ error: 'Feedback message not found.' });
    }

    if (isReplied !== undefined) {
      feedback.isReplied = Boolean(isReplied);
    } else {
      // Toggle current state
      const currentResolved = Boolean(feedback.isReplied || feedback.adminReply || (feedback.adminReplies && feedback.adminReplies.length > 0));
      feedback.isReplied = !currentResolved;
    }

    await feedback.save();

    return res.json({
      success: true,
      message: feedback.isReplied ? 'Marked as replied!' : 'Marked as awaiting reply!',
      feedback
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

/**
 * DELETE /api/admin/feedbacks/:id
 * Permanently deletes a feedback/support query to maintain database hygiene.
 */
router.delete('/feedbacks/:id', requireAdminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const deleted = await db.Feedback.findByIdAndDelete(id);
    if (!deleted) {
      return res.status(404).json({ error: 'Feedback message not found.' });
    }
    return res.json({
      success: true,
      message: 'Feedback inquiry permanently deleted.'
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/admin/analytics
 * Fetches analytics summary & timeline for the specified date range (Kolkata time).
 * Query params: ?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD
 */
router.get('/analytics', requireAdminAuth, async (req, res) => {
  try {
    const { startDate, endDate } = req.query || {};
    const data = await db.getAnalyticsData(startDate, endDate);
    return res.json({
      success: true,
      ...data
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ─── Email Automation Workflows & Logs (Admin Control) ───────────────────────

/**
 * GET /api/admin/email-automation
 * Returns SMTP connection status, configured workflows, summary counts, and recent job logs.
 */
router.get('/email-automation', requireAdminAuth, async (req, res) => {
  try {
    await emailAutomation.ensureDefaultWorkflows();

    const [rawWorkflows, logs, pendingCount, sentCount, failedCount] = await Promise.all([
      db.EmailWorkflow.find().lean(),
      db.EmailJob.find().sort({ createdAt: -1 }).limit(50).lean(),
      db.EmailJob.countDocuments({ status: { $in: ['pending', 'sending'] } }),
      db.EmailJob.countDocuments({ status: 'sent' }),
      db.EmailJob.countDocuments({ status: 'failed' })
    ]);

    const ORDER = [
      'on_signup',
      'on_whatsapp_connect',
      'inactivity_reminder',
      'plan_starter_monthly',
      'plan_starter_yearly',
      'plan_pro_monthly',
      'plan_pro_yearly'
    ];
    const workflows = rawWorkflows.sort((a, b) => {
      const ia = ORDER.indexOf(a.key);
      const ib = ORDER.indexOf(b.key);
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    });

    return res.json({
      success: true,
      smtp: emailAutomation.getSafeSmtpStatus(),
      workflows,
      logs,
      stats: {
        pending: pendingCount,
        sent: sentCount,
        failed: failedCount
      }
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

/**
 * PUT /api/admin/email-automation/workflows/:key
 * Updates workflow status (enabled/paused), delayMinutes, subject, and body.
 */
router.put('/email-automation/workflows/:key', requireAdminAuth, async (req, res) => {
  try {
    const { key } = req.params;
    const {
      enabled,
      delayMinutes,
      subject,
      body,
      scheduleDays,
      scheduleHourIST,
      inactivityDays,
      cooldownDays,
      targetAudience
    } = req.body || {};

    const wf = await db.EmailWorkflow.findOne({ key });
    if (!wf) {
      return res.status(404).json({ error: 'Email workflow not found.' });
    }

    const wasEnabled = Boolean(wf.enabled);

    if (typeof enabled === 'boolean' && !wf.isManual) {
      wf.enabled = enabled;
      // When switching ON from paused state, advance activeSince so existing users are never touched
      if (!wasEnabled && enabled) {
        wf.activeSince = new Date();
      }
    }

    if (delayMinutes !== undefined && delayMinutes !== null && delayMinutes !== '') {
      const parsedDelay = Number(delayMinutes);
      if (Number.isNaN(parsedDelay) || parsedDelay < 0 || parsedDelay > 10080) {
        return res.status(400).json({ error: 'Delay must be between 0 and 10080 minutes.' });
      }
      wf.delayMinutes = parsedDelay;
    }

    if (Array.isArray(scheduleDays)) {
      const validDays = Array.from(
        new Set(scheduleDays.map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))
      ).sort((a, b) => a - b);
      if (validDays.length === 0) {
        return res.status(400).json({ error: 'Select at least 1 day of the week.' });
      }
      wf.scheduleDays = validDays;
    }

    if (scheduleHourIST !== undefined && scheduleHourIST !== null && scheduleHourIST !== '') {
      const h = Number(scheduleHourIST);
      if (Number.isNaN(h) || h < 0 || h > 23) {
        return res.status(400).json({ error: 'IST hour must be between 0 and 23.' });
      }
      wf.scheduleHourIST = h;
    }

    if (inactivityDays !== undefined && inactivityDays !== null && inactivityDays !== '') {
      const d = Number(inactivityDays);
      if (Number.isNaN(d) || d < 1 || d > 90) {
        return res.status(400).json({ error: 'Inactivity days must be between 1 and 90.' });
      }
      wf.inactivityDays = d;
    }

    if (cooldownDays !== undefined && cooldownDays !== null && cooldownDays !== '') {
      const c = Number(cooldownDays);
      if (Number.isNaN(c) || c < 1 || c > 60) {
        return res.status(400).json({ error: 'Cooldown days must be between 1 and 60.' });
      }
      wf.cooldownDays = c;
    }

    if (targetAudience === 'connected_only' || targetAudience === 'all_inactive') {
      wf.targetAudience = targetAudience;
    }

    if (typeof subject === 'string') {
      if (!subject.trim()) {
        return res.status(400).json({ error: 'Email subject cannot be empty.' });
      }
      wf.subject = subject.trim();
    }

    if (typeof body === 'string') {
      if (!body.trim()) {
        return res.status(400).json({ error: 'Email body cannot be empty.' });
      }
      wf.body = body;
    }

    wf.updatedAt = new Date();
    await wf.save();

    return res.json({
      success: true,
      message: 'Workflow saved successfully.',
      workflow: wf
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/admin/email-automation/send-manual
 * Sends a manual template email immediately (NO [TEST] prefix) and records it in logs.
 */
router.post('/email-automation/send-manual', requireAdminAuth, async (req, res) => {
  try {
    const { workflowKey, workflowName, toEmail, recipientName, subject, body } = req.body || {};
    const result = await emailAutomation.sendManualTemplateEmail({
      workflowKey,
      workflowName,
      toEmail,
      recipientName,
      subject,
      body
    });
    return res.json({
      success: true,
      message: `Email sent to ${String(toEmail).trim()}!`,
      ...result
    });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Failed to send manual email.' });
  }
});

/**
 * POST /api/admin/email-automation/verify-smtp
 * Tests Zoho / SMTP connection using current server .env credentials.
 */
router.post('/email-automation/verify-smtp', requireAdminAuth, async (req, res) => {
  try {
    const status = await emailAutomation.verifySmtpConnection();
    return res.json({
      success: true,
      message: `SMTP connected successfully (${status.fromAddress} via ${status.host}:${status.port}).`,
      smtp: status
    });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'SMTP verification failed.' });
  }
});

/**
 * POST /api/admin/email-automation/test
 * Sends a one-off test email immediately to verify formatting and Zoho delivery.
 */
router.post('/email-automation/test', requireAdminAuth, async (req, res) => {
  try {
    const { toEmail, subject, body, sampleName } = req.body || {};
    const targetEmail = String(toEmail || ADMIN_EMAIL).trim();

    if (!targetEmail || !targetEmail.includes('@')) {
      return res.status(400).json({ error: 'Please enter a valid recipient email address.' });
    }
    if (!String(subject || '').trim() || !String(body || '').trim()) {
      return res.status(400).json({ error: 'Subject and body are required to send a test email.' });
    }

    const renderedSubject = emailAutomation.renderTemplate(subject.trim(), {
      name: sampleName || 'Aniket',
      email: targetEmail
    });
    const renderedBody = emailAutomation.renderTemplate(body, {
      name: sampleName || 'Aniket',
      email: targetEmail
    });

    const info = await emailAutomation.sendMailRaw({
      to: targetEmail,
      subject: `[TEST] ${renderedSubject}`,
      body: renderedBody
    });

    return res.json({
      success: true,
      message: `Test email sent to ${targetEmail}!`,
      messageId: info?.messageId || null
    });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Failed to send test email.' });
  }
});

/**
 * POST /api/admin/email-automation/jobs/:id/cancel
 * Cancels a pending scheduled email job before it is sent.
 */
router.post('/email-automation/jobs/:id/cancel', requireAdminAuth, async (req, res) => {
  try {
    const updated = await db.EmailJob.findOneAndUpdate(
      { _id: req.params.id, status: 'pending' },
      { $set: { status: 'cancelled', error: 'Cancelled by admin' } },
      { new: true }
    );
    if (!updated) {
      return res.status(404).json({ error: 'Pending email job not found.' });
    }
    return res.json({ success: true, job: updated });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

/**
 * DELETE /api/admin/email-automation/jobs/:id
 * Deletes an email job log record.
 */
router.delete('/email-automation/jobs/:id', requireAdminAuth, async (req, res) => {
  try {
    const deleted = await db.EmailJob.findByIdAndDelete(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Email log record not found.' });
    }
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;

