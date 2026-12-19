const mongoose = require('mongoose');
const CryptoJS = require('crypto-js');
const dns = require('dns');
const { saveMediaToDisk, removeMediaFile } = require('./mediaStorage');

// Override DNS servers to Google & Cloudflare public DNS to bypass querySrv ECONNREFUSED issues on local network
try {
  dns.setServers(['8.8.8.8', '1.1.1.1']);
} catch (err) {
  console.warn('[DNS Warning] Failed to set custom DNS servers:', err.message);
}

const mongoUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/whatsapp_scheduler';
const secretKey = process.env.ENCRYPTION_KEY || 'local-development-secret-key-123';

mongoose.connect(mongoUri)
  .then(() => {
    console.log('[MongoDB] Connected successfully.');
  })
  .catch(err => console.error('[MongoDB] Connection error:', err.message));

// ─── Cryptography Helpers (Deterministic & Decryptable AES) ────────────────────
function encrypt(text) {
  if (!text) return '';
  const key = CryptoJS.enc.Utf8.parse(CryptoJS.SHA256(secretKey).toString().substring(0, 32));
  const iv = CryptoJS.enc.Utf8.parse(CryptoJS.SHA256(secretKey).toString().substring(32, 48));
  const encrypted = CryptoJS.AES.encrypt(String(text), key, {
    iv: iv,
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7
  });
  return encrypted.toString();
}

function decrypt(cipherText) {
  if (!cipherText) return '';
  try {
    const key = CryptoJS.enc.Utf8.parse(CryptoJS.SHA256(secretKey).toString().substring(0, 32));
    const iv = CryptoJS.enc.Utf8.parse(CryptoJS.SHA256(secretKey).toString().substring(32, 48));
    const decrypted = CryptoJS.AES.decrypt(cipherText, key, {
      iv: iv,
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7
    });
    const result = decrypted.toString(CryptoJS.enc.Utf8);
    if (!result && cipherText) {
      return cipherText;
    }
    return result;
  } catch (e) {
    return cipherText;
  }
}

// ─── Contact Model ───────────────────────────────────────────────────────────
const ContactSchema = new mongoose.Schema({
  sessionId: { type: String, required: true },
  jid: { type: String, required: true },
  encryptedNumberOrJid: { type: String, required: true },
  encryptedName: { type: String, default: '' },
  type: { type: String, enum: ['personal', 'group'], required: true },
  source: { type: String, default: 'whatsapp_sync' },
  linkedEmail: { type: String, default: null },
  createdAt: { type: Date, default: Date.now }
});

// Compound index for fast upserts per session
ContactSchema.index({ sessionId: 1, jid: 1 }, { unique: true });
ContactSchema.index({ sessionId: 1, type: 1 });

const Contact = mongoose.model('Contact', ContactSchema);

// ─── LinkedGoogleAccount Model ────────────────────────────────────────────────
const LinkedGoogleAccountSchema = new mongoose.Schema({
  sessionId: { type: String, required: true },
  email: { type: String, required: true },
  createdAt: { type: Date, default: Date.now }
});
LinkedGoogleAccountSchema.index({ sessionId: 1, email: 1 }, { unique: true });

const LinkedGoogleAccount = mongoose.model('LinkedGoogleAccount', LinkedGoogleAccountSchema);

// ─── User Model ──────────────────────────────────────────────────────────────
const UserSchema = new mongoose.Schema({
  sessionId: { type: String, required: true },
  phoneNumber: { type: String, required: true },
  name: { type: String, default: '' },
  plan: { type: String, enum: ['free', 'starter', 'pro'], default: 'free' },
  planStatus: { type: String, enum: ['free', 'pending', 'starter', 'pro', 'active', 'expired'], default: 'free' },
  billingCycle: { type: String, enum: ['monthly', 'yearly'], default: 'monthly' },
  subscriptionStartDate: { type: Date, default: null },
  subscriptionExpiresAt: { type: Date, default: null },
  customMonthlyLimit: { type: Number, default: null },
  lastLoginAt: { type: Date, default: Date.now },
  lastSeenAt: { type: Date, default: Date.now },
  isLocked: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now }
});
UserSchema.index({ sessionId: 1 }, { unique: true });

const User = mongoose.model('User', UserSchema);

// ─── AuthSession Model ───────────────────────────────────────────────────────
const AuthSessionSchema = new mongoose.Schema({
  sessionId: { type: String, required: true },
  key: { type: String, required: true },
  value: { type: String, required: true },
  createdAt: { type: Date, default: Date.now }
});
AuthSessionSchema.index({ sessionId: 1, key: 1 }, { unique: true });

const AuthSession = mongoose.model('AuthSession', AuthSessionSchema);

// ─── AuthAccount Model (User Login & Sign Up) ──────────────────────────────
const AuthAccountSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  linkedWhatsAppPhone: { type: String, default: null },
  linkedWhatsAppJid: { type: String, default: null },
  linkedWhatsAppAt: { type: Date, default: null },
  firstWhatsAppConnectedAt: { type: Date, default: null },
  plan: { type: String, enum: ['free', 'starter', 'pro'], default: 'free' },
  planStatus: { type: String, enum: ['free', 'pending', 'starter', 'pro', 'active', 'expired'], default: 'free' },
  billingCycle: { type: String, enum: ['monthly', 'yearly'], default: 'monthly' },
  subscriptionStartDate: { type: Date, default: null },
  subscriptionExpiresAt: { type: Date, default: null },
  customMonthlyLimit: { type: Number, default: null },
  isLocked: { type: Boolean, default: false },
  lastLoginAt: { type: Date, default: Date.now },
  lastSeenAt: { type: Date, default: Date.now },
  createdAt: { type: Date, default: Date.now }
});

const AuthAccount = mongoose.model('AuthAccount', AuthAccountSchema);

// ─── Subscription & Payment Verification Model (UPI Manual Verification) ─────
const SubscriptionRequestSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'AuthAccount', required: false },
  email: { type: String, required: true, lowercase: true, trim: true },
  phone: { type: String, required: true, trim: true },
  plan: { type: String, enum: ['starter', 'pro'], required: true },
  billingCycle: { type: String, enum: ['monthly', 'yearly'], default: 'monthly' },
  durationDays: { type: Number, default: 30 },
  amount: { type: Number, required: true },
  currency: { type: String, default: 'INR' },
  utr: { type: String, required: true, trim: true },
  screenshotUrl: { type: String, required: true }, // Base64 data URI or image URL
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
  adminNotes: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
  verifiedAt: { type: Date, default: null }
});

SubscriptionRequestSchema.index({ email: 1, createdAt: -1 });
SubscriptionRequestSchema.index({ utr: 1 });
SubscriptionRequestSchema.index({ status: 1 });

const SubscriptionRequest = mongoose.model('SubscriptionRequest', SubscriptionRequestSchema);

async function createAuthAccount({ name, email, password }) {
  const cleanEmail = email.toLowerCase().trim();
  const existing = await AuthAccount.findOne({ email: cleanEmail });
  if (existing) {
    throw new Error('Email is already registered. Please sign in instead.');
  }
  const passwordHash = encrypt(password);
  const account = await AuthAccount.create({
    name: name.trim(),
    email: cleanEmail,
    passwordHash
  });
  return { id: account._id.toString(), name: account.name, email: account.email, plan: account.plan, planStatus: account.planStatus || 'free' };
}

async function findAuthAccountByEmail(email) {
  return await AuthAccount.findOne({ email: email.toLowerCase().trim() });
}

function verifyAuthAccountPassword(inputPassword, storedHash) {
  const decrypted = decrypt(storedHash);
  return decrypted === inputPassword;
}

async function createSubscriptionRequest({ userId, email, phone, plan, billingCycle = 'monthly', durationDays = 30, amount, currency = 'INR', utr, screenshotUrl }) {
  const cleanUtr = String(utr || '').trim();
  const cleanEmail = String(email || '').toLowerCase().trim();

  // Check if this UTR is already in use by any non-rejected request
  const existingUtr = await SubscriptionRequest.findOne({
    utr: cleanUtr,
    status: { $in: ['pending', 'approved'] }
  });

  if (existingUtr) {
    throw new Error('This 12-digit UTR has already been submitted. Please check your transaction reference ID.');
  }

  const subRequest = await SubscriptionRequest.create({
    userId: userId || null,
    email: cleanEmail,
    phone: String(phone || '').trim(),
    plan,
    billingCycle: billingCycle || 'monthly',
    durationDays: durationDays || (billingCycle === 'yearly' ? 365 : 30),
    amount,
    currency: currency || 'INR',
    utr: cleanUtr,
    screenshotUrl,
    status: 'pending'
  });

  // Update AuthAccount planStatus to 'pending'
  await AuthAccount.findOneAndUpdate(
    { email: cleanEmail },
    { $set: { planStatus: 'pending' } }
  );

  return subRequest;
}

async function getSubscriptionRequestsByEmail(email) {
  return await SubscriptionRequest.find({ email: String(email).toLowerCase().trim() }).sort({ createdAt: -1 });
}

async function getLatestSubscriptionRequest(email) {
  return await SubscriptionRequest.findOne({ email: String(email).toLowerCase().trim() }).sort({ createdAt: -1 });
}

async function getAllSubscriptionRequests(status = null) {
  const query = status ? { status } : {};
  return await SubscriptionRequest.find(query).sort({ createdAt: -1 }).limit(100);
}

async function approveSubscriptionRequest(requestId, adminNotes = '') {
  const req = await SubscriptionRequest.findById(requestId);
  if (!req) throw new Error('Subscription request not found');

  req.status = 'approved';
  req.adminNotes = adminNotes;
  req.verifiedAt = new Date();
  await req.save();

  const cycle = req.billingCycle || 'monthly';
  const startDate = new Date();
  const durationDays = req.durationDays || (cycle === 'yearly' ? 365 : 30);
  const expiresAt = new Date(startDate.getTime() + durationDays * 24 * 60 * 60 * 1000);
  const limit = req.plan === 'pro' ? null : 250;

  // Upgrade user's plan and set rolling subscription dates
  await AuthAccount.findOneAndUpdate(
    { email: req.email },
    {
      $set: {
        plan: req.plan,
        planStatus: req.plan,
        billingCycle: cycle,
        subscriptionStartDate: startDate,
        subscriptionExpiresAt: expiresAt,
        customMonthlyLimit: limit
      }
    }
  );

  // Also update User (WhatsApp session document) if linked
  try {
    const rawDigits = (req.phone || '').replace(/\D/g, '');
    if (rawDigits) {
      await User.updateMany(
        {
          $or: [
            { phoneNumber: rawDigits },
            { phoneNumber: { $regex: rawDigits.slice(-10) + '$' } }
          ]
        },
        {
          $set: {
            plan: req.plan,
            planStatus: req.plan,
            billingCycle: cycle,
            subscriptionStartDate: startDate,
            subscriptionExpiresAt: expiresAt,
            customMonthlyLimit: limit
          }
        }
      );
    }
  } catch (_) {}

  return req;
}

async function rejectSubscriptionRequest(requestId, adminNotes = '') {
  const req = await SubscriptionRequest.findById(requestId);
  if (!req) throw new Error('Subscription request not found');

  req.status = 'rejected';
  req.adminNotes = adminNotes;
  req.verifiedAt = new Date();
  await req.save();

  // Check if user has any other pending requests
  const remainingPending = await SubscriptionRequest.findOne({
    email: req.email,
    status: 'pending',
    _id: { $ne: req._id }
  });

  if (!remainingPending) {
    const user = await AuthAccount.findOne({ email: req.email });
    await AuthAccount.findOneAndUpdate(
      { email: req.email },
      { $set: { planStatus: user?.plan || 'free' } }
    );
  }

  return req;
}

// ─── Feedback Model ──────────────────────────────────────────────────────────
const FeedbackSchema = new mongoose.Schema({
  userId: { type: String, required: true },
  userName: { type: String, required: true },
  message: { type: String, required: true },
  type: { type: String, enum: ['public', 'personal'], default: 'public' },
  likes: { type: [String], default: [] }, // Array of userIds/sessionIds
  adminReply: { type: String, default: '' },
  adminReplies: [{
    text: { type: String, required: true },
    createdAt: { type: Date, default: Date.now }
  }],
  isReplied: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now }
});
FeedbackSchema.index({ type: 1, createdAt: -1 });

const Feedback = mongoose.model('Feedback', FeedbackSchema);

// ─── Contact Us Message Model ────────────────────────────────────────────────
const ContactMessageSchema = new mongoose.Schema({
  loginName: { type: String, default: '' },
  loginEmail: { type: String, default: '' },
  whatsappNumber: { type: String, default: '' },
  contactEmail: { type: String, required: true },
  paymentDetails: {
    hasPaid: { type: Boolean, default: false },
    amountPaid: { type: String, default: '' },
    paymentMethod: { type: String, default: '' },
    payerName: { type: String, default: '' },
    payerEmail: { type: String, default: '' },
    payerRef: { type: String, default: '' }
  },
  subject: { type: String, default: 'General Support' },
  message: { type: String, required: true },
  sessionId: { type: String, default: '' },
  ip: { type: String, default: '' },
  status: { type: String, enum: ['new', 'in_progress', 'resolved'], default: 'new' },
  adminReply: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});
ContactMessageSchema.index({ createdAt: -1 });

const ContactMessage = mongoose.model('ContactMessage', ContactMessageSchema);

// ─── Analytics Models (Traffic, Visitors, Funnel) ────────────────────────────
const DailyAnalyticsSchema = new mongoose.Schema({
  date: { type: String, required: true, unique: true, index: true }, // 'YYYY-MM-DD' in Kolkata timezone
  totalViews: { type: Number, default: 0 },
  uniqueVisitors: { type: Number, default: 0 },
  logins: { type: Number, default: 0 },
  whatsappConnected: { type: Number, default: 0 },
  whatsappReconnected: { type: Number, default: 0 },
  loginUserNames: { type: [String], default: [] },
  waFirstConnectNames: { type: [String], default: [] },
  waReconnectNames: { type: [String], default: [] }
}, { timestamps: true });

const DailyAnalytics = mongoose.model('DailyAnalytics', DailyAnalyticsSchema);

// ─── Email Automation Workflows & Scheduled Jobs ─────────────────────────────
const EmailWorkflowSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, trim: true },
  name: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  triggerEvent: {
    type: String,
    enum: ['signup', 'whatsapp_connect', 'inactivity_reminder', 'manual_template'],
    required: true
  },
  isManual: { type: Boolean, default: false },
  enabled: { type: Boolean, default: false },
  delayMinutes: { type: Number, default: 1, min: 0, max: 10080 },
  // Weekly reminder configuration (for inactivity_reminder)
  scheduleDays: { type: [Number], default: [2, 5] }, // 0=Sun..6=Sat (Tue & Fri default)
  scheduleHourIST: { type: Number, default: 11, min: 0, max: 23 },
  inactivityDays: { type: Number, default: 5, min: 1, max: 90 },
  cooldownDays: { type: Number, default: 3, min: 1, max: 60 },
  targetAudience: { type: String, enum: ['connected_only', 'all_inactive'], default: 'connected_only' },
  lastRunDateIST: { type: String, default: null },
  subject: { type: String, required: true, default: '' },
  body: { type: String, required: true, default: '' },
  activeSince: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const EmailWorkflow = mongoose.model('EmailWorkflow', EmailWorkflowSchema);

const EmailJobSchema = new mongoose.Schema({
  workflowKey: { type: String, required: true, index: true },
  workflowName: { type: String, default: '' },
  userId: { type: String, required: true, index: true },
  dedupKey: { type: String }, // Present for automated dedup; omitted for manual sends
  recipientEmail: { type: String, required: true, lowercase: true, trim: true },
  recipientName: { type: String, default: 'there', trim: true },
  subject: { type: String, required: true },
  body: { type: String, required: true },
  status: { type: String, enum: ['pending', 'sending', 'sent', 'failed', 'cancelled'], default: 'pending', index: true },
  scheduledFor: { type: Date, required: true, index: true },
  sentAt: { type: Date, default: null },
  messageId: { type: String, default: null },
  error: { type: String, default: null },
  createdAt: { type: Date, default: Date.now }
});

// Enforces strict uniqueness whenever dedupKey is provided (signup/WA-connect once ever; reminder once per run date)
EmailJobSchema.index(
  { dedupKey: 1 },
  { unique: true, partialFilterExpression: { dedupKey: { $type: 'string' } } }
);
EmailJobSchema.index({ workflowKey: 1, userId: 1, createdAt: -1 });

const EmailJob = mongoose.model('EmailJob', EmailJobSchema);

const VisitorLogSchema = new mongoose.Schema({
  date: { type: String, required: true, index: true }, // 'YYYY-MM-DD' in Kolkata timezone
  visitorId: { type: String, required: true, index: true },
  createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 90 } // 90-day auto cleanup
});
VisitorLogSchema.index({ date: 1, visitorId: 1 }, { unique: true });

const VisitorLog = mongoose.model('VisitorLog', VisitorLogSchema);

function getKolkataDateString(d = new Date()) {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    return formatter.format(d);
  } catch (err) {
    const utc = d.getTime() + (d.getTimezoneOffset() * 60000);
    const ist = new Date(utc + (3600000 * 5.5));
    return ist.toISOString().split('T')[0];
  }
}

async function recordVisitorClick(visitorId) {
  if (!visitorId) return;
  const cleanId = String(visitorId).trim().substring(0, 64);
  const date = getKolkataDateString();

  try {
    // 1. Always increment total page clicks/views
    await DailyAnalytics.updateOne(
      { date },
      { $inc: { totalViews: 1 } },
      { upsert: true }
    );

    // 2. Check if this visitor is unique for today
    try {
      await VisitorLog.create({ date, visitorId: cleanId });
      // If insert succeeds without duplicate key error, increment uniqueVisitors
      await DailyAnalytics.updateOne(
        { date },
        { $inc: { uniqueVisitors: 1 } },
        { upsert: true }
      );
    } catch (dupErr) {
      // 11000 = duplicate key error, meaning visitor already counted for today
      if (dupErr.code !== 11000) {
        console.warn('[Analytics] VisitorLog insert notice:', dupErr.message);
      }
    }
  } catch (err) {
    console.error('[Analytics] recordVisitorClick error:', err.message);
  }
}

const ANALYTICS_ADMIN_EMAIL = 'aniketchouhan314@gmail.com';

async function resolveAnalyticsAccountInfo(sessionId, providedName = null, dateStr = null) {
  let resolvedName = providedName ? String(providedName).trim() : '';
  let isAdmin = false;
  let isFirstConnectToday = false;

  if (sessionId && String(sessionId).startsWith('user_acc_')) {
    const accountId = String(sessionId).replace('user_acc_', '');
    try {
      if (mongoose.Types.ObjectId.isValid(accountId)) {
        const acc = await AuthAccount.findById(accountId)
          .select('name email linkedWhatsAppPhone firstWhatsAppConnectedAt')
          .lean();
        if (acc) {
          if (String(acc.email || '').trim().toLowerCase() === ANALYTICS_ADMIN_EMAIL) {
            isAdmin = true;
          }
          if (!resolvedName && acc.name) {
            resolvedName = String(acc.name).trim();
          }
          if (dateStr && acc.firstWhatsAppConnectedAt && getKolkataDateString(new Date(acc.firstWhatsAppConnectedAt)) === dateStr) {
            isFirstConnectToday = true;
          }
        }
      }
    } catch (_) {}
  }

  return { resolvedName, isAdmin, isFirstConnectToday };
}

async function recordAnalyticsEvent(eventType, sessionId = null, userName = null) {
  if (!eventType) return;
  const date = getKolkataDateString();

  try {
    const { resolvedName, isAdmin, isFirstConnectToday } = await resolveAnalyticsAccountInfo(sessionId, userName, date);
    if (isAdmin) return; // Never count admin activity in customer analytics

    const cleanName = resolvedName || (eventType === 'login' ? '' : 'QR User');

    if (eventType === 'whatsappConnected' || eventType === 'whatsappReconnected') {
      const isReconnect = eventType === 'whatsappReconnected';
      if (isReconnect && isFirstConnectToday) {
        return; // Brand-new 1st-time WA connection today stays only in 1st-Time WA Connect
      }
      if (isReconnect && sessionId) {
        const firstTodayLog = await VisitorLog.findOne({ date, visitorId: `wa_conn_${sessionId}` }).select('_id').lean();
        if (firstTodayLog) return;
      }

      const countField = isReconnect ? 'whatsappReconnected' : 'whatsappConnected';
      const namesField = isReconnect ? 'waReconnectNames' : 'waFirstConnectNames';
      const prefix = isReconnect ? 'wa_reconn_' : 'wa_conn_';

      if (sessionId) {
        try {
          await VisitorLog.create({ date, visitorId: `${prefix}${sessionId}` });
          const update = { $inc: { [countField]: 1 } };
          if (cleanName) update.$addToSet = { [namesField]: cleanName };
          await DailyAnalytics.updateOne({ date }, update, { upsert: true });
        } catch (dupErr) {
          if (dupErr.code !== 11000) throw dupErr;
          if (cleanName) {
            await DailyAnalytics.updateOne({ date }, { $addToSet: { [namesField]: cleanName } });
          }
        }
      } else {
        const update = { $inc: { [countField]: 1 } };
        if (cleanName) update.$addToSet = { [namesField]: cleanName };
        await DailyAnalytics.updateOne({ date }, update, { upsert: true });
      }
      return;
    }

    const update = { $inc: { logins: 1 } };
    if (cleanName) update.$addToSet = { loginUserNames: cleanName };
    await DailyAnalytics.updateOne({ date }, update, { upsert: true });
  } catch (err) {
    console.error(`[Analytics] recordAnalyticsEvent(${eventType}) error:`, err.message);
  }
}

// Reconcile today's 1st-time whatsappConnected against actual verified first-time connections
setTimeout(async () => {
  try {
    const today = getKolkataDateString();
    const startD = new Date(`${today}T00:00:00+05:30`);
    const endD = new Date(`${today}T23:59:59.999+05:30`);

    // Clean out any stale wa_conn_user_acc_* logs from earlier buggy builds where user wasn't actually a 1st-time WA link today
    const todayLogs = await VisitorLog.find({ date: today, visitorId: { $regex: '^wa_conn_user_acc_' } }).lean();
    for (const log of todayLogs) {
      const accountId = String(log.visitorId).replace('wa_conn_user_acc_', '');
      if (!mongoose.Types.ObjectId.isValid(accountId)) continue;
      const acc = await AuthAccount.findById(accountId)
        .select('email linkedWhatsAppPhone firstWhatsAppConnectedAt createdAt')
        .lean();
      const isGenuineTodayFirst = Boolean(
        acc &&
        String(acc.email || '').toLowerCase() !== ANALYTICS_ADMIN_EMAIL &&
        acc.linkedWhatsAppPhone &&
        ((acc.firstWhatsAppConnectedAt && new Date(acc.firstWhatsAppConnectedAt) >= startD) ||
         (!acc.firstWhatsAppConnectedAt && new Date(acc.createdAt) >= startD))
      );
      if (!isGenuineTodayFirst) {
        await VisitorLog.deleteOne({ _id: log._id }).catch(() => {});
      }
    }

    const todayFirstAccounts = await AuthAccount.find({
      email: { $ne: ANALYTICS_ADMIN_EMAIL },
      $or: [
        { firstWhatsAppConnectedAt: { $gte: startD, $lte: endD } },
        {
          firstWhatsAppConnectedAt: null,
          createdAt: { $gte: startD, $lte: endD },
          linkedWhatsAppPhone: { $exists: true, $ne: null, $ne: '' }
        }
      ]
    }).select('name').lean();

    const directQrToday = await VisitorLog.countDocuments({
      date: today,
      visitorId: { $regex: '^wa_conn_(?!user_acc_)' }
    });

    const verifiedWa = todayFirstAccounts.length + directQrToday;
    const verifiedNames = Array.from(new Set(todayFirstAccounts.map(a => a.name).filter(Boolean)));

    await DailyAnalytics.updateOne(
      { date: today },
      { $set: { whatsappConnected: verifiedWa, waFirstConnectNames: verifiedNames } },
      { upsert: true }
    );
  } catch (err) {
    console.warn('[Analytics sync note]:', err.message);
  }
}, 3000);

async function getAnalyticsData(startDate, endDate) {
  const todayStr = getKolkataDateString();
  let start = startDate;
  let end = endDate || todayStr;

  if (!start) {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    start = getKolkataDateString(d);
  }

  if (start > end) {
    const tmp = start;
    start = end;
    end = tmp;
  }

  const dailyDocs = await DailyAnalytics.find({
    date: { $gte: start, $lte: end }
  }).lean();

  const dailyMap = {};
  for (const doc of dailyDocs) {
    dailyMap[doc.date] = doc;
  }

  let historicalSignupsMap = {};
  let historicalWaMap = {};
  let historicalLoginNamesMap = {};
  let historicalWaFirstNamesMap = {};
  try {
    const startD = new Date(`${start}T00:00:00+05:30`);
    const endD = new Date(`${end}T23:59:59.999+05:30`);

    const signupAgg = await AuthAccount.aggregate([
      { $match: { createdAt: { $gte: startD, $lte: endD }, email: { $ne: ANALYTICS_ADMIN_EMAIL } } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Asia/Kolkata" } },
          count: { $sum: 1 },
          names: { $addToSet: "$name" }
        }
      }
    ]);
    for (const item of signupAgg) {
      if (item._id) {
        historicalSignupsMap[item._id] = item.count;
        historicalLoginNamesMap[item._id] = (item.names || []).filter(Boolean);
      }
    }

    // Aggregate 1st-time WhatsApp connections from AuthAccount (never count returning reconnects here)
    const waAgg = await AuthAccount.aggregate([
      {
        $match: {
          email: { $ne: ANALYTICS_ADMIN_EMAIL },
          $or: [
            { firstWhatsAppConnectedAt: { $gte: startD, $lte: endD } },
            {
              firstWhatsAppConnectedAt: null,
              createdAt: { $gte: startD, $lte: endD },
              linkedWhatsAppPhone: { $exists: true, $ne: null, $ne: '' }
            }
          ]
        }
      },
      {
        $project: {
          name: 1,
          eventDate: {
            $ifNull: ['$firstWhatsAppConnectedAt', '$createdAt']
          }
        }
      },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$eventDate", timezone: "Asia/Kolkata" } },
          count: { $sum: 1 },
          names: { $addToSet: "$name" }
        }
      }
    ]);
    for (const item of waAgg) {
      if (item._id) {
        historicalWaMap[item._id] = (historicalWaMap[item._id] || 0) + item.count;
        historicalWaFirstNamesMap[item._id] = (item.names || []).filter(Boolean);
      }
    }

    // Also include legacy Direct-QR User model connections (exclude user_acc_* and placeholder rows without phone)
    const legacyWaAgg = await User.aggregate([
      {
        $match: {
          createdAt: { $gte: startD, $lte: endD },
          sessionId: { $not: /^user_acc_/ },
          phoneNumber: { $exists: true, $nin: ['', 'unknown', null] }
        }
      },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Asia/Kolkata" } },
          count: { $sum: 1 }
        }
      }
    ]);
    for (const item of legacyWaAgg) {
      if (item._id) historicalWaMap[item._id] = Math.max(historicalWaMap[item._id] || 0, item.count);
    }

    // Also include verified VisitorLog 1st-time connections
    const visitorWaAgg = await VisitorLog.aggregate([
      {
        $match: {
          date: { $gte: start, $lte: end },
          visitorId: { $regex: '^wa_conn_' }
        }
      },
      {
        $group: {
          _id: "$date",
          count: { $sum: 1 }
        }
      }
    ]);
    for (const item of visitorWaAgg) {
      if (item._id) historicalWaMap[item._id] = Math.max(historicalWaMap[item._id] || 0, item.count);
    }
  } catch (aggErr) {
    console.warn('[Analytics] Historical aggregation note:', aggErr.message);
  }

  const timeline = [];
  let curr = new Date(`${start}T00:00:00+05:30`);
  const stop = new Date(`${end}T00:00:00+05:30`);

  let totalViews = 0;
  let uniqueVisitors = 0;
  let logins = 0;
  let whatsappConnected = 0;
  let whatsappReconnected = 0;

  let loopCount = 0;
  while (curr <= stop && loopCount < 400) {
    loopCount++;
    const dateStr = getKolkataDateString(curr);
    const existing = dailyMap[dateStr] || {};

    const dayViews = Number(existing.totalViews || 0);
    const dayUnique = Number(existing.uniqueVisitors || 0);
    const dayLogins = Math.max(
      Number(existing.logins || 0),
      Number(historicalSignupsMap[dateStr] || 0)
    );
    const dayWa = dateStr === todayStr
      ? Number(historicalWaMap[dateStr] || 0)
      : Math.max(
          Number(existing.whatsappConnected || 0),
          Number(historicalWaMap[dateStr] || 0)
        );
    const dayWaReconnect = Number(existing.whatsappReconnected || 0);

    const loginUserNames = Array.from(
      new Set([...(existing.loginUserNames || []), ...(historicalLoginNamesMap[dateStr] || [])].filter(Boolean))
    );
    const waFirstConnectNames = Array.from(
      new Set([...(existing.waFirstConnectNames || []), ...(historicalWaFirstNamesMap[dateStr] || [])].filter(Boolean))
    );
    const waReconnectNames = Array.from(
      new Set((existing.waReconnectNames || []).filter(Boolean))
    );

    totalViews += dayViews;
    uniqueVisitors += dayUnique;
    logins += dayLogins;
    whatsappConnected += dayWa;
    whatsappReconnected += dayWaReconnect;

    timeline.push({
      date: dateStr,
      totalViews: dayViews,
      uniqueVisitors: dayUnique,
      logins: dayLogins,
      whatsappConnected: dayWa,
      whatsappReconnected: dayWaReconnect,
      loginUserNames,
      waFirstConnectNames,
      waReconnectNames
    });

    curr.setDate(curr.getDate() + 1);
  }

  const visitorToLoginRate = uniqueVisitors > 0 ? Number(((logins / uniqueVisitors) * 100).toFixed(1)) : 0;
  const loginToWaRate = logins > 0 ? Number(((whatsappConnected / logins) * 100).toFixed(1)) : 0;

  return {
    dateRange: {
      startDate: start,
      endDate: end,
      timezone: 'Asia/Kolkata (IST)'
    },
    summary: {
      totalViews,
      uniqueVisitors,
      logins,
      whatsappConnected,
      whatsappReconnected,
      visitorToLoginRate,
      loginToWaRate
    },
    timeline
  };
}

function cleanContactName(name) {
  if (!name) return null;
  const trimmed = String(name).trim();
  return trimmed || null;
}

function isPhoneMatchName(name, phone) {
  if (!name || !phone) return false;
  const normalizedName = String(name).trim();
  const normalizedPhone = String(phone).replace(/\D/g, '');
  return normalizedName === normalizedPhone || normalizedName === `+${normalizedPhone}`;
}

function isValidPersonalContactName(name, phone) {
  const cleaned = cleanContactName(name);
  if (!cleaned) return false;

  const lower = cleaned.toLowerCase();
  if (lower === 'null' || lower === 'undefined' || lower === 'unknown') return false;

  const plainPhone = String(phone).replace(/\D/g, '');
  if (!plainPhone) return false;

  if (cleaned.length < 2) return false;

  // If the name consists ONLY of digits, spaces, and phone symbols (+, -, (, ), etc.)
  if (/^\+?[\d\s\-()]+$/.test(cleaned)) return false;

  // If the name contains the phone number digits
  const nameDigits = cleaned.replace(/\D/g, '');
  if (plainPhone && nameDigits === plainPhone) return false;

  if (isPhoneMatchName(cleaned, plainPhone)) return false;

  return true;
}

async function cleanInvalidContactsFromDb() {
  try {
    const personalContacts = await Contact.find({ type: 'personal' }).lean();
    const idsToDelete = [];
    for (const c of personalContacts) {
      const name = decrypt(c.encryptedName);
      const phone = decrypt(c.encryptedNumberOrJid);
      if (!isValidPersonalContactName(name, phone)) {
        idsToDelete.push(c._id);
      }
    }
    if (idsToDelete.length > 0) {
      const res = await Contact.deleteMany({ _id: { $in: idsToDelete } });
      console.log(`[DB Cleanup] Deleted ${res.deletedCount} invalid personal contacts (null/empty/only-number names).`);
    } else {
      console.log('[DB Cleanup] No invalid personal contacts found in database.');
    }
  } catch (err) {
    console.error('[DB Cleanup] Error cleaning invalid contacts:', err.message);
  }
}

function getCleanContactName(name) {
  return cleanContactName(name);
}

// ─── Scheduled Message Model ──────────────────────────────────────────────────
const ScheduledMessageSchema = new mongoose.Schema({
  sessionId: { type: String, required: true },
  senderPhone: { type: String, default: null }, // Normalized sender WhatsApp digits for quota & cross-relink history continuity
  encryptedNumber: { type: String, required: true }, // Encrypted recipient
  encryptedRecipientName: { type: String, default: '' }, // Encrypted display name
  encryptedMessageText: { type: String, default: '' }, // Encrypted message body / caption
  mediaType: { type: String, enum: ['image', 'video', 'audio', 'sticker', 'gif', 'document', 'pdf', 'poll', 'multiple', null], default: null },
  mediaData: { type: String, default: null }, // Base64 data URI (encrypted or raw)
  mediaName: { type: String, default: null }, // Original filename
  pollData: {
    question: { type: String, default: null },
    options: { type: [String], default: [] },
    allowMultiple: { type: Boolean, default: false }
  },
  mentions: { type: [String], default: [] },
  mediaList: {
    type: [{
      type: { type: String, default: 'image' },
      data: { type: String, default: null },
      name: { type: String, default: null },
      size: { type: String, default: null },
      preview: { type: String, default: null }
    }],
    default: []
  },
  mediaPurged: { type: Boolean, default: false }, // true once 2-day cleanup removes raw payload
  scheduledAt: { type: Date, required: true },
  status: { type: String, default: 'pending' }, // 'pending' | 'submitted' | 'sent' | 'failed' | 'cancelled'
  error: { type: String, default: null },
  waMessageId: { type: String, default: null },
  rawMessage: { type: String, default: null },
  rawMessageMap: { type: Map, of: String, default: () => new Map() },
  createdAt: { type: Date, default: Date.now }
});

ScheduledMessageSchema.index({ sessionId: 1, scheduledAt: 1 });
ScheduledMessageSchema.index({ sessionId: 1, createdAt: -1 });
ScheduledMessageSchema.index({ senderPhone: 1, createdAt: -1 });
ScheduledMessageSchema.index({ status: 1, scheduledAt: 1 });
ScheduledMessageSchema.index({ waMessageId: 1 });
ScheduledMessageSchema.index({ 'rawMessageMap.$**': 1 });

const ScheduledMessage = mongoose.model('ScheduledMessage', ScheduledMessageSchema);

// ─── Plan Limits & Quota Helpers ──────────────────────────────────────────────
const PLAN_LIMITS = {
  free: 50,
  starter: 250,
  pro: 100000 // Effectively unlimited for Pro users
};

// ─── Rolling Cap Helper (retains recent history safely without deleting monthly allocations) ──
async function enforceRollingCap(sessionId) {
  try {
    const count = await ScheduledMessage.countDocuments({ sessionId });
    // Keep up to 500 messages so users can review history and not lose active month quota
    if (count > 500) {
      const keepList = await ScheduledMessage.find({ sessionId })
        .sort({ createdAt: -1 })
        .limit(500)
        .select('_id')
        .lean();
      const keepIds = keepList.map(m => m._id);
      const toDelete = await ScheduledMessage.find({
        sessionId,
        _id: { $nin: keepIds }
      }).lean();
      const toDeleteIds = toDelete.map(m => m._id);
      for (const m of toDelete) {
        if (m.mediaData) await removeMediaFile(m.mediaData, toDeleteIds);
        if (Array.isArray(m.mediaList)) {
          for (const item of m.mediaList) {
            if (item && item.data) await removeMediaFile(item.data, toDeleteIds);
          }
        }
      }
      await ScheduledMessage.deleteMany({
        sessionId,
        _id: { $nin: keepIds }
      });
    }
  } catch (err) {
    console.error('[DB] Error enforcing rolling cap:', err.message);
  }
}

/** Builds a normalized digit string and MongoDB filter matching the same WhatsApp number across accounts/re-logins. */
function getSenderPhoneFilter(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.length < 7) return null;
  if (digits.length >= 10) {
    return {
      $or: [
        { senderPhone: digits },
        { senderPhone: { $regex: `${digits.slice(-10)}$` } }
      ]
    };
  }
  return { senderPhone: digits };
}

/** Resolves the connected/linked WhatsApp digits for a given sessionId (AuthAccount or legacy User). */
async function resolveLinkedPhoneForSession(sessionId) {
  if (!sessionId) return null;
  try {
    if (sessionId.startsWith('user_acc_')) {
      const accountId = sessionId.replace('user_acc_', '');
      if (mongoose.Types.ObjectId.isValid(accountId)) {
        const acc = await AuthAccount.findById(accountId).select('linkedWhatsAppPhone').lean();
        if (acc?.linkedWhatsAppPhone) {
          return String(acc.linkedWhatsAppPhone).replace(/\D/g, '') || null;
        }
      }
    }
    const waUser = await User.findOne({ sessionId }).select('phoneNumber').lean();
    if (waUser?.phoneNumber && waUser.phoneNumber !== 'unknown') {
      const d = String(waUser.phoneNumber).replace(/\D/g, '');
      return d.length >= 7 ? d : null;
    }
  } catch (_) {}
  return null;
}

/**
 * Calculates current month's scheduled messages usage, limits, and status breakdown.
 */
async function getUserMonthlyQuota(sessionId) {
  let plan = 'free';
  let limit = PLAN_LIMITS.free;
  let userAccount = null;

  if (sessionId && sessionId.startsWith('user_acc_')) {
    const accountId = sessionId.replace('user_acc_', '');
    try {
      if (mongoose.Types.ObjectId.isValid(accountId)) {
        userAccount = await AuthAccount.findById(accountId).lean();
        if (userAccount) {
          plan = userAccount.plan || 'free';
          limit = userAccount.customMonthlyLimit || PLAN_LIMITS[plan] || PLAN_LIMITS.free;
        }
      }
    } catch (e) {
      console.error('[DB] Error fetching account for quota:', e.message);
    }
  } else if (sessionId) {
    // Check direct WhatsApp User document
    try {
      const waUser = await User.findOne({ sessionId }).lean();
      if (waUser) {
        if (waUser.plan && waUser.plan !== 'free') {
          plan = waUser.plan;
          limit = waUser.customMonthlyLimit || PLAN_LIMITS[plan] || PLAN_LIMITS.free;
        }

        // Also check if user's WhatsApp phone is linked to a registered AuthAccount with a higher plan
        if (waUser.phoneNumber) {
          const rawDigits = String(waUser.phoneNumber).replace(/\D/g, '');
          const linkedAcc = await AuthAccount.findOne({
            $or: [
              { linkedWhatsAppPhone: rawDigits },
              { linkedWhatsAppPhone: { $regex: rawDigits.slice(-10) + '$' } }
            ]
          }).lean();

          if (linkedAcc && linkedAcc.plan && linkedAcc.plan !== 'free') {
            userAccount = linkedAcc;
            plan = linkedAcc.plan;
            limit = linkedAcc.customMonthlyLimit || PLAN_LIMITS[plan] || PLAN_LIMITS.free;
          }
        }
      }
    } catch (e) {
      console.error('[DB] Error fetching WA user for quota:', e.message);
    }
  }

  const now = new Date();
  let isExpired = false;

  // 1. Subscription Expiry Check (Rolling Cycle Duration)
  if (userAccount && userAccount.subscriptionExpiresAt && plan !== 'free') {
    const expiryDate = new Date(userAccount.subscriptionExpiresAt);
    if (now > expiryDate) {
      console.log(`[Subscription Expiry] Subscription expired for user ${userAccount.email || sessionId} on ${expiryDate.toISOString()}. Downgrading to Free.`);
      isExpired = true;
      plan = 'free';
      limit = PLAN_LIMITS.free;

      // Update in DB
      try {
        if (userAccount._id) {
          const Model = userAccount.email ? AuthAccount : User;
          await Model.findByIdAndUpdate(userAccount._id, {
            $set: {
              plan: 'free',
              planStatus: 'expired'
            }
          });
        }
      } catch (err) {
        console.error('[DB] Error updating expired user:', err.message);
      }
    }
  }

  // 2. Billing Cycle and Quota Window Calculation
  let cycleStart, cycleEnd;
  if (userAccount && userAccount.subscriptionStartDate && plan !== 'free') {
    // Rolling cycle based on subscription activation day
    const subStart = new Date(userAccount.subscriptionStartDate);
    const day = subStart.getUTCDate();

    // Determine current month cycle
    cycleStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), day, subStart.getUTCHours(), subStart.getUTCMinutes(), 0, 0));
    if (cycleStart > now) {
      cycleStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, day, subStart.getUTCHours(), subStart.getUTCMinutes(), 0, 0));
    }
    cycleEnd = new Date(Date.UTC(cycleStart.getUTCFullYear(), cycleStart.getUTCMonth() + 1, day, subStart.getUTCHours(), subStart.getUTCMinutes(), 0, 0));
  } else {
    // Default Calendar month cycle for free plan
    cycleStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
    cycleEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0));
  }

  // Count scheduled messages within current cycle window (scoped by sessionId OR linked WhatsApp number so logout/reconnect never resets quota)
  const linkedDigits = (userAccount?.linkedWhatsAppPhone ? String(userAccount.linkedWhatsAppPhone).replace(/\D/g, '') : null)
    || await resolveLinkedPhoneForSession(sessionId);
  const phoneFilter = getSenderPhoneFilter(linkedDigits);
  const ownerFilter = phoneFilter ? { $or: [{ sessionId }, phoneFilter] } : { sessionId };

  const cycleMessages = await ScheduledMessage.find({
    ...ownerFilter,
    createdAt: { $gte: cycleStart, $lt: cycleEnd }
  }).lean();

  let pendingCount = 0;
  let sentCount = 0;
  let failedCount = 0;
  let cancelledCount = 0;

  for (const m of cycleMessages) {
    if (m.status === 'pending') {
      pendingCount++;
    } else if (m.status === 'sent' || m.status === 'submitted' || m.status === 'delivered' || m.status === 'read') {
      sentCount++;
    } else if (m.status === 'failed') {
      failedCount++;
    } else if (m.status === 'cancelled') {
      cancelledCount++;
    }
  }

  // Active messages (excluding cancelled) count toward user's monthly quota
  const activeCount = cycleMessages.filter(m => m.status !== 'cancelled').length;
  const used = activeCount;
  const isUnlimited = plan === 'pro' || limit >= 100000;
  const remaining = isUnlimited ? 'Unlimited' : Math.max(0, limit - used);
  const percentUsed = isUnlimited ? 0 : Math.min(100, Math.round((used / limit) * 100));

  const monthName = now.toLocaleString('en-US', { month: 'long', year: 'numeric' });
  const resetsOnFormatted = cycleEnd.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });

  const planStatus = isExpired ? 'expired' : (userAccount?.planStatus || (plan === 'free' ? 'free' : 'active'));
  let pendingSubscription = null;
  if (userAccount?.email) {
    pendingSubscription = await SubscriptionRequest.findOne({ email: userAccount.email, status: 'pending' }).lean();
  }

  return {
    plan,
    planStatus,
    billingCycle: userAccount?.billingCycle || 'monthly',
    subscriptionStartDate: userAccount?.subscriptionStartDate ? userAccount.subscriptionStartDate.toISOString() : null,
    subscriptionExpiresAt: userAccount?.subscriptionExpiresAt ? userAccount.subscriptionExpiresAt.toISOString() : null,
    isExpired,
    isUnlimited,
    monthlyLimit: isUnlimited ? 'Unlimited' : limit,
    used,
    remaining,
    percentUsed,
    pendingSubscription: pendingSubscription ? {
      id: pendingSubscription._id,
      plan: pendingSubscription.plan,
      billingCycle: pendingSubscription.billingCycle || 'monthly',
      amount: pendingSubscription.amount,
      utr: pendingSubscription.utr,
      createdAt: pendingSubscription.createdAt,
      status: pendingSubscription.status
    } : null,
    planName: plan === 'starter' ? 'Starter Plan' : (plan === 'pro' ? 'Pro Plan' : 'Free Plan'),
    resetsAt: cycleEnd.toISOString(),
    resetsOnFormatted,
    monthName,
    breakdown: {
      pending: pendingCount,
      sent: sentCount,
      failed: failedCount,
      cancelled: cancelledCount,
      totalThisMonth: cycleMessages.length
    }
  };
}

async function updateUserPlan(emailOrId, plan, customMonthlyLimit = null) {
  const query = mongoose.Types.ObjectId.isValid(emailOrId)
    ? { _id: emailOrId }
    : { email: String(emailOrId).toLowerCase().trim() };

  const update = { plan };
  if (customMonthlyLimit !== null && customMonthlyLimit !== undefined) {
    update.customMonthlyLimit = customMonthlyLimit;
  }
  return await AuthAccount.findOneAndUpdate(query, { $set: update }, { new: true });
}

// ─── Convert Date to UTC string for compatibility ────────────────────────────
function toSqliteUtc(dateInput) {
  if (!dateInput) return null;
  try {
    const d = (dateInput instanceof Date) ? dateInput : new Date(dateInput);
    if (isNaN(d.getTime())) return null;
    return d.toISOString().replace('T', ' ').replace(/\.\d+Z$/, '');
  } catch (_) {
    return null;
  }
}

// ─── Message Query Functions ──────────────────────────────────────────────────

async function insertMessage(sessionId, phone, message, scheduledAt, recipientName = null, mediaType = null, mediaData = null, mediaName = null, mediaList = [], pollData = null, mentions = [], senderPhone = null) {
  const schedDate = new Date(scheduledAt);
  const cleanSenderDigits = String(senderPhone || (await resolveLinkedPhoneForSession(sessionId)) || '').replace(/\D/g, '') || null;

  let cleanMediaData = mediaData;
  if (cleanMediaData && !cleanMediaData.startsWith('disk:')) {
    cleanMediaData = await saveMediaToDisk(cleanMediaData, mediaName, mediaType);
  }

  let cleanMediaList = [];
  if (Array.isArray(mediaList) && mediaList.length > 0) {
    if (mediaList.length === 1 && cleanMediaData && cleanMediaData.startsWith('disk:')) {
      cleanMediaList = [{
        id: mediaList[0].id || String(Date.now()),
        type: mediaList[0].type || mediaType || 'document',
        data: cleanMediaData,
        name: mediaList[0].name || mediaName || null,
        size: mediaList[0].size || null,
        preview: null
      }];
    } else {
      cleanMediaList = await Promise.all(mediaList.map(async (item) => {
        let itemData = item.data;
        if (itemData && !itemData.startsWith('disk:')) {
          itemData = await saveMediaToDisk(itemData, item.name, item.type);
        }
        return {
          id: item.id || String(Date.now()),
          type: item.type,
          data: itemData,
          name: item.name || null,
          size: item.size || null,
          preview: null // Keep MongoDB document < 1KB to prevent BSON RangeError
        };
      }));
    }
  }

  const msg = new ScheduledMessage({
    sessionId,
    senderPhone: cleanSenderDigits,
    encryptedNumber: encrypt(phone),
    encryptedRecipientName: encrypt(recipientName),
    encryptedMessageText: encrypt(message || ''),
    mediaType: mediaType || null,
    mediaData: cleanMediaData || null,
    mediaName: mediaName || null,
    mediaList: cleanMediaList,
    mentions: Array.isArray(mentions) ? mentions : [],
    pollData: pollData && pollData.question ? {
      question: String(pollData.question).trim(),
      options: Array.isArray(pollData.options) ? pollData.options.map(o => String(o).trim()).filter(Boolean) : [],
      allowMultiple: Boolean(pollData.allowMultiple)
    } : null,
    scheduledAt: schedDate,
    status: 'pending'
  });
  await msg.save();
  await enforceRollingCap(sessionId);
  return msg._id.toString();
}

async function rescheduleMessage(id, newScheduledAt, newMessageText = null, extraPayload = {}) {
  const schedDate = new Date(newScheduledAt);
  if (isNaN(schedDate.getTime())) {
    throw new Error('Invalid scheduled date/time.');
  }

  const updateFields = {
    scheduledAt: schedDate,
    status: 'pending',
    error: null
  };

  if (newMessageText !== null && newMessageText !== undefined) {
    updateFields.encryptedMessageText = encrypt(String(newMessageText).trim());
  }

  if (extraPayload.phone) {
    updateFields.encryptedNumber = encrypt(String(extraPayload.phone).trim());
  }
  if (extraPayload.recipientName !== undefined) {
    updateFields.encryptedRecipientName = encrypt(String(extraPayload.recipientName || '').trim());
  }
  if (extraPayload.mediaType !== undefined) {
    updateFields.mediaType = extraPayload.mediaType || null;
  }
  if (extraPayload.mediaName !== undefined) {
    updateFields.mediaName = extraPayload.mediaName || null;
  }
  if (extraPayload.pollData !== undefined) {
    updateFields.pollData = extraPayload.pollData && extraPayload.pollData.question ? {
      question: String(extraPayload.pollData.question).trim(),
      options: Array.isArray(extraPayload.pollData.options) ? extraPayload.pollData.options.map(o => String(o).trim()).filter(Boolean) : [],
      allowMultiple: Boolean(extraPayload.pollData.allowMultiple)
    } : null;
  }

  if (extraPayload.mediaData) {
    updateFields.mediaData = await saveMediaToDisk(extraPayload.mediaData, extraPayload.mediaName, extraPayload.mediaType);
  }

  if (Array.isArray(extraPayload.mediaList)) {
    updateFields.mediaList = await Promise.all(extraPayload.mediaList.map(async (item) => {
      let itemData = item.data;
      if (itemData && !itemData.startsWith('disk:') && !itemData.startsWith('/api/media/')) {
        itemData = await saveMediaToDisk(itemData, item.name, item.type);
      }
      return {
        id: item.id || String(Date.now()),
        type: item.type,
        data: itemData,
        name: item.name || null,
        size: item.size || null,
        preview: null
      };
    }));
  }

  const updated = await ScheduledMessage.findByIdAndUpdate(
    id,
    { $set: updateFields },
    { new: true }
  );

  return updated;
}

async function getAllMessages(sessionId, browserSessionId = null) {
  let sessionIds = [sessionId];
  // Include anonymous browser session ID only if it does not belong to another registered user account
  if (browserSessionId && browserSessionId !== sessionId && !browserSessionId.startsWith('user_acc_')) {
    sessionIds.push(browserSessionId);
  }

  sessionIds = Array.from(new Set(sessionIds.filter(Boolean)));
  // Also include messages belonging to this user's verified linked WhatsApp number
  // so reconnecting or re-logging in with the same number retains full history.
  const linkedPhone = await resolveLinkedPhoneForSession(sessionId);
  const phoneFilter = getSenderPhoneFilter(linkedPhone);
  const ownerQuery = phoneFilter
    ? { $or: [{ sessionId: { $in: sessionIds } }, phoneFilter] }
    : { sessionId: { $in: sessionIds } };

  // Fetch messages strictly scoped to this user's session / linked number with positive projection
  const docs = await ScheduledMessage.find(ownerQuery)
    .select({
      _id: 1,
      sessionId: 1,
      encryptedNumber: 1,
      encryptedRecipientName: 1,
      encryptedMessageText: 1,
      mediaType: 1,
      mediaName: 1,
      'mediaList.id': 1,
      'mediaList.type': 1,
      'mediaList.name': 1,
      'mediaList.size': 1,
      mediaPurged: 1,
      pollData: 1,
      scheduledAt: 1,
      status: 1,
      error: 1,
      waMessageId: 1,
      createdAt: 1
    })
    .sort({ createdAt: -1 })
    .limit(500)
    .lean();
  
  // Resolve recipient contact names on-demand only for numbers missing a display name
  const missingNamePhones = new Set();
  for (const m of docs) {
    const rawName = decrypt(m.encryptedRecipientName);
    const rawPhone = decrypt(m.encryptedNumber) || m.encryptedNumber;
    if (!rawName || rawName === rawPhone || rawName === `+${rawPhone}`) {
      if (rawPhone) missingNamePhones.add(rawPhone);
    }
  }

  const contactMap = {};
  if (missingNamePhones.size > 0) {
    try {
      const samplePhones = Array.from(missingNamePhones).slice(0, 50);
      const encPhones = samplePhones.map(p => encrypt(p));
      const matchedContacts = await Contact.find({
        sessionId: { $in: sessionIds },
        encryptedNumberOrJid: { $in: encPhones }
      }).select('encryptedName encryptedNumberOrJid').lean();

      for (const c of matchedContacts) {
        const decName = decrypt(c.encryptedName);
        const decPhone = decrypt(c.encryptedNumberOrJid);
        if (decName && decName !== decPhone && decName !== `+${decPhone}`) {
          contactMap[decPhone] = decName;
        }
      }
    } catch (_) {}
  }

  return docs.map(m => {
    try {
      const phone = decrypt(m.encryptedNumber) || m.encryptedNumber;
      let name = decrypt(m.encryptedRecipientName) || null;
      if (!name || name === phone || name === `+${phone}`) {
        name = contactMap[phone] || null;
      }
      return {
        id: m._id.toString(),
        phone,
        recipient_name: name,
        message: decrypt(m.encryptedMessageText) || '',
        mediaType: m.mediaType || null,
        mediaData: m.mediaType ? `/api/media/${m._id}` : null,
        mediaName: m.mediaName || null,
        mediaList: (m.mediaList || []).map((item, idx) => ({
          id: item.id || String(idx),
          type: item.type,
          name: item.name,
          size: item.size,
          data: `/api/media/${m._id}?idx=${idx}`,
          preview: `/api/media/${m._id}?idx=${idx}`
        })),
        mediaPurged: Boolean(m.mediaPurged),
        pollData: m.pollData || null,
        scheduled_at: toSqliteUtc(m.scheduledAt) || toSqliteUtc(m.createdAt),
        status: m.status,
        error: m.error,
        wa_message_id: m.waMessageId,
        created_at: toSqliteUtc(m.createdAt)
      };
    } catch (parseErr) {
      console.warn('[getAllMessages] Item parse error:', m._id, parseErr.message);
      return {
        id: m._id.toString(),
        phone: 'Unknown',
        recipient_name: null,
        message: '',
        scheduled_at: toSqliteUtc(m.scheduledAt || m.createdAt),
        status: m.status || 'pending',
        created_at: toSqliteUtc(m.createdAt)
      };
    }
  });
}



async function getPendingDueMessages() {
  const now = new Date();

  // 1. Auto-recover any message stuck in 'processing' for more than 2 minutes (e.g. server crash during send)
  const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);
  try {
    await ScheduledMessage.updateMany(
      { status: 'processing', updatedAt: { $lt: twoMinutesAgo } },
      { $set: { status: 'pending' } }
    );
  } catch (_) {}

  // 2. Find pending due messages
  const pendingDocs = await ScheduledMessage.find({
    status: 'pending',
    scheduledAt: { $lte: now }
  }).lean();

  if (!pendingDocs || pendingDocs.length === 0) return [];

  // 3. ATOMIC LOCK: Claim these messages by setting status to 'processing'
  // This guarantees NO duplicate send ever occurs even if multiple triggers run concurrently!
  const pendingIds = pendingDocs.map(d => d._id);
  await ScheduledMessage.updateMany(
    { _id: { $in: pendingIds }, status: 'pending' },
    { $set: { status: 'processing', updatedAt: new Date() } }
  );

  return pendingDocs.map(m => ({
    id: m._id.toString(),
    sessionId: m.sessionId,
    phone: decrypt(m.encryptedNumber),
    recipient_name: decrypt(m.encryptedRecipientName) || null,
    message: decrypt(m.encryptedMessageText),
    mediaType: m.mediaType || null,
    mediaData: m.mediaData || null,
    mediaName: m.mediaName || null,
    mediaList: m.mediaList || [],
    mentions: m.mentions || [],
    pollData: m.pollData || null,
    scheduled_at: toSqliteUtc(m.scheduledAt),
    status: 'processing',
    error: m.error,
    wa_message_id: m.waMessageId,
    created_at: toSqliteUtc(m.createdAt)
  }));
}

/**
 * 2-Day Data Purge Helper:
 * Deletes heavy base64 data (mediaData and mediaList item data) from MongoDB
 * for messages sent, delivered, or read more than 2 days (48 hours) ago.
 * Retains complete history (names, numbers, timestamps, status, filenames)
 * so Scheduled Messages history stays intact and viewable forever without filling DB.
 */
async function purgeOldMediaData() {
  try {
    const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);
    const oldDocs = await ScheduledMessage.find({
      status: { $in: ['sent', 'delivered', 'read'] },
      createdAt: { $lt: twoDaysAgo },
      mediaPurged: { $ne: true },
      $or: [
        { mediaData: { $ne: null } },
        { 'mediaList.0': { $exists: true } }
      ]
    }).lean();

    const oldDocIds = oldDocs.map(d => d._id);
    for (const doc of oldDocs) {
      if (doc.mediaData) await removeMediaFile(doc.mediaData, oldDocIds);
      if (Array.isArray(doc.mediaList)) {
        for (const item of doc.mediaList) {
          if (item && item.data) await removeMediaFile(item.data, oldDocIds);
        }
      }
    }

    const result = await ScheduledMessage.updateMany(
      {
        status: { $in: ['sent', 'delivered', 'read'] },
        createdAt: { $lt: twoDaysAgo },
        mediaPurged: { $ne: true },
        $or: [
          { mediaData: { $ne: null } },
          { 'mediaList.0': { $exists: true } }
        ]
      },
      {
        $set: {
          mediaData: null,
          'mediaList.$[].data': null,
          'mediaList.$[].preview': null,
          mediaPurged: true
        }
      }
    );
    if (result.modifiedCount > 0) {
      console.log(`[Storage Cleanup] Purged heavy media payload for ${result.modifiedCount} messages older than 2 days.`);
    }
  } catch (err) {
    console.error('[Storage Cleanup] Error purging old media data:', err.message);
  }
}

async function updateMessageStatus(sessionId, id, status, error = null) {
  await ScheduledMessage.updateOne(
    { _id: id },
    { $set: { status, error } }
  );
}

async function markMessageSubmitted(sessionId, id, waMessageId) {
  await ScheduledMessage.updateOne(
    { _id: id },
    { $set: { status: 'submitted', error: null, waMessageId } }
  );
}

async function updateMessageStatusByWhatsAppId(senderPhone, waMessageId, status) {
  if (!waMessageId) return 0;
  // Valid transitions:
  // pending / sent / submitted -> delivered
  // pending / sent / submitted / delivered -> read
  const permitted = status === 'read'
    ? ['pending', 'submitted', 'sent', 'delivered']
    : ['pending', 'submitted', 'sent'];
  const res = await ScheduledMessage.updateOne(
    { waMessageId, status: { $in: permitted } },
    { $set: { status } }
  );
  return res.modifiedCount;
}

async function cancelMessage(sessionId, id) {
  const res = await ScheduledMessage.updateOne(
    { _id: id, status: 'pending' },
    { $set: { status: 'cancelled' } }
  );
  return res.modifiedCount;
}

async function deleteMessage(sessionId, id) {
  try {
    const msg = await ScheduledMessage.findById(id).lean();
    if (msg) {
      if (msg.mediaData) await removeMediaFile(msg.mediaData, id);
      if (Array.isArray(msg.mediaList)) {
        for (const item of msg.mediaList) {
          if (item && item.data) await removeMediaFile(item.data, id);
        }
      }
    }
  } catch (_) {}
  const res = await ScheduledMessage.deleteOne({ _id: id });
  return res.deletedCount;
}

async function purgeSessionData(sessionId) {
  try {
    // Only clear transient WhatsApp contact directory cache on disconnect.
    // Keep ScheduledMessage history and User plan/quota intact across disconnects & re-logins
    // so users keep their scheduled history and cannot reset monthly quotas by disconnecting.
    await Contact.deleteMany({ sessionId });
    console.log(`[DB] Cleared transient contact cache for ${sessionId} (history & quota preserved).`);
  } catch (err) {
    console.error(`[DB] Error clearing session cache for ${sessionId}:`, err.message);
  }
}

async function getAllUsersForAdmin() {
  const accounts = await AuthAccount.find().sort({ createdAt: -1 }).lean();
  const waUsers = await User.find().sort({ createdAt: -1 }).lean();

  const linkedPhones = new Set();
  const result = accounts.map(acc => {
    if (acc.linkedWhatsAppPhone) {
      linkedPhones.add(acc.linkedWhatsAppPhone.replace(/\D/g, ''));
    }
    const lastSeen = acc.lastSeenAt || acc.lastLoginAt || acc.createdAt;
    const isOnline = Boolean(lastSeen && (Date.now() - new Date(lastSeen).getTime()) < 120_000);

    return {
      id: acc._id.toString(),
      name: acc.name || 'User',
      email: acc.email,
      phone: acc.linkedWhatsAppPhone || '',
      plan: acc.plan || 'free',
      planStatus: acc.planStatus || 'free',
      billingCycle: acc.billingCycle || 'monthly',
      subscriptionStartDate: acc.subscriptionStartDate || null,
      subscriptionExpiresAt: acc.subscriptionExpiresAt || null,
      isLocked: Boolean(acc.isLocked),
      lastLoginAt: acc.lastLoginAt || acc.createdAt,
      lastSeenAt: acc.lastSeenAt || acc.createdAt,
      isOnline,
      createdAt: acc.createdAt,
      accountType: 'registered'
    };
  });

  // Include QR-connected users that haven't registered an email account yet
  for (const wu of waUsers) {
    const rawDigits = (wu.phoneNumber || '').replace(/\D/g, '');
    if (rawDigits && !linkedPhones.has(rawDigits)) {
      const lastSeen = wu.lastSeenAt || wu.createdAt;
      const isOnline = Boolean(lastSeen && (Date.now() - new Date(lastSeen).getTime()) < 120_000);

      result.push({
        id: 'wa_' + wu._id.toString(),
        name: wu.name || 'WhatsApp User',
        email: 'Direct QR (No email registered)',
        phone: wu.phoneNumber,
        plan: wu.plan || 'free',
        planStatus: wu.planStatus || (wu.plan && wu.plan !== 'free' ? 'active' : 'free'),
        billingCycle: wu.billingCycle || 'monthly',
        subscriptionStartDate: wu.subscriptionStartDate || null,
        subscriptionExpiresAt: wu.subscriptionExpiresAt || null,
        isLocked: Boolean(wu.isLocked),
        lastLoginAt: wu.lastLoginAt || wu.createdAt,
        lastSeenAt: wu.lastSeenAt || wu.createdAt,
        isOnline,
        createdAt: wu.createdAt,
        accountType: 'whatsapp_direct'
      });
    }
  }

  return result;
}

async function updateUserPlanByAdmin(userId, plan, billingCycle = 'monthly') {
  const validPlans = ['free', 'starter', 'pro'];
  if (!validPlans.includes(plan)) {
    throw new Error('Invalid plan. Allowed: free, starter, pro');
  }

  const cycle = billingCycle || 'monthly';
  const isFree = plan === 'free';
  const startDate = isFree ? null : new Date();
  const durationDays = cycle === 'yearly' ? 365 : 30;
  const expiresAt = isFree ? null : new Date(startDate.getTime() + durationDays * 24 * 60 * 60 * 1000);
  const limit = isFree ? PLAN_LIMITS.free : (plan === 'pro' ? null : 250);

  const updateFields = {
    plan,
    planStatus: isFree ? 'free' : plan,
    billingCycle: cycle,
    subscriptionStartDate: startDate,
    subscriptionExpiresAt: expiresAt,
    customMonthlyLimit: limit
  };

  if (userId.startsWith('wa_')) {
    const actualId = userId.replace('wa_', '');
    const updatedWu = await User.findByIdAndUpdate(
      actualId,
      { $set: updateFields },
      { new: true }
    ).lean();

    if (!updatedWu) {
      throw new Error('User not found.');
    }

    return {
      id: userId,
      name: updatedWu.name || 'WhatsApp User',
      email: 'Direct QR (No email registered)',
      plan: updatedWu.plan,
      planStatus: updatedWu.planStatus,
      billingCycle: updatedWu.billingCycle,
      subscriptionExpiresAt: updatedWu.subscriptionExpiresAt
    };
  }

  const updated = await AuthAccount.findByIdAndUpdate(
    userId,
    { $set: updateFields },
    { new: true }
  ).lean();

  if (!updated) {
    throw new Error('User not found.');
  }

  return {
    id: updated._id.toString(),
    name: updated.name,
    email: updated.email,
    plan: updated.plan,
    planStatus: updated.planStatus,
    billingCycle: updated.billingCycle,
    subscriptionExpiresAt: updated.subscriptionExpiresAt
  };
}

async function updateUserLockByAdmin(userId, isLocked) {
  if (userId.startsWith('wa_')) {
    const actualId = userId.replace('wa_', '');
    const updatedWu = await User.findByIdAndUpdate(
      actualId,
      { $set: { isLocked: Boolean(isLocked) } },
      { new: true }
    ).lean();
    return { id: userId, isLocked: Boolean(updatedWu?.isLocked) };
  }

  const updated = await AuthAccount.findByIdAndUpdate(
    userId,
    { $set: { isLocked: Boolean(isLocked) } },
    { new: true }
  ).lean();

  if (!updated) {
    throw new Error('User not found.');
  }

  return {
    id: updated._id.toString(),
    name: updated.name,
    email: updated.email,
    isLocked: Boolean(updated.isLocked)
  };
}

async function updateUserHeartbeat(emailOrId) {
  if (!emailOrId) return;
  const now = new Date();
  try {
    if (typeof emailOrId === 'string' && emailOrId.includes('@')) {
      await AuthAccount.updateOne({ email: emailOrId.toLowerCase().trim() }, { $set: { lastSeenAt: now } });
    } else {
      await AuthAccount.updateOne({ _id: emailOrId }, { $set: { lastSeenAt: now } });
    }
  } catch (e) {}
}

async function getUserActivityOverviewForAdmin(userId) {
  let sessionIds = [`user_acc_${userId}`, userId];

  if (userId.startsWith('wa_')) {
    const actualId = userId.replace('wa_', '');
    const wu = await User.findById(actualId).lean();
    if (wu && wu.sessionId) {
      sessionIds.push(wu.sessionId);
    }
  } else {
    // Registered AuthAccount
    const account = await AuthAccount.findById(userId).lean();
    if (account?.linkedWhatsAppPhone) {
      const digits = account.linkedWhatsAppPhone.replace(/\D/g, '');
      const waUsers = await User.find({ phoneNumber: { $regex: digits } }).lean();
      waUsers.forEach(w => sessionIds.push(w.sessionId));
    }
  }

  // Deduplicate
  sessionIds = Array.from(new Set(sessionIds.filter(Boolean)));

  const messages = await ScheduledMessage.find({ sessionId: { $in: sessionIds } })
    .sort({ createdAt: -1 })
    .lean();

  let pending = 0, sent = 0, delivered = 0, read = 0, failed = 0, cancelled = 0;
  const recentActivities = [];

  for (const m of messages) {
    if (m.status === 'pending') pending++;
    else if (m.status === 'delivered') delivered++;
    else if (m.status === 'read') read++;
    else if (m.status === 'failed') failed++;
    else if (m.status === 'cancelled') cancelled++;
    else sent++; // 'sent' or 'submitted'

    if (recentActivities.length < 30) {
      recentActivities.push({
        id: m._id.toString(),
        createdAt: m.createdAt,
        scheduledAt: m.scheduledAt,
        status: m.status,
        mediaType: m.mediaType,
        mediaCount: (m.mediaList && m.mediaList.length) ? m.mediaList.length : (m.mediaType ? 1 : 0)
      });
    }
  }

  return {
    totalSchedules: messages.length,
    statusBreakdown: {
      pending,
      sent,
      delivered,
      read,
      failed,
      cancelled
    },
    recentActivities
  };
}

module.exports = {
  User,
  Contact,
  ScheduledMessage,
  AuthSession,
  LinkedGoogleAccount,
  AuthAccount,
  createAuthAccount,
  findAuthAccountByEmail,
  verifyAuthAccountPassword,
  encrypt,
  decrypt,
  insertMessage,
  rescheduleMessage,
  getAllMessages,
  getPendingDueMessages,
  updateMessageStatus,
  markMessageSubmitted,
  updateMessageStatusByWhatsAppId,
  cancelMessage,
  deleteMessage,
  toSqliteUtc,
  Feedback,
  purgeSessionData,
  purgeOldMediaData,
  isValidPersonalContactName,
  getCleanContactName,
  cleanInvalidContactsFromDb,
  PLAN_LIMITS,
  getUserMonthlyQuota,
  updateUserPlan,
  SubscriptionRequest,
  createSubscriptionRequest,
  getSubscriptionRequestsByEmail,
  getLatestSubscriptionRequest,
  getAllSubscriptionRequests,
  approveSubscriptionRequest,
  rejectSubscriptionRequest,
  getAllUsersForAdmin,
  updateUserPlanByAdmin,
  updateUserLockByAdmin,
  updateUserHeartbeat,
  getUserActivityOverviewForAdmin,
  ContactMessage,
  DailyAnalytics,
  VisitorLog,
  recordVisitorClick,
  recordAnalyticsEvent,
  getAnalyticsData,
  getKolkataDateString,
  EmailWorkflow,
  EmailJob,
};
