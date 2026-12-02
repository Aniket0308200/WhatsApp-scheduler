/**
 * whatsapp.js — Baileys WhatsApp client handler (Multi-Session support)
 *
 * Manages:
 *  - Multiple concurrent WhatsApp client connections mapped to sessionIds
 *  - Socket cleanup to prevent conflicts/reconnect loops
 *  - QR code and pairing code generation per session
 *  - Session-specific contact cache and DB sync
 */

const {
  default: makeWASocket,
  DisconnectReason,
  Browsers,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  makeCacheableSignalKeyStore,
  BufferJSON,
  initAuthCreds,
  proto,
  jidDecode,
  jidNormalizedUser,
  areJidsSameUser,
  isJidGroup,
} = require('@whiskeysockets/baileys');

const { NodeCache } = require('@cacheable/node-cache');
const QRCode = require('qrcode');
const pino = require('pino');
const path = require('path');
const fs = require('fs');
const db = require('./db');
const { Contact } = db;
const { formatStickerBuffer, formatGifBuffer } = require('./mediaHelper');
const { readMediaBuffer } = require('./mediaStorage');

const SESSIONS_ROOT = path.join(__dirname, '..', 'data', 'session');
if (!fs.existsSync(SESSIONS_ROOT)) {
  fs.mkdirSync(SESSIONS_ROOT, { recursive: true });
}

// In-memory sessions store: sessionId -> SessionObject
const sessions = new Map();

// Active initialization promises to prevent concurrent Baileys socket creation for the same session
const activeInitPromises = new Map();

// Temporary toggle flag to disable personal contact sync.
// Set to true to re-enable syncing of personal contacts (@s.whatsapp.net).
const ENABLE_PERSONAL_CONTACT_SYNC = false;

let messageStatusListener = null;
const logger = pino({ level: 'warn' });

// ─── Baileys Version Cache ───────────────────────────────────────────────────
// Cache the live WhatsApp Web version with a 6-hour TTL and auto-invalidate on 405
// Connection Failure so WhatsApp protocol bumps never leave users stuck in "connecting".
const FALLBACK_WA_WEB_VERSION = [2, 3000, 1056658690];
const VERSION_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
let cachedBaileysVersion = null;
let cachedBaileysVersionAt = 0;
let pendingVersionFetch = null;

function invalidateBaileysVersionCache() {
  cachedBaileysVersion = null;
  cachedBaileysVersionAt = 0;
}

async function getOrFetchBaileysVersion() {
  if (cachedBaileysVersion && (Date.now() - cachedBaileysVersionAt < VERSION_CACHE_TTL_MS)) {
    return cachedBaileysVersion;
  }
  if (pendingVersionFetch) return pendingVersionFetch;

  pendingVersionFetch = (async () => {
    try {
      // 1. Prefer live WhatsApp Web client_revision directly from web.whatsapp.com/sw.js
      if (typeof fetchLatestWaWebVersion === 'function') {
        const waRes = await fetchLatestWaWebVersion({ timeout: 8000 }).catch(() => null);
        if (waRes?.isLatest && Array.isArray(waRes.version) && waRes.version.length === 3) {
          cachedBaileysVersion = waRes.version;
          cachedBaileysVersionAt = Date.now();
          console.log(`[WA] Live WA Web version cached: ${waRes.version.join('.')}`);
          return waRes.version;
        }
      }

      // 2. Fallback to Baileys GitHub version JSON if newer than known working baseline
      const ghRes = await fetchLatestBaileysVersion({ timeout: 8000 }).catch(() => null);
      if (ghRes?.isLatest && Array.isArray(ghRes.version) && ghRes.version.length === 3) {
        const rev = Number(ghRes.version[2] || 0);
        const version = rev >= FALLBACK_WA_WEB_VERSION[2] ? ghRes.version : FALLBACK_WA_WEB_VERSION;
        cachedBaileysVersion = version;
        cachedBaileysVersionAt = Date.now();
        console.log(`[WA] Baileys version cached (fallback check): ${version.join('.')}`);
        return version;
      }

      // 3. Last-resort verified working version (not permanently cached so next retry re-fetches)
      console.warn('[WA] Version fetch unavailable, using verified baseline:', FALLBACK_WA_WEB_VERSION.join('.'));
      return FALLBACK_WA_WEB_VERSION;
    } catch (err) {
      console.error('[WA] Version fetch error, using verified baseline:', err.message);
      return FALLBACK_WA_WEB_VERSION;
    } finally {
      pendingVersionFetch = null;
    }
  })();

  return pendingVersionFetch;
}

// ─── Reconnect Backoff Config ────────────────────────────────────────────────
const RECONNECT_BASE_DELAY_MS = 3_000;
const RECONNECT_MAX_DELAY_MS  = 15_000; // Cap to 15s instead of 60s so recovery is fast

// ─── Helper Functions ────────────────────────────────────────────────────────

/** Per-key async promise queue to serialize Signal auth state reads/writes and prevent ratchet corruption */
const authKeyLocks = new Map();
function withAuthKeyLock(lockKey, fn) {
  const prev = authKeyLocks.get(lockKey) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  const cleanup = next.then(
    () => {
      if (authKeyLocks.get(lockKey) === cleanup) authKeyLocks.delete(lockKey);
    },
    () => {
      if (authKeyLocks.get(lockKey) === cleanup) authKeyLocks.delete(lockKey);
    }
  );
  authKeyLocks.set(lockKey, cleanup);
  return next;
}

function withAuthKeyLocks(lockKeys, fn) {
  const sorted = Array.from(new Set(lockKeys)).sort();
  const runAt = (idx) => (idx >= sorted.length ? fn() : withAuthKeyLock(sorted[idx], () => runAt(idx + 1)));
  return runAt(0);
}

/** Helper to query AuthSession document. Signal/session keys stay strictly isolated to the active namespace; only 'creds' falls back for legacy migration. */
async function findAuthSessionDoc(sessionId, key) {
  if (!sessionId) return null;
  const isProd = process.env.NODE_ENV === 'production';
  const primaryNs = isProd ? `prod_${sessionId}` : `dev_${sessionId}`;
  let doc = await db.AuthSession.findOne({ sessionId: primaryNs, key }).lean();
  if (!doc && key === 'creds') {
    const altNs = isProd ? `dev_${sessionId}` : `prod_${sessionId}`;
    doc = await db.AuthSession.findOne({ sessionId: altNs, key }).lean();
    if (!doc) {
      doc = await db.AuthSession.findOne({ sessionId, key }).lean();
    }
  }
  return doc;
}

/** Returns true if a session is currently initialized in memory. */
function hasSession(sessionId) {
  return sessions.has(sessionId);
}

/** Helper to retrieve the effective connected session for this specific session */
function getEffectiveSession(sessionId) {
  if (!sessionId) return null;
  const direct = sessions.get(sessionId);
  if (direct && direct.status === 'connected' && direct.sock) {
    return direct;
  }
  return direct || null;
}

async function getEffectiveSessionAsync(sessionId) {
  const eff = getEffectiveSession(sessionId);
  if (eff && eff.status === 'connected' && eff.sock) {
    return eff;
  }

  // If currently reconnecting transiently, wait briefly for connection to finish opening
  if (eff && eff.status === 'connecting') {
    for (let w = 0; w < 9; w++) {
      await new Promise(r => setTimeout(r, 400));
      const s = sessions.get(sessionId);
      if (s && s.status === 'connected' && s.sock) return s;
      if (!s || s.status === 'disconnected') break;
    }
  }

  // Auto-restore on demand if credentials exist for this specific session
  if (sessionId && !sessions.has(sessionId)) {
    const hasCreds = await hasSavedCredentials(sessionId);
    if (hasCreds) {
      try {
        await initWhatsApp(sessionId);
        for (let w = 0; w < 10; w++) {
          await new Promise(r => setTimeout(r, 400));
          const s = sessions.get(sessionId);
          if (s && s.status === 'connected' && s.sock) return s;
        }
      } catch (_) {}
    }
  }

  return sessions.get(sessionId) || null;
}

/** Returns true if this session has saved, registered credentials in MongoDB. */
async function hasSavedCredentials(sessionId) {
  if (!sessionId) return false;
  try {
    const doc = await findAuthSessionDoc(sessionId, 'creds');
    if (!doc || !doc.value) return false;
    const creds = JSON.parse(doc.value, BufferJSON.reviver);
    return Boolean(creds && (creds.me?.id || creds.registered));
  } catch (_) {
    return false;
  }
}

/** Returns true if a session is untracked OR disconnected with no active socket or timer. */
function shouldReinitialize(sessionId) {
  if (!sessionId) return false;
  const session = sessions.get(sessionId);
  if (!session) return true;
  if (activeInitPromises.has(sessionId)) return false;
  if (session.reconnectTimer) return false;
  if (session.status === 'disconnected' && !session.sock) {
    return true;
  }
  return false;
}

async function useMongoDBAuthState(sessionId) {
  const isProd = process.env.NODE_ENV === 'production';
  const nsSessionId = isProd ? `prod_${sessionId}` : `dev_${sessionId}`;

  const readData = async (key) => {
    return withAuthKeyLock(`${nsSessionId}:${key}`, async () => {
      try {
        const doc = await findAuthSessionDoc(sessionId, key);
        if (!doc) return null;
        return JSON.parse(doc.value, BufferJSON.reviver);
      } catch (err) {
        console.error(`[Auth] [${sessionId}] Error reading key ${key}:`, err.message);
        return null;
      }
    });
  };

  const writeData = async (key, value) => {
    return withAuthKeyLock(`${nsSessionId}:${key}`, async () => {
      try {
        if (value === null || value === undefined) {
          await db.AuthSession.deleteOne({ sessionId: nsSessionId, key });
        } else {
          const jsonStr = JSON.stringify(value, BufferJSON.replacer);
          await db.AuthSession.updateOne(
            { sessionId: nsSessionId, key },
            { $set: { value: jsonStr } },
            { upsert: true }
          );
        }
      } catch (err) {
        console.error(`[Auth] [${sessionId}] Error writing key ${key}:`, err.message);
        throw err;
      }
    });
  };

  let creds = await readData('creds');
  if (!creds) {
    creds = initAuthCreds();
    await writeData('creds', creds);
  }

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {};
          await Promise.all(
            ids.map(async (id) => {
              let value = await readData(`${type}:${id}`);
              if (type === 'app-state-sync-key' && value) {
                value = proto.Message.AppStateSyncKeyData.fromObject(value);
              }
              data[id] = value;
            })
          );
          return data;
        },
        set: async (data) => {
          const bulkOps = [];
          const lockKeys = [];
          for (const category in data) {
            for (const id in data[category]) {
              const value = data[category][id];
              const key = `${category}:${id}`;
              lockKeys.push(`${nsSessionId}:${key}`);
              if (value === null || value === undefined) {
                bulkOps.push({
                  deleteOne: {
                    filter: { sessionId: nsSessionId, key }
                  }
                });
              } else {
                const jsonStr = JSON.stringify(value, BufferJSON.replacer);
                bulkOps.push({
                  updateOne: {
                    filter: { sessionId: nsSessionId, key },
                    update: { $set: { value: jsonStr } },
                    upsert: true
                  }
                });
              }
            }
          }
          if (bulkOps.length > 0) {
            await withAuthKeyLocks(lockKeys, async () => {
              try {
                await db.AuthSession.bulkWrite(bulkOps, { ordered: false });
              } catch (err) {
                console.error(`[Auth] [${sessionId}] bulkWrite keys error:`, err.message);
                throw err;
              }
            });
          }
        }
      }
    },
    saveCreds: async () => {
      await writeData('creds', creds).catch(() => {});
    }
  };
}

/** Check if session has saved credentials and extract the phone number from them. */
async function getPhoneFromSession(sessionId) {
  try {
    const doc = await findAuthSessionDoc(sessionId, 'creds');
    if (doc) {
      const creds = JSON.parse(doc.value, BufferJSON.reviver);
      if (creds?.me?.id) {
        return creds.me.id.split('@')[0].split(':')[0];
      }
    }
  } catch (_) { }
  return null;
}

function saveContactsCacheToFile(session) {
  try {
    const contactsPath = path.join(SESSIONS_ROOT, session.sessionId, 'contacts.json');
    fs.writeFileSync(contactsPath, JSON.stringify(session.contactCache, null, 2), 'utf8');
  } catch (err) {
    console.error(`[WA] [${session.sessionId}] Failed to save contacts cache to file:`, err.message);
  }
}

/**
 * Contact and message databases are owned by the connected WhatsApp number,
 * never by the browser-generated session id. A session id is only a transport
 * identifier and changes independently of a WhatsApp account.
 */
function getDatabaseOwner(session) {
  return session?.connectedProfile?.phone || getPhoneFromSession(session?.sessionId);
}

function queueContactForSync(session, contact) {
  if (!session.contactsBuffer) {
    session.contactsBuffer = new Map();
  }
  if (!session.pendingContactResolutions) {
    session.pendingContactResolutions = new Set();
  }

  const jid = contact.jid || contact.id;
  if (!jid || typeof jid !== 'string') return;

  const isUser = jid.endsWith('@s.whatsapp.net');
  const isGroup = jid.endsWith('@g.us');
  if (!isUser && !isGroup) return;

  const phone = isGroup ? jid : jid.split('@')[0].split(':')[0];
  if (!isGroup && phone.length < 7) return;

  let resolvedName = '';
  if (!isGroup) {
    if (contact.name && db.isValidPersonalContactName(contact.name, phone)) {
      resolvedName = contact.name;
    }
    if (!resolvedName) {
      const pushNameCandidate = contact.notify || contact.pushName || contact.verifiedName;
      if (pushNameCandidate && db.isValidPersonalContactName(pushNameCandidate, phone)) {
        resolvedName = pushNameCandidate;
      }
    }
  } else {
    resolvedName = contact.subject || contact.name || '';
  }

  const cleanName = db.getCleanContactName(resolvedName);
  const hasValidName = cleanName && (isGroup || db.isValidPersonalContactName(cleanName, phone));

  if (!hasValidName) {
    session.contactCache[jid] = session.contactCache[jid] || '';
    return;
  }

  session.contactCache[jid] = cleanName;
  session.contactsBuffer.set(jid, {
    phone,
    jid,
    name: cleanName,
    type: isGroup ? 'group' : 'personal',
    source: contact.source || (isGroup ? 'group_sync' : 'whatsapp_sync')
  });

  if (session.contactsBuffer.size >= 10) {
    flushContactsBuffer(session);
  } else {
    if (session.bufferTimeout) {
      clearTimeout(session.bufferTimeout);
    }
    session.bufferTimeout = setTimeout(() => {
      flushContactsBuffer(session);
    }, 2000);
  }
}


function queueVerifiedContact(session, contact) {
  if (!session.contactsBuffer) {
    session.contactsBuffer = new Map();
  }

  const { jid, phone, name, type, source } = contact;
  if (!jid || !name) return;

  session.contactCache[jid] = name;
  session.contactsBuffer.set(jid, { phone, jid, name, type, source });

  if (session.contactsBuffer.size >= 10) {
    flushContactsBuffer(session);
  } else {
    if (session.bufferTimeout) {
      clearTimeout(session.bufferTimeout);
    }
    session.bufferTimeout = setTimeout(() => {
      flushContactsBuffer(session);
    }, 2000);
  }
}

async function flushContactsBuffer(session) {
  if (session.bufferTimeout) {
    clearTimeout(session.bufferTimeout);
    session.bufferTimeout = null;
  }

  if (!session.contactsBuffer || session.contactsBuffer.size === 0) return;

  const contactsToSave = Array.from(session.contactsBuffer.values());
  session.contactsBuffer.clear();

  const sessionId = session.sessionId;
  console.log(`[WA] [${sessionId}] Flushing ${contactsToSave.length} buffered contacts to MongoDB (Encrypted)...`);

  const chunkSize = 10;
  for (let i = 0; i < contactsToSave.length; i += chunkSize) {
    const chunk = contactsToSave.slice(i, i + chunkSize);
    const operations = chunk.map(c => {
      const encryptedNumberOrJid = db.encrypt(c.type === 'group' ? c.jid : c.phone);
      const encryptedName = db.encrypt(c.name);
      console.log(`[DEBUG Sync] Saved contact in DB: ${c.name || 'null'} for JID: ${c.jid}`);
      return {
        updateOne: {
          filter: { sessionId, jid: c.jid },
          update: {
            $set: {
              encryptedNumberOrJid,
              encryptedName,
              type: c.type,
              source: c.source || 'whatsapp_sync',
              createdAt: new Date()
            }
          },
          upsert: true
        }
      };
    });

    try {
      await Contact.bulkWrite(operations, { ordered: false });
    } catch (err) {
      console.error(`[WA] [${sessionId}] MongoDB bulkWrite error:`, err.message);
    }
  }

  saveContactsCacheToFile(session);
}

function cacheContacts(session, contacts) {
  for (const c of contacts || []) {
    if (!c) continue;
    queueContactForSync(session, {
      id: c.id || c.jid,
      jid: c.jid || c.id,
      name: c.name,
      notify: c.notify,
      verifiedName: c.verifiedName,
      pushName: c.pushName,
      subject: c.subject,
      source: c.source || 'whatsapp_sync'
    });
  }
}

function processIncomingChats(session, chats) {
  for (const chat of chats || []) {
    if (!chat) continue;
    queueContactForSync(session, {
      id: chat.id,
      jid: chat.id,
      name: chat.name,
      notify: chat.notify,
      verifiedName: chat.verifiedName,
      pushName: chat.pushName,
      subject: chat.subject,
      source: chat.id?.endsWith('@g.us') ? 'group_sync' : 'chat_sync'
    });
  }
}

async function handleNewMessageContact(session, message) {
  const remoteJid = message.key.remoteJid;
  if (!remoteJid || typeof remoteJid !== 'string') return;

  const jids = [];
  if (remoteJid.endsWith('@s.whatsapp.net')) {
    jids.push({ jid: remoteJid, name: message.pushName || '' });
  }
  const participant = message.key.participant;
  if (participant && typeof participant === 'string' && participant.endsWith('@s.whatsapp.net')) {
    jids.push({ jid: participant, name: message.pushName || '' });
  }

  for (const item of jids) {
    const jid = item.jid;
    const phone = jid.split('@')[0].split(':')[0];
    if (phone.length < 7) continue;

    // Check memory cache first to avoid DB queries
    if (session.contactCache[jid]) continue;

    // Check MongoDB next
    try {
      const dbContact = await Contact.findOne({ sessionId: session.sessionId, jid }).lean();
      if (dbContact) {
        const dbName = dbContact.name || '';
        session.contactCache[jid] = dbName;

        const isDbNameEmpty = !dbName;
        const hasRealName = item.name && item.name !== phone && item.name !== `+${phone}`;
        if (isDbNameEmpty && hasRealName) {
          console.log(`[WA] [${session.sessionId}] Live update contact name from message: ${item.name} (${phone})`);
          queueContactForSync(session, {
            id: jid,
            jid,
            name: item.name,
            source: 'live_message_update'
          });
        }
      } else {
        const name = item.name || null;

        console.log(`[WA] [${session.sessionId}] Auto-adding contact from message stream: ${name || 'unknown'} (${phone})`);
        queueContactForSync(session, {
          id: jid,
          jid,
          name: name,
          source: 'live_message'
        });
      }
    } catch (err) {
      console.error(`[WA] [${session.sessionId}] DB query failed in handleNewMessageContact:`, err.message);
    }
  }
}

function cacheMessages(session, messages) {
  for (const message of messages || []) {
    if (!message?.key) continue;
    handleNewMessageContact(session, message).catch(err => {
      console.error(`[WA] [${session.sessionId}] handleNewMessageContact error:`, err.message);
    });
  }
}

function searchContactsSync(sessionId, query, limit = 10) {
  const session = sessions.get(sessionId);
  if (!session) return [];
  const q = String(query || '').trim().toLowerCase();
  if (q.length < 2) return [];

  const results = [];
  for (const [jid, name] of Object.entries(session.contactCache)) {
    const isGroup = jid.endsWith('@g.us');
    const phone = isGroup ? jid : jid.split('@')[0].split(':')[0];

    const nameMatch = name && name.toLowerCase().includes(q);
    const phoneMatch = phone.includes(q);

    if (nameMatch || phoneMatch) {
      results.push({ jid, phone, name, isGroup, is_group: isGroup ? 1 : 0 });
    }
  }

  return results
    .sort((a, b) => {
      const aName = a.name || '';
      const bName = b.name || '';
      return aName.localeCompare(bName);
    })
    .slice(0, limit);
}

function importContactsToCache(sessionId, contacts) {
  const session = sessions.get(sessionId);
  if (!session) return 0;
  let imported = 0;
  for (const c of contacts) {
    const isGroup = c.phone.endsWith('@g.us');
    const jid = isGroup ? c.phone : `${c.phone}@s.whatsapp.net`;
    const name = c.name ? String(c.name).trim() : '';

    queueContactForSync(session, {
      id: jid,
      jid,
      name,
      source: c.source || 'import'
    });
    imported++;
  }
  return imported;
}

// Active contact resolver for immediate name lookup
async function resolveContactLive(sessionId, phone) {
  const session = sessions.get(sessionId);
  if (!session || session.status !== 'connected' || !session.sock) {
    return { exists: false, name: null, jid: null, isGroup: false };
  }

  const isGroup = phone.endsWith('@g.us');
  const cleaned = isGroup ? phone : phone.replace(/\D/g, '');
  const jid = isGroup ? phone : `${cleaned}@s.whatsapp.net`;

  try {
    // 1. Check cache first
    if (session.contactCache[jid]) {
      return { exists: true, name: session.contactCache[jid], jid, isGroup, source: 'cache' };
    }

    // 2. Check MongoDB next
    const dbContact = await Contact.findOne({ sessionId, jid }).lean();
    if (dbContact) {
      const storedName = db.decrypt(dbContact.encryptedName) || '';
      session.contactCache[jid] = storedName;
      const valid = isGroup || db.isValidPersonalContactName(storedName, cleaned);
      if (!valid) {
        return { exists: false, name: null, jid, isGroup, source: 'database' };
      }
      return { exists: true, name: storedName, jid: dbContact.jid || jid, isGroup, source: 'database' };
    }

    if (isGroup) {
      try {
        const metadata = await session.sock.groupMetadata(jid);
        const name = metadata.subject || '';
        if (name) {
          const trimmedName = name.trim();
          session.contactCache[jid] = trimmedName;
          await Contact.updateOne(
            { sessionId, jid },
            {
              $set: {
                encryptedNumberOrJid: db.encrypt(jid),
                encryptedName: db.encrypt(trimmedName),
                type: 'group',
                source: 'live_lookup',
                createdAt: new Date()
              }
            },
            { upsert: true }
          );
          return { exists: true, name: trimmedName, jid, isGroup: true, source: 'live_lookup' };
        }
      } catch (err) {
        console.error(`[WA] [${sessionId}] Failed to fetch group metadata live for ${jid}:`, err.message);
      }
      return { exists: false, name: null, jid: null, isGroup: true };
    }

    // 3. Active WhatsApp lookup (personal contacts)
    const results = await session.sock.onWhatsApp(jid).catch(() => []);
    const result = results?.find(r => r.exists && r.jid);
    if (!result) {
      return { exists: false, name: null, jid: null, isGroup: false };
    }

    let name = null;

    // Try multiple methods to get the name
    try {
      // Method 1: Get business profile
      const businessProfile = await session.sock.getBusinessProfile(jid).catch(() => null);
      if (businessProfile) {
        name = businessProfile.name || businessProfile.verifiedName || businessProfile.description || null;
      }
    } catch { }

    // Method 2: Check if it's in recent presence updates
    if (!name) {
      try {
        const presence = await session.sock.presenceSubscribe(jid).catch(() => null);
        if (presence?.name) {
          name = presence.name;
        }
      } catch { }
    }

    // Method 3: Use result pushName if available
    if (!name && result.pushName) {
      name = result.pushName;
    }

    // Cache the result (even if name is empty, record the verification)
    const finalName = name ? name.trim() : null;
    const isValid = db.isValidPersonalContactName(finalName, cleaned);
    if (isValid) {
      session.contactCache[jid] = finalName;
      await Contact.updateOne(
        { sessionId, jid },
        {
          $set: {
            encryptedNumberOrJid: db.encrypt(cleaned),
            encryptedName: db.encrypt(finalName),
            type: 'personal',
            source: 'live_lookup',
            createdAt: new Date()
          }
        },
        { upsert: true }
      );
    } else {
      session.contactCache[jid] = '';
    }
    saveContactsCacheToFile(session);

    return { exists: true, name: isValid ? finalName : null, jid: result.jid || jid, isGroup: false, source: 'live_lookup' };
  } catch (err) {
    console.error(`[WA] [${sessionId}] Live contact resolve error for ${cleaned}:`, err.message);
    return { exists: false, name: null, jid: null, isGroup };
  }
}

// ─── Initialise Session Socket ────────────────────────────────────────────────

async function initWhatsApp(sessionId) {
  if (!sessionId) {
    console.error('[WA] Cannot initWhatsApp: sessionId is undefined');
    return null;
  }

  // If already connected with an active socket, do not re-create socket
  const existing = sessions.get(sessionId);
  if (existing && existing.status === 'connected' && existing.sock) {
    return existing.sock;
  }

  // If initialization is already in progress, await that same promise to prevent socket collisions
  if (activeInitPromises.has(sessionId)) {
    console.log(`[WA] [${sessionId}] Initialization already running, returning active promise.`);
    return activeInitPromises.get(sessionId);
  }

  const promise = _performInitWhatsApp(sessionId);
  activeInitPromises.set(sessionId, promise);
  try {
    return await promise;
  } finally {
    activeInitPromises.delete(sessionId);
  }
}

async function _performInitWhatsApp(sessionId) {
  let session = sessions.get(sessionId);
  if (!session) {
    session = {
      sessionId,
      sock: null,
      qrBase64: null,
      pairingCode: null,
      reconnectTimer: null,
      reconnectAttempts: 0,       // tracks backoff state
      status: 'disconnected',
      connectedProfile: { name: null, phone: null, jid: null },
      contactCache: {},
      isSyncing: false,
      contactsBuffer: new Map(),
      bufferTimeout: null,
      isExplicitClosing: false,
      isPendingPairingScan: false,
      lastActivityAt: Date.now()
    };
    sessions.set(sessionId, session);
  }

  // Clear any existing reconnect timer
  if (session.reconnectTimer) {
    clearTimeout(session.reconnectTimer);
    session.reconnectTimer = null;
  }

  // CRITICAL: Close previous socket cleanly if it exists without triggering reconnect loops
  if (session.sock) {
    console.log(`[WA] [${sessionId}] Cleaning up existing socket before re-initialization.`);
    try {
      session.isExplicitClosing = true;
      session.sock.ev.removeAllListeners();
      session.sock.end();
    } catch (e) {
      console.error(`[WA] [${sessionId}] Error ending old socket:`, e.message);
    }
    session.sock = null;
    session.isExplicitClosing = false;
  }

  session.status = 'connecting';
  session.qrBase64 = null;
  session.pairingCode = null;

  session.contactCache = {};

  let sock;
  try {
    // Load contacts from MongoDB and decrypt them into in-memory cache
    try {
      // Pre-load up to 250 recent contacts into memory cache (remaining load dynamically on lookup)
      const dbContactsList = await Contact.find({ sessionId }).sort({ updatedAt: -1 }).limit(250).lean();
      for (const c of dbContactsList) {
        if (c.jid) {
          session.contactCache[c.jid] = db.decrypt(c.encryptedName) || '';
        }
      }
      console.log(`[WA] [${sessionId}] Loaded ${dbContactsList.length} contacts from MongoDB (encrypted) to memory cache.`);
    } catch (err) {
      console.error(`[WA] [${sessionId}] Failed to load contacts from MongoDB:`, err.message);
    }

    const { state, saveCreds } = await useMongoDBAuthState(sessionId);
    if (state.creds?.me?.id) {
      session.connectedProfile.phone = state.creds.me.id.split('@')[0].split(':')[0];
    }
    const version = await getOrFetchBaileysVersion();

    if (!session.messageCache) {
      session.messageCache = new Map();
    }
    if (!session.msgRetryCounterCache) {
      session.msgRetryCounterCache = new NodeCache();
    }
    if (!session.userDevicesCache) {
      session.userDevicesCache = new NodeCache({ stdTTL: 5 * 60, useClones: false });
    }

    const getMessage = async (key) => {
      try {
        if (!key?.id) return undefined;
        // 1. In-memory session cache for instant response
        if (session.messageCache?.has(key.id)) {
          return session.messageCache.get(key.id);
        }

        // Helper to revive raw message payload into proto.Message
        const reviveProtoMsg = (rawStr) => {
          try {
            const raw = typeof rawStr === 'string' ? JSON.parse(rawStr, BufferJSON.reviver) : rawStr;
            if (raw && typeof raw === 'object') {
              if (raw.messageContextInfo?.messageSecret && typeof raw.messageContextInfo.messageSecret === 'string') {
                raw.messageContextInfo.messageSecret = Buffer.from(raw.messageContextInfo.messageSecret, 'base64');
              }
              const protoMsg = proto.Message.fromObject(raw);
              session.messageCache.set(key.id, protoMsg);
              return protoMsg;
            }
          } catch (err) {
            console.error(`[WA] [${sessionId}] rawMessage deserialization error:`, err.message);
          }
          return null;
        };

        // 2. Database store lookup by primary waMessageId OR by key in rawMessageMap (for multi-media batches)
        let doc = await db.ScheduledMessage.findOne({ waMessageId: key.id }).lean();
        if (!doc) {
          doc = await db.ScheduledMessage.findOne({ [`rawMessageMap.${key.id}`]: { $exists: true } }).lean();
        }

        if (doc) {
          // Check rawMessageMap first for the specific item in a batch
          if (doc.rawMessageMap) {
            const mapVal = doc.rawMessageMap[key.id] || (typeof doc.rawMessageMap.get === 'function' && doc.rawMessageMap.get(key.id));
            if (mapVal) {
              const revived = reviveProtoMsg(mapVal);
              if (revived) return revived;
            }
          }

          // Fallback to primary rawMessage if this key matches waMessageId
          if (doc.rawMessage && doc.waMessageId === key.id) {
            const revived = reviveProtoMsg(doc.rawMessage);
            if (revived) return revived;
          }

          if (doc.pollData && doc.pollData.question) {
            const validOptions = (doc.pollData.options || []).map(o => String(o).trim()).filter(Boolean);
            const pollCreation = {
              name: String(doc.pollData.question).trim(),
              selectableOptionsCount: doc.pollData.allowMultiple ? 0 : 1,
              options: validOptions.map(optionName => ({ optionName }))
            };
            const protoMsg = proto.Message.fromObject({
              messageContextInfo: {
                messageSecret: require('crypto').randomBytes(32)
              },
              ...(doc.pollData.allowMultiple
                ? { pollCreationMessage: pollCreation }
                : { pollCreationMessageV3: pollCreation })
            });
            session.messageCache.set(key.id, protoMsg);
            return protoMsg;
          }

          if (doc.mediaType) {
            // Do not fabricate an empty media protobuf without url/mediaKey on retry;
            // only fall back to text if no mediaType is set.
            return undefined;
          }

          const text = db.decrypt(doc.encryptedMessageText);
          if (text) {
            const msgObj = proto.Message.fromObject({ conversation: text });
            session.messageCache.set(key.id, msgObj);
            return msgObj;
          }
        }
      } catch (e) {
        console.warn(`[WA] [${sessionId}] getMessage retry failed for ${key?.id}:`, e.message);
      }
      return undefined;
    };

    sock = makeWASocket({
      version,
      logger,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, logger),
      },
      msgRetryCounterCache: session.msgRetryCounterCache,
      userDevicesCache: session.userDevicesCache,
      getMessage,
      printQRInTerminal: false,
      browser: Browsers.ubuntu('Chrome'),
      syncFullHistory: false,
      generateHighQualityLinkPreview: false,
      markOnlineOnConnect: true,
      keepAliveIntervalMs: 15_000,
      retryRequestDelayMs: 250,
      connectTimeoutMs: 30_000,
      defaultQueryTimeoutMs: 60_000,
      emitOwnEvents: true,
    });

    session.sock = sock;

    // ── Persist credentials ─────────────────────────────────────────────────
    sock.ev.on('creds.update', saveCreds);
  } catch (initErr) {
    console.error(`[WA] [${sessionId}] Initialization error:`, initErr.message);
    session.sock = null;
    const hasCreds = Boolean(session.connectedProfile?.phone) || await hasSavedCredentials(sessionId).catch(() => false);
    if (hasCreds) {
      session.status = 'connecting';
      session.reconnectAttempts = (session.reconnectAttempts || 0) + 1;
      const delay = Math.min(RECONNECT_BASE_DELAY_MS * Math.pow(1.5, Math.min(session.reconnectAttempts - 1, 4)), RECONNECT_MAX_DELAY_MS);
      if (session.reconnectTimer) clearTimeout(session.reconnectTimer);
      session.reconnectTimer = setTimeout(() => {
        initWhatsApp(sessionId).catch(err => console.error(`[WA] [${sessionId}] Recovery init error:`, err.message));
      }, delay);
    } else {
      session.status = 'disconnected';
    }
    return null;
  }

  // ── Delivery & Read receipts ──────────────────────────────────────────────
  sock.ev.on('messages.update', (updates) => {
    for (const { key, update } of updates) {
      if (!key?.id) continue;
      const statusNum = typeof update?.status === 'number' ? update.status : null;
      if (statusNum === 0) {
        console.warn(`[WA] [${sessionId}] ⚠️ Message status ERROR for ${key.remoteJid} id=${key.id}`, update.messageStubParameters || '');
      }
      // 3 = DELIVERY_ACK, 4 = READ, 5 = PLAYED
      const receiptStatus = statusNum >= 4 ? 'read' : statusNum === 3 ? 'delivered' : null;
      if (receiptStatus && messageStatusListener) {
        const currentPhone = session.connectedProfile.phone || getPhoneFromSession(sessionId);
        if (currentPhone) {
          Promise.resolve(messageStatusListener(currentPhone, key.id, receiptStatus))
            .catch((err) => console.error(`[WA] [${sessionId}] Receipt persistence error:`, err.message));
        }
      }
    }
  });

  // ── Personal 1-on-1 ACK error & Retry self-healing (leaves Groups untouched) ──
  const isProdNs = process.env.NODE_ENV === 'production';
  const activeAuthNs = isProdNs ? `prod_${sessionId}` : `dev_${sessionId}`;
  const personalRetryHealTracker = new Map();

  sock.ws.on('CB:ack,class:message', (node) => {
    const attrs = node?.attrs;
    if (!attrs?.error) return;
    console.warn(`[WA] [${sessionId}] ⚠️ Server ACK error=${attrs.error} to=${attrs.from} recipient=${attrs.recipient || ''} id=${attrs.id}`);
    if (attrs.from && !isJidGroup(attrs.from)) {
      const targetUser = jidDecode(attrs.from)?.user;
      if (targetUser) session.userDevicesCache?.del(targetUser);
    }
  });

  sock.ws.on('CB:receipt', async (node) => {
    try {
      const attrs = node?.attrs || {};
      if (attrs.type !== 'retry') return;

      const fromJid = attrs.from || '';
      if (!fromJid || isJidGroup(fromJid) || fromJid === 'status@broadcast') return;

      const retryChild = Array.isArray(node.content) ? node.content.find((c) => c?.tag === 'retry') : null;
      const retryCount = Number(retryChild?.attrs?.count || 1);
      const participantJid = attrs.participant || fromJid;
      const recipientJid = attrs.recipient || '';
      const msgId = attrs.id || '';

      console.warn(
        `[WA] [${sessionId}] ↻ Personal retry #${retryCount} id=${msgId} from=${fromJid} participant=${participantJid} recipient=${recipientJid}`
      );

      // Invalidate cached device lists so fresh companion devices/key-indexes are fetched
      for (const j of [fromJid, participantJid, recipientJid, sock.authState?.creds?.me?.id, sock.authState?.creds?.me?.lid]) {
        const u = j ? jidDecode(j)?.user : null;
        if (u) session.userDevicesCache?.del(u);
      }

      const myId = sock.authState?.creds?.me?.id || '';
      const myLid = sock.authState?.creds?.me?.lid || '';
      const isParticipantMeLid = Boolean(myLid && participantJid.includes('@lid') && areJidsSameUser(participantJid, myLid));
      const isFromLid = fromJid.includes('@lid') || participantJid.includes('@lid');

      // Baileys 6.7.24 drops/corrupts retries when a personal retry arrives with @lid for one of our own devices
      // or with a mixed @lid participant + PN recipient: relayMessage checks `user === meUser` (PN) and rewrites `@lid` -> `@s.whatsapp.net`.
      const targetRemoteJid = recipientJid || (!isParticipantMeLid ? fromJid : '');
      const isBaileysLidBugCase = Boolean(
        isParticipantMeLid ||
        (isFromLid && recipientJid && !recipientJid.includes('@lid')) ||
        (isFromLid && !myLid)
      );
      if (isBaileysLidBugCase && targetRemoteJid && !isJidGroup(targetRemoteJid) && msgId) {
        const cachedMsg = await getMessage({ id: msgId, remoteJid: targetRemoteJid, fromMe: true }).catch(() => null);
        if (cachedMsg) {
          const healKey = `lid:${msgId}:${participantJid}`;
          if (!personalRetryHealTracker.has(healKey)) {
            personalRetryHealTracker.set(healKey, Date.now());
            setTimeout(() => personalRetryHealTracker.delete(healKey), 60_000);
            setTimeout(async () => {
              try {
                const normalizedTarget = targetRemoteJid.includes('@s.whatsapp.net')
                  ? jidNormalizedUser(targetRemoteJid)
                  : targetRemoteJid;
                const isPollRetry = Boolean(
                  cachedMsg.pollCreationMessage ||
                  cachedMsg.pollCreationMessageV2 ||
                  cachedMsg.pollCreationMessageV3
                );
                await sock.relayMessage(normalizedTarget, cachedMsg, {
                  messageId: msgId,
                  useUserDevicesCache: false,
                  ...(isPollRetry ? { additionalNodes: [{ tag: 'meta', attrs: { polltype: 'creation' } }] } : {})
                });
                console.log(`[WA] [${sessionId}] ✓ Re-relayed @lid retry fallback for id=${msgId} -> ${normalizedTarget}`);
              } catch (lidErr) {
                console.warn(`[WA] [${sessionId}] @lid retry fallback note for ${msgId}:`, lidErr.message);
              }
            }, 350);
          }
        }
      }

      // If retry #2+ still happens for a personal peer/device, purge its stale Signal session(s)
      // after Baileys' current transaction settles (clears BOTH makeCacheableSignalKeyStore RAM cache AND MongoDB)
      if (retryCount >= 2) {
        const decodedP = jidDecode(participantJid);
        if (decodedP?.user) {
          const healSessionKey = `sess:${decodedP.user}:${decodedP.device ?? 0}`;
          const lastHealedAt = personalRetryHealTracker.get(healSessionKey) || 0;
          if (Date.now() - lastHealedAt > 15_000) {
            personalRetryHealTracker.set(healSessionKey, Date.now());
            setTimeout(async () => {
              try {
                const userPrefixes = [decodedP.user];
                const decodedTarget = targetRemoteJid ? jidDecode(targetRemoteJid) : null;
                if (decodedTarget?.user && !userPrefixes.includes(decodedTarget.user)) {
                  userPrefixes.push(decodedTarget.user);
                }
                if (isParticipantMeLid && myId) {
                  const myUser = jidDecode(myId)?.user;
                  if (myUser && !userPrefixes.includes(myUser)) userPrefixes.push(myUser);
                }
                const regexPattern = `^session:(${userPrefixes.map(u => u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\.`;
                const staleDocs = await db.AuthSession.find({
                  sessionId: activeAuthNs,
                  key: { $regex: regexPattern }
                }).select('key').lean();

                const sessionClearMap = {
                  [`${decodedP.user}.${decodedP.device || 0}`]: null
                };
                for (const d of staleDocs || []) {
                  if (d?.key?.startsWith('session:')) {
                    sessionClearMap[d.key.slice('session:'.length)] = null;
                  }
                }
                await sock.authState?.keys?.set?.({ session: sessionClearMap });
                console.warn(`[WA] [${sessionId}] 🧹 Purged ${Object.keys(sessionClearMap).length} stale personal Signal session(s) for ${userPrefixes.join(', ')} after retry #${retryCount}`);
              } catch (healErr) {
                console.warn(`[WA] [${sessionId}] Stale session purge note:`, healErr.message);
              }
            }, 600);
          }
        }
      }
    } catch (cbErr) {
      console.warn(`[WA] [${sessionId}] CB:receipt handler note:`, cbErr.message);
    }
  });

  sock.ev.on('message-receipt.update', (receipts) => {
    for (const { key, receipt } of receipts) {
      if (!key?.id) continue;
      const receiptStatus = receipt?.readTimestamp ? 'read' : receipt?.receiptTimestamp ? 'delivered' : null;
      if (receiptStatus && messageStatusListener) {
        const currentPhone = session.connectedProfile.phone || getPhoneFromSession(sessionId);
        if (currentPhone) {
          Promise.resolve(messageStatusListener(currentPhone, key.id, receiptStatus))
            .catch((err) => console.error(`[WA] [${sessionId}] Group receipt persistence error:`, err.message));
        }
      }
    }
  });

  sock.ev.on('messages.upsert', ({ messages: upsertedMessages }) => {
    if (!session.messageCache) session.messageCache = new Map();
    for (const msg of upsertedMessages || []) {
      if (msg.key?.id && msg.message) {
        session.messageCache.set(msg.key.id, msg.message);
      }
    }
    if (session.messageCache.size > 2000) {
      const overflow = session.messageCache.size - 2000;
      for (let i = 0; i < overflow; i++) {
        const oldestKey = session.messageCache.keys().next().value;
        session.messageCache.delete(oldestKey);
      }
    }
  });

  // ── Connection events ─────────────────────────────────────────────────────
  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    // New QR code emitted
    if (qr) {
      session.isPendingPairingScan = true;
      try {
        session.qrBase64 = await QRCode.toDataURL(qr, { margin: 2, scale: 6 });
        session.status = 'qr_ready';
        console.log(`[WA] [${sessionId}] QR code generated — waiting for scan.`);
      } catch (err) {
        console.error(`[WA] [${sessionId}] QR generation error:`, err.message);
      }
    }

    if (connection === 'open') {
      const wasPendingScan = Boolean(
        session.qrBase64 ||
        session.pairingCode ||
        session.status === 'qr_ready' ||
        session.isPendingPairingScan
      );
      session.isPendingPairingScan = false;
      session.status = 'connected';
      session.qrBase64 = null;
      session.pairingCode = null;
      session.isSyncing = true;
      // Reset backoff counter and any timers on successful connection
      session.reconnectAttempts = 0;
      if (session.reconnectTimer) {
        clearTimeout(session.reconnectTimer);
        session.reconnectTimer = null;
      }

      // Record analytics ONLY for genuine new user QR scans (NEVER on server restarts or reconnects)
      if (wasPendingScan) {
        try {
          db.recordAnalyticsEvent('whatsappConnected', sessionId).catch(() => {});
        } catch (analyticsErr) {
          // Safe, non-blocking
        }
      }

      if (session.contactsBuffer) {
        session.contactsBuffer.clear();
      }
      if (session.pendingContactResolutions) {
        session.pendingContactResolutions.clear();
      }

      const groupSyncPromise = (async () => {
        try {
          const now = Date.now();
          const lastSync = session.lastGroupSyncTime || 0;
          if (now - lastSync < 10 * 60 * 1000) {
            console.log(`[WA] [${sessionId}] Skipping group sync (throttled 10m)`);
            return;
          }
          session.lastGroupSyncTime = now;
          await new Promise(r => setTimeout(r, 4000));
          console.log(`[WA] [${sessionId}] Fetching groups for single-pass sync...`);
          const groups = await sock.groupFetchAllParticipating().catch(() => ({}));
          const groupContacts = [];
          for (const [id, metadata] of Object.entries(groups)) {
            const subject = metadata.subject || metadata.name || '';
            if (subject) {
              groupContacts.push({
                id,
                name: subject.trim(),
                isGroup: true,
                source: 'group_sync'
              });
            }
          }
          if (groupContacts.length > 0) {
            console.log(`[WA] [${sessionId}] Syncing ${groupContacts.length} groups on connection.`);
            cacheContacts(session, groupContacts);
            await flushContactsBuffer(session);
          }
        } catch (groupErr) {
          console.error(`[WA] [${sessionId}] Failed to sync groups on connection:`, groupErr.message);
        }
      })();

      const timeoutPromise = new Promise((resolve) => {
        setTimeout(() => {
          console.warn(`[WA] [${sessionId}] Group sync timed out after 30s safety abort.`);
          resolve();
        }, 30000);
      });

      Promise.race([groupSyncPromise, timeoutPromise]).finally(() => {
        console.log(`[WA] [${sessionId}] Group sync finished or aborted. Halting background sync.`);
        session.isSyncing = false;
      });

      try {
        await updateConnectedProfile(sessionId);
        const currentPhone = session.connectedProfile.phone;
        console.log(`[WA] [${sessionId}] Connected as: ${session.connectedProfile.name || session.connectedProfile.phone} (+${currentPhone})`);

        // Ensure fresh pre-keys so newly messaged personal contacts never see "Waiting for this message"
        if (typeof sock.uploadPreKeysToServerIfRequired === 'function') {
          sock.uploadPreKeysToServerIfRequired().catch(e => console.warn(`[WA] [${sessionId}] Pre-keys check:`, e.message));
        } else if (typeof sock.uploadPreKeys === 'function') {
          sock.uploadPreKeys(30).catch(e => console.warn(`[WA] [${sessionId}] Pre-keys refresh:`, e.message));
        }

        // Enforce 1 WhatsApp Phone per User Account Link
        if (sessionId.startsWith('user_acc_') && currentPhone) {
          const accountId = sessionId.replace('user_acc_', '');
          try {
            const account = await db.AuthAccount.findById(accountId);
            if (account) {
              const cleanPhone = String(currentPhone).replace(/\D/g, '');
              const existingPhone = String(account.linkedWhatsAppPhone || '').replace(/\D/g, '');
              const isSamePhone = !existingPhone ||
                existingPhone === cleanPhone ||
                existingPhone.endsWith(cleanPhone) ||
                cleanPhone.endsWith(existingPhone) ||
                (existingPhone.length >= 10 && cleanPhone.length >= 10 && existingPhone.slice(-10) === cleanPhone.slice(-10));

              if (isSamePhone) {
                if (!account.linkedWhatsAppPhone || account.linkedWhatsAppPhone !== cleanPhone) {
                  account.linkedWhatsAppPhone = cleanPhone;
                  account.linkedWhatsAppJid = session.connectedProfile.jid || `${cleanPhone}@s.whatsapp.net`;
                  account.linkedWhatsAppAt = new Date();
                  await account.save();
                  console.log(`[WA] [Account Link] Account ${accountId} locked to WhatsApp phone +${cleanPhone}`);
                  db.recordAnalyticsEvent('whatsappConnected', sessionId).catch(() => {});
                }
              } else {
                console.log(`[WA] [Account Link Update] Account ${accountId} re-linked to new WhatsApp phone +${cleanPhone} (previously +${existingPhone})`);
                account.linkedWhatsAppPhone = cleanPhone;
                account.linkedWhatsAppJid = session.connectedProfile.jid || `${cleanPhone}@s.whatsapp.net`;
                account.linkedWhatsAppAt = new Date();
                await account.save();
                db.recordAnalyticsEvent('whatsappConnected', sessionId).catch(() => {});
              }
            }
          } catch (accErr) {
            console.error(`[WA] Error validating account phone link for ${accountId}:`, accErr.message);
          }
        }
      } catch (err) {
        console.error(`[WA] [${sessionId}] Could not read connected profile:`, err.message);
      }
    }

    if (connection === 'close') {
      if (session.isExplicitClosing) {
        console.log(`[WA] [${sessionId}] Connection closed explicitly, skipping auto-reconnect.`);
        return;
      }

      const code = lastDisconnect?.error?.output?.statusCode;
      const errMsg = lastDisconnect?.error?.message || '';
      console.log(`[WA] [${sessionId}] Connection closed. Code: ${code}${errMsg ? ` (${errMsg})` : ''}`);

      const { loggedOut, restartRequired, connectionReplaced } = DisconnectReason;

      if (code === loggedOut) {
        // User explicitly logged out / unlinked from mobile device
        console.log(`[WA] [${sessionId}] Disconnected (loggedOut/401) — user explicitly unlinked or logged out.`);
        session.status = 'disconnected';
        session.connectedProfile = { name: null, phone: null, jid: null };
        session.isSyncing = false;
        session.reconnectAttempts = 0;
        session.sock = null;
        clearSession(sessionId).catch((err) => console.error(`[WA] [${sessionId}] Error clearing loggedOut session:`, err.message));
        return;
      }

      if (code === connectionReplaced || code === 440) {
        console.log(`[WA] [${sessionId}] Connection replaced by another session/client (code 440). Halting auto-reconnect to prevent collision loop.`);
        session.status = 'disconnected';
        session.isSyncing = false;
        if (session.reconnectTimer) clearTimeout(session.reconnectTimer);
        return;
      }

      // If restartRequired (515), WhatsApp requests immediate stream restart
      if (code === restartRequired || code === 515) {
        console.log(`[WA] [${sessionId}] Restart required (code 515) — reconnecting immediately.`);
        session.status = 'connecting';
        if (session.reconnectTimer) clearTimeout(session.reconnectTimer);
        session.reconnectTimer = setTimeout(() => {
          initWhatsApp(sessionId).catch(err => console.error(`[WA] [${sessionId}] Restart error:`, err.message));
        }, 300);
        return;
      }

      // Increment backoff counter
      session.reconnectAttempts = (session.reconnectAttempts || 0) + 1;

      // 405 Connection Failure (or repeated disconnects) usually means WhatsApp bumped its WA Web client revision.
      // Invalidate the cached version so the next attempt fetches the latest live version immediately.
      if (code === 405 || session.reconnectAttempts % 3 === 0) {
        console.warn(`[WA] [${sessionId}] Refreshing WA Web version cache (close code: ${code}, attempt #${session.reconnectAttempts}).`);
        invalidateBaileysVersionCache();
      }

      // Transient disconnect (network glitch, 405 version mismatch, 408/428, badSession 500, stream error):
      // Keep connected profile intact so frontend UI does not flash "logged out" / QR code.
      session.status = 'connecting';
      session.isSyncing = false;

      const maxDelay = session.reconnectAttempts >= 6 ? 30_000 : RECONNECT_MAX_DELAY_MS;
      const backoffDelay = code === 405 && session.reconnectAttempts <= 2
        ? 1_500
        : Math.min(
            RECONNECT_BASE_DELAY_MS * Math.pow(1.5, Math.min(session.reconnectAttempts - 1, 4)),
            maxDelay
          );

      console.log(`[WA] [${sessionId}] Session closed (code: ${code}). Reconnect attempt #${session.reconnectAttempts} in ${backoffDelay / 1000}s…`);

      if (session.reconnectTimer) clearTimeout(session.reconnectTimer);
      session.reconnectTimer = setTimeout(() => {
        initWhatsApp(sessionId).catch(err => console.error(`[WA] [${sessionId}] Auto-reconnect error:`, err.message));
      }, backoffDelay);
    }
  });

  // ── Contacts update — populate name cache ────────────────────────────────
  sock.ev.on('contacts.update', (contacts) => {
    let contactsList = Array.isArray(contacts) ? contacts : (contacts?.contacts || []);
    if (!ENABLE_PERSONAL_CONTACT_SYNC) {
      contactsList = contactsList.filter(c => {
        const jid = c?.id || c?.jid;
        return !jid || !jid.endsWith('@s.whatsapp.net');
      });
    }
    console.log(`[WA] [${sessionId}] contacts.update event: ${contactsList.length} contacts`);
    for (const c of contactsList) {
      if (!c) continue;
      const rawName = c.name || c.notify || c.pushName || c.verifiedName || '';
      console.log(`[DEBUG Sync] Raw name from WhatsApp: ${rawName} for JID: ${c.id || c.jid}`);
    }
    cacheContacts(session, contactsList);
  });

  sock.ev.on('contacts.upsert', (contacts) => {
    let contactsList = Array.isArray(contacts) ? contacts : (contacts?.contacts || []);
    if (!ENABLE_PERSONAL_CONTACT_SYNC) {
      contactsList = contactsList.filter(c => {
        const jid = c?.id || c?.jid;
        return !jid || !jid.endsWith('@s.whatsapp.net');
      });
    }
    console.log(`[WA] [${sessionId}] contacts.upsert event: ${contactsList.length} contacts`);
    for (const c of contactsList) {
      if (!c) continue;
      const rawName = c.name || c.notify || c.pushName || c.verifiedName || '';
      console.log(`[DEBUG Sync] Raw name from WhatsApp: ${rawName} for JID: ${c.id || c.jid}`);
    }
    cacheContacts(session, contactsList);
  });

  sock.ev.on('contacts.set', (payload) => {
    let contactsList = Array.isArray(payload) ? payload : (payload?.contacts || []);
    if (!ENABLE_PERSONAL_CONTACT_SYNC) {
      contactsList = contactsList.filter(c => {
        const jid = c?.id || c?.jid;
        return !jid || !jid.endsWith('@s.whatsapp.net');
      });
    }
    console.log(`[WA] [${sessionId}] contacts.set event: ${contactsList.length} contacts`);
    for (const c of contactsList) {
      if (!c) continue;
      const rawName = c.name || c.notify || c.pushName || c.verifiedName || '';
      console.log(`[DEBUG Sync] Raw name from WhatsApp: ${rawName} for JID: ${c.id || c.jid}`);
    }
    cacheContacts(session, contactsList);
  });

  sock.ev.on('chats.upsert', (chats) => {
    const chatsList = Array.isArray(chats) ? chats : (chats?.chats || []);
    console.log(`[WA] [${sessionId}] chats.upsert event: ${chatsList.length} chats`);
    processIncomingChats(session, chatsList);
  });

  sock.ev.on('chats.set', (payload) => {
    const chatsList = Array.isArray(payload) ? payload : (payload?.chats || []);
    console.log(`[WA] [${sessionId}] chats.set event: ${chatsList.length} chats`);
    processIncomingChats(session, chatsList);
  });

  sock.ev.on('chats.update', (chats) => {
    const chatsList = Array.isArray(chats) ? chats : (chats?.chats || []);
    console.log(`[WA] [${sessionId}] chats.update event: ${chatsList.length} chats`);
    processIncomingChats(session, chatsList);
  });

  sock.ev.on('messaging-history.set', (payload) => {
    const chats = payload?.chats || [];
    let contacts = payload?.contacts || [];
    let messages = payload?.messages || [];
    
    if (!ENABLE_PERSONAL_CONTACT_SYNC) {
      contacts = contacts.filter(c => {
        const jid = c?.id || c?.jid;
        return !jid || !jid.endsWith('@s.whatsapp.net');
      });
      messages = messages.filter(m => {
        const remoteJid = m?.key?.remoteJid;
        return !remoteJid || !remoteJid.endsWith('@s.whatsapp.net');
      });
    }

    console.log(`[WA] [${sessionId}] messaging-history.set: ${chats.length} chats, ${contacts.length} contacts`);
    session.isSyncing = false; // Syncing finished!
    if (chats.length > 0) processIncomingChats(session, chats);
    if (contacts.length > 0) cacheContacts(session, contacts);
    console.log(`[WA] [${sessionId}] Initial history sync completed. Total cached contacts: ${Object.keys(session.contactCache).length}`);
  });

  sock.ev.on('groups.upsert', (groups) => {
    console.log(`[WA] [${sessionId}] groups.upsert event: ${(groups || []).length} groups`);
    const groupContacts = [];
    for (const group of groups || []) {
      if (group.id && group.subject) {
        groupContacts.push({
          id: group.id,
          name: group.subject.trim(),
          isGroup: true
        });
      }
    }
    if (groupContacts.length > 0) {
      cacheContacts(session, groupContacts);
    }
  });

  sock.ev.on('groups.update', (updates) => {
    console.log(`[WA] [${sessionId}] groups.update event: ${(updates || []).length} updates`);
    const groupContacts = [];
    for (const update of updates || []) {
      if (update.id && update.subject) {
        groupContacts.push({
          id: update.id,
          name: update.subject.trim(),
          isGroup: true
        });
      }
    }
    if (groupContacts.length > 0) {
      cacheContacts(session, groupContacts);
    }
  });

  return sock;
}

// ─── Bootstrap Saved Sessions ─────────────────────────────────────────────────

async function bootstrapSessions() {
  try {
    const isProd = process.env.NODE_ENV === 'production';
    const expectedPrefix = isProd ? 'prod_' : 'dev_';
    
    // Find sessions that actually have upcoming pending messages
    const pendingMsgs = await db.ScheduledMessage.find({ status: 'pending' }).select('sessionId').lean();
    const prioritySessionIds = new Set(pendingMsgs.map(m => m.sessionId));

    // Also include recently active users (seen in last 2 hours)
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const recentUsers = await db.User.find({ lastSeenAt: { $gte: twoHoursAgo } }).select('sessionId').lean();
    recentUsers.forEach(u => prioritySessionIds.add(u.sessionId));

    // Find all stored session creds in the current environment
    const credDocs = await db.AuthSession.find({
      sessionId: { $regex: `^${expectedPrefix}` },
      key: 'creds'
    }).lean();

    console.log(`[WA] Stored creds found: ${credDocs.length}. Urgent/priority sessions: ${prioritySessionIds.size}.`);

    let count = 0;
    const MAX_BOOTSTRAP_SESSIONS = 3; // Keep RAM well below 512MB Render limit

    for (const doc of credDocs) {
      if (count >= MAX_BOOTSTRAP_SESSIONS) break;
      try {
        if (!doc.value) continue;
        const creds = JSON.parse(doc.value, BufferJSON.reviver);
        // Only bootstrap sessions that were actually paired/registered
        if (creds && (creds.me?.id || creds.registered)) {
          const originalSessionId = doc.sessionId.substring(expectedPrefix.length);
          
          // Only pre-warm if this session is priority or if no priority sessions exist
          const shouldWarm = prioritySessionIds.has(originalSessionId) || prioritySessionIds.size === 0;
          if (shouldWarm) {
            console.log(`[WA] Bootstrapping priority authenticated session: ${originalSessionId}`);
            count++;
            // Stagger session inits by 1000ms so they don't spike CPU or RAM simultaneously
            await new Promise((r) => setTimeout(r, 1000));
            initWhatsApp(originalSessionId).catch((err) => {
              console.error(`[WA] Error bootstrapping session ${originalSessionId}:`, err.message);
            });
          }
        }
      } catch (parseErr) {
        console.warn(`[WA] Could not parse creds for session doc ${doc.sessionId}:`, parseErr.message);
      }
    }
    console.log(`[WA] Pre-warmed ${count} priority sessions (remaining sessions load on demand with zero RAM waste).`);

    // Purge orphaned/abandoned unauthenticated guest sessions older than 48 hours to keep MongoDB clean
    const cutoffDate = new Date(Date.now() - 48 * 60 * 60 * 1000);
    const staleDocs = await db.AuthSession.find({
      key: 'creds',
      createdAt: { $lt: cutoffDate }
    }).lean();

    for (const stale of staleDocs) {
      try {
        const c = JSON.parse(stale.value, BufferJSON.reviver);
        if (!c?.me?.id && !c?.registered) {
          await db.AuthSession.deleteMany({ sessionId: stale.sessionId });
        }
      } catch (_) {}
    }
  } catch (err) {
    console.error(`[WA] Error bootstrapping sessions from MongoDB:`, err.message);
  }
}

// ─── Pairing code ─────────────────────────────────────────────────────────────

async function requestPairingCode(sessionId, phoneNumber) {
  console.log(`[WA] [${sessionId}] Stopping existing socket and clearing old credentials before requesting pairing code`);

  let session = sessions.get(sessionId);
  if (session) {
    if (session.sock) {
      try {
        session.sock.ev.removeAllListeners();
        session.sock.end();
      } catch (e) {
        console.error(`[WA] [${sessionId}] Error ending old socket:`, e.message);
      }
      session.sock = null;
    }
    if (session.reconnectTimer) {
      clearTimeout(session.reconnectTimer);
      session.reconnectTimer = null;
    }
  }

  const cleaned = String(phoneNumber || '').replace(/\D/g, '').replace(/^0+/, '');
  if (!cleaned || cleaned.length < 7 || cleaned.length > 15) {
    throw new Error('Invalid phone number. Include country code without + or leading 0.');
  }

  await clearSession(sessionId);

  await initWhatsApp(sessionId);

  // Wait dynamically until Baileys socket finishes handshake and reaches QR/open WS state (up to 15s)
  for (let w = 0; w < 60; w++) {
    session = sessions.get(sessionId);
    if (session?.status === 'connected') throw new Error('Already connected to WhatsApp.');
    if (session?.sock?.ws?.isOpen && (session.qrBase64 || session.status === 'qr_ready')) {
      break;
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  session = sessions.get(sessionId);
  if (!session?.sock) {
    throw new Error('WhatsApp socket failed to initialize. Please try again in a moment.');
  }
  if (session.status === 'connected') throw new Error('Already connected to WhatsApp.');

  try {
    const code = await session.sock.requestPairingCode(cleaned);
    session.pairingCode = code;
    session.isPendingPairingScan = true;
    session.status = 'qr_ready';
    console.log(`[WA] [${sessionId}] Pairing code for ${cleaned}: ${code}`);
    return code;
  } catch (err) {
    console.error(`[WA] [${sessionId}] Pairing code error:`, err.message);
    throw err;
  }
}

// ─── Fetch contact name ───────────────────────────────────────────────────────

async function getContactName(sessionId, phone) {
  const resolved = await resolveContactLive(sessionId, phone);
  return resolved.name;
}

function getContactNameSync(sessionId, phone) {
  const session = sessions.get(sessionId);
  if (!session) return null;
  const isGroup = phone.endsWith('@g.us');
  const jid = isGroup ? phone : `${phone.replace(/\D/g, '')}@s.whatsapp.net`;
  return session.contactCache[jid] || null;
}

function getAllContacts(sessionId) {
  const session = sessions.get(sessionId);
  if (!session) return [];
  return Object.entries(session.contactCache)
    .filter(([jid]) => jid.endsWith('@s.whatsapp.net') || jid.endsWith('@g.us'))
    .map(([jid, name]) => {
      const isGroup = jid.endsWith('@g.us');
      const phone = isGroup ? jid : jid.split('@')[0].split(':')[0];
      return { jid, phone, name, isGroup };
    });
}

// ─── Send message ─────────────────────────────────────────────────────────────

async function sendMessage(sessionId, phone, text, mediaType = null, mediaData = null, mediaName = null, pollData = null, explicitMentions = [], fallbackMedia = null) {
  const session = await getEffectiveSessionAsync(sessionId);
  if (!session || session.status !== 'connected' || !session.sock) {
    throw new Error('WhatsApp is not connected for this session.');
  }

  const isStatus = phone === 'status@broadcast' || phone === 'status' || phone.includes('broadcast');
  const isGroup = phone.endsWith('@g.us');
  const jid = isStatus
    ? 'status@broadcast'
    : isGroup
    ? phone
    : await resolveRecipientJid(sessionId, phone.replace(/\D/g, ''));

  try {
    let messagePayload;

    if (mediaType === 'poll' || (pollData && pollData.question)) {
      const poll = pollData || (typeof mediaData === 'object' ? mediaData : null);
      if (poll && poll.question) {
        const rawOptions = Array.isArray(poll.options) ? poll.options : [];
        const validOptions = rawOptions.map(o => String(o).trim()).filter(Boolean);
        console.log(`[WA] [${sessionId}] Delivering WhatsApp Poll to ${jid}: "${poll.question}" (${validOptions.length} options, allowMultiple: ${Boolean(poll.allowMultiple)})`);
        messagePayload = {
          poll: {
            name: String(poll.question).trim(),
            values: validOptions.length >= 2 ? validOptions : ['Yes', 'No'],
            selectableCount: poll.allowMultiple ? 0 : 1
          }
        };
      } else {
        console.warn(`[WA] [${sessionId}] Warning: mediaType is poll but poll question is missing:`, poll);
        messagePayload = { text: text || '' };
      }
    } else if (mediaType && (mediaData || fallbackMedia)) {
      let buffer;
      let detectedMime = null;
      const targetPayload = mediaData || fallbackMedia;

      if (typeof targetPayload === 'string' && targetPayload.startsWith('disk:')) {
        buffer = await readMediaBuffer(targetPayload, fallbackMedia);
        const lowerPath = (targetPayload || fallbackMedia || '').toLowerCase();
        if (lowerPath.endsWith('.jpg') || lowerPath.endsWith('.jpeg')) detectedMime = 'image/jpeg';
        else if (lowerPath.endsWith('.png')) detectedMime = 'image/png';
        else if (lowerPath.endsWith('.webp')) detectedMime = 'image/webp';
        else if (lowerPath.endsWith('.mp4')) detectedMime = mediaType === 'audio' ? 'audio/mp4' : 'video/mp4';
        else if (lowerPath.endsWith('.m4a')) detectedMime = 'audio/mp4';
        else if (lowerPath.endsWith('.mp3')) detectedMime = 'audio/mpeg';
        else if (lowerPath.endsWith('.ogg') || lowerPath.endsWith('.opus')) detectedMime = 'audio/ogg; codecs=opus';
        else if (lowerPath.endsWith('.wav')) detectedMime = 'audio/wav';
        else if (lowerPath.endsWith('.aac')) detectedMime = 'audio/aac';
        else if (lowerPath.endsWith('.webm')) detectedMime = 'audio/webm';
        else if (lowerPath.endsWith('.pdf')) detectedMime = 'application/pdf';
      } else if (typeof targetPayload === 'string' && (targetPayload.startsWith('http://') || targetPayload.startsWith('https://'))) {
        const axios = require('axios');
        const res = await axios.get(targetPayload, { responseType: 'arraybuffer', timeout: 30000 });
        buffer = Buffer.from(res.data);
        detectedMime = res.headers['content-type'] || null;
      } else if (typeof targetPayload === 'string' && targetPayload.startsWith('data:')) {
        const commaIdx = targetPayload.indexOf(',');
        if (commaIdx !== -1) {
          const header = targetPayload.slice(0, commaIdx);
          const mimeMatch = header.match(/data:([^;]+)/);
          if (mimeMatch) {
            detectedMime = mimeMatch[1].trim();
          }
          const rawBase64 = targetPayload.slice(commaIdx + 1).replace(/\s+/g, '');
          buffer = Buffer.from(rawBase64, 'base64');
        } else {
          buffer = Buffer.from(targetPayload.replace(/\s+/g, ''), 'base64');
        }
      } else if (Buffer.isBuffer(targetPayload)) {
        buffer = targetPayload;
      } else if (typeof targetPayload === 'string') {
        buffer = Buffer.from(targetPayload.replace(/\s+/g, ''), 'base64');
      }

      if (!buffer || buffer.length === 0) {
        throw new Error(`Media buffer for ${mediaType} could not be parsed.`);
      }

      if (mediaType === 'image') {
        let imgMime = detectedMime || 'image/jpeg';
        if (mediaName && mediaName.toLowerCase().endsWith('.png')) imgMime = 'image/png';
        else if (mediaName && mediaName.toLowerCase().endsWith('.webp')) imgMime = 'image/webp';
        else if (mediaName && (mediaName.toLowerCase().endsWith('.jpg') || mediaName.toLowerCase().endsWith('.jpeg'))) imgMime = 'image/jpeg';

        messagePayload = {
          image: buffer,
          caption: text || '',
          mimetype: imgMime
        };
      } else if (mediaType === 'video') {
        messagePayload = {
          video: buffer,
          caption: text || '',
          mimetype: 'video/mp4'
        };
      } else if (mediaType === 'audio') {
        let audioMime = detectedMime || 'audio/mp4';
        const lowerAudioName = (mediaName || '').toLowerCase();
        if (lowerAudioName.endsWith('.mp3')) audioMime = 'audio/mpeg';
        else if (lowerAudioName.endsWith('.ogg') || lowerAudioName.endsWith('.opus')) audioMime = 'audio/ogg; codecs=opus';
        else if (lowerAudioName.endsWith('.m4a') || lowerAudioName.endsWith('.mp4')) audioMime = 'audio/mp4';
        else if (lowerAudioName.endsWith('.aac')) audioMime = 'audio/aac';
        else if (lowerAudioName.endsWith('.webm')) audioMime = 'audio/webm';
        else if (lowerAudioName.endsWith('.wav')) audioMime = 'audio/wav';

        console.log(`[WA] [${sessionId}] Delivering audio (${audioMime}, ${buffer.length} bytes, name=${mediaName || 'audio'}) to ${jid}`);
        messagePayload = {
          audio: buffer,
          mimetype: audioMime,
          ptt: false
        };
      } else if (mediaType === 'sticker') {
        const stickerBuffer = await formatStickerBuffer(buffer);
        messagePayload = {
          sticker: stickerBuffer,
          mimetype: 'image/webp'
        };
      } else if (mediaType === 'gif') {
        const gifBuffer = await formatGifBuffer(buffer);
        const isMp4 = gifBuffer.length > 8 && gifBuffer.indexOf(Buffer.from('ftyp')) >= 4 && gifBuffer.indexOf(Buffer.from('ftyp')) <= 16;
        if (isMp4) {
          messagePayload = {
            video: gifBuffer,
            gifPlayback: true,
            caption: text || '',
            mimetype: 'video/mp4'
          };
        } else {
          // If ffmpeg could not convert to MP4 video, deliver cleanly as GIF document
          messagePayload = {
            document: gifBuffer,
            mimetype: 'image/gif',
            fileName: mediaName || 'animation.gif',
            caption: text || ''
          };
        }
      } else if (mediaType === 'document' || mediaType === 'pdf') {
        let docMime = detectedMime || 'application/pdf';
        if (mediaName && mediaName.toLowerCase().endsWith('.pdf')) docMime = 'application/pdf';
        else if (mediaName && mediaName.toLowerCase().endsWith('.docx')) docMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
        else if (mediaName && mediaName.toLowerCase().endsWith('.xlsx')) docMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        else if (mediaName && mediaName.toLowerCase().endsWith('.zip')) docMime = 'application/zip';
        else if (mediaName && mediaName.toLowerCase().endsWith('.txt')) docMime = 'text/plain';

        messagePayload = {
          document: buffer,
          mimetype: docMime,
          fileName: mediaName || 'Document.pdf',
          caption: text || ''
        };
      } else {
        messagePayload = { text: text || '' };
      }
    } else {
      messagePayload = { text: text || '' };
    }

    // Extract mentions from caption / text (both @phone numbers and @Name from contacts directory)
    let mentionJids = Array.isArray(explicitMentions) ? [...explicitMentions] : [];
    if (text) {
      const atNumbers = text.match(/@(\d{7,15})/g);
      if (atNumbers) {
        atNumbers.forEach(m => {
          const num = m.replace('@', '');
          const mj = `${num}@s.whatsapp.net`;
          if (!mentionJids.includes(mj)) mentionJids.push(mj);
        });
      }
      try {
        const atNames = text.match(/@([a-zA-Z0-9_\s]{2,30})/g);
        if (atNames && atNames.length > 0) {
          const allDbContacts = await db.Contact.find({ sessionId }).lean();
          atNames.forEach(an => {
            const cleanName = an.replace('@', '').trim().toLowerCase();
            const found = (allDbContacts || []).find(c =>
              c.name && c.name.toLowerCase() === cleanName
            );
            if (found && found.phone) {
              const mj = `${found.phone.replace(/\D/g, '')}@s.whatsapp.net`;
              if (!mentionJids.includes(mj)) mentionJids.push(mj);
            }
          });
        }
      } catch (e) {
        console.warn(`[WA] [${sessionId}] Mention resolution note:`, e.message);
      }
    }

    if (mentionJids.length > 0 && messagePayload) {
      messagePayload.mentions = mentionJids;
      messagePayload.contextInfo = messagePayload.contextInfo || {};
      messagePayload.contextInfo.mentionedJid = mentionJids;
    }

    let sendOptions = {};
    if (isStatus) {
      sendOptions.broadcast = true;
      try {
        const myJid = session.sock.user?.id || session.sock.authState?.creds?.me?.id || '';
        const ownPn = myJid ? myJid.split('@')[0].split(':')[0].replace(/\D/g, '') : (session.connectedProfile?.phone ? session.connectedProfile.phone.replace(/\D/g, '') : null);
        const ownNormalizedJid = ownPn ? `${ownPn}@s.whatsapp.net` : null;

        const contactJidSet = new Set();

        // 1. Explicitly mentioned contacts (guaranteed priority delivery & notification)
        mentionJids.forEach(mj => {
          if (mj && typeof mj === 'string') {
            const clean = mj.split('@')[0].split(':')[0].replace(/\D/g, '');
            if (clean && clean !== ownPn && clean.length >= 7) {
              contactJidSet.add(`${clean}@s.whatsapp.net`);
            }
          }
        });

        // 2. Load contacts from in-memory contactCache (synced from WhatsApp)
        if (session.contactCache && typeof session.contactCache === 'object') {
          for (const cJid of Object.keys(session.contactCache)) {
            if (cJid && cJid.endsWith('@s.whatsapp.net') && !cJid.includes('@g.us') && !cJid.includes('broadcast')) {
              const clean = cJid.split('@')[0].split(':')[0].replace(/\D/g, '');
              if (clean && clean !== ownPn && clean.length >= 7) {
                contactJidSet.add(`${clean}@s.whatsapp.net`);
                if (contactJidSet.size >= 40) break;
              }
            }
          }
        }

        // 3. Fallback to MongoDB Contact documents if contactCache has few contacts
        if (contactJidSet.size < 40) {
          try {
            const contacts = await db.Contact.find({ sessionId, type: 'personal' }).limit(40).lean();
            (contacts || []).forEach(c => {
              const raw = c.jid || (c.phone ? `${c.phone.replace(/\D/g, '')}@s.whatsapp.net` : null);
              if (raw && raw.endsWith('@s.whatsapp.net')) {
                const clean = raw.split('@')[0].split(':')[0].replace(/\D/g, '');
                if (clean && clean !== ownPn && clean.length >= 7) {
                  contactJidSet.add(`${clean}@s.whatsapp.net`);
                }
              }
            });
          } catch (_) {}
        }

        // 4. Fallback to recent message recipients from DB
        if (contactJidSet.size < 20) {
          try {
            const recentMsgs = await db.ScheduledMessage.find({ sessionId }).select('encryptedNumber').limit(50).lean();
            for (const m of (recentMsgs || [])) {
              try {
                const num = db.decrypt(m.encryptedNumber);
                if (num && !num.includes('@g.us') && !num.includes('broadcast')) {
                  const clean = num.replace(/\D/g, '');
                  if (clean && clean !== ownPn && clean.length >= 7) {
                    contactJidSet.add(`${clean}@s.whatsapp.net`);
                  }
                }
              } catch (_) {}
            }
          } catch (_) {}
        }

        // CRITICAL: SENDER'S OWN NUMBER MUST NEVER BE IN statusJidList!
        // Adding the sender's own number to status broadcast creates a self-recipient loop that triggers WhatsApp server ack error=479!
        if (ownNormalizedJid) {
          contactJidSet.delete(ownNormalizedJid);
        }

        const contactJids = Array.from(contactJidSet);
        if (contactJids.length > 0) {
          sendOptions.statusJidList = contactJids;
          sendOptions.allStatusJidList = contactJids;
          messagePayload.statusJidList = contactJids;
          if (mentionJids.length > 0) {
            sendOptions.mentions = mentionJids;
          }
          console.log(`[WA Status] [${sessionId}] Broadcasting status to ${contactJids.length} contacts (Excluded Self: +${ownPn}, Mentions: ${mentionJids.length})`);
        } else {
          console.warn(`[WA Status] [${sessionId}] Warning: contactJids is empty for status broadcast!`);
        }
      } catch (e) {
        console.warn(`[WA Status] [${sessionId}] Note: error building status contact list:`, e.message);
      }
    }

    const supportsCaptionInPayload = !['poll', 'audio', 'sticker'].includes(mediaType) && !(pollData && pollData.question);
    if (text && text.trim() && !supportsCaptionInPayload && mediaType) {
      try {
        const preambleRes = await session.sock.sendMessage(jid, { text: text.trim() }, sendOptions);
        if (preambleRes?.key?.id) {
          if (!session.messageCache) session.messageCache = new Map();
          session.messageCache.set(
            preambleRes.key.id,
            preambleRes.message || proto.Message.fromObject({ conversation: text.trim() })
          );
        }
      } catch (e) {
        console.warn(`[WA] [${sessionId}] Could not send preamble text before ${mediaType}:`, e.message);
      }
    }

    const result = await session.sock.sendMessage(jid, messagePayload, sendOptions);
    if (!result?.key?.id) throw new Error('WhatsApp did not return a message id.');
    console.log(`[WA] [${sessionId}] Message (${mediaType || 'text'}) submitted to ${jid}; id=${result.key.id}`);

    if (!session.messageCache) session.messageCache = new Map();
    if (result.message) {
      session.messageCache.set(result.key.id, result.message);
    } else if (!mediaType) {
      session.messageCache.set(result.key.id, proto.Message.fromObject({ conversation: text || '' }));
    }
    if (session.messageCache.size > 2000) {
      const oldestKey = session.messageCache.keys().next().value;
      session.messageCache.delete(oldestKey);
    }

    return { id: result.key.id, jid, message: result.message };
  } catch (err) {
    console.error(`[WA] [${sessionId}] ✗ Failed to send to ${jid}: ${err.message}`);
    throw err;
  }
}

async function verifyContact(sessionId, phone) {
  const resolved = await resolveContactLive(sessionId, phone);
  return {
    exists: resolved.exists,
    name: resolved.name,
    jid: resolved.jid
  };
}

async function resolveRecipientJid(sessionId, phone) {
  const session = sessions.get(sessionId);
  if (!session || session.status !== 'connected' || !session.sock) throw new Error('WhatsApp is not connected.');
  const cleaned = phone.replace(/\D/g, '');
  const results = await session.sock.onWhatsApp(cleaned);
  const recipient = results?.find((entry) => entry?.exists && entry?.jid);
  if (!recipient) throw new Error(`The number +${cleaned} is not registered on WhatsApp.`);
  return recipient.jid;
}

// ─── Logout ───────────────────────────────────────────────────────────────────

async function logout(sessionId) {
  const session = sessions.get(sessionId);
  if (session) {
    if (session.sock) {
      try { await session.sock.logout(); } catch (_) { }
      try {
        session.sock.ev.removeAllListeners();
        session.sock.end();
      } catch (_) { }
    }
    await clearSession(sessionId);
    session.status = 'disconnected';
    session.sock = null;
    session.connectedProfile = { name: null, phone: null, jid: null };
    session.contactCache = {};
    sessions.delete(sessionId);
  }
}

async function clearSession(sessionId) {
  try {
    await db.AuthSession.deleteMany({
      sessionId: { $in: [`prod_${sessionId}`, `dev_${sessionId}`, sessionId] }
    });
    await db.purgeSessionData(sessionId);
    const sessionDir = path.join(SESSIONS_ROOT, sessionId);
    if (fs.existsSync(sessionDir)) {
      fs.rmSync(sessionDir, { recursive: true, force: true });
    }
    console.log(`[WA] [${sessionId}] Cleared persistent session and purged database data.`);
  } catch (err) {
    console.error(`[WA] [${sessionId}] clearSession error:`, err.message);
  }
}

// ─── Getters / State ──────────────────────────────────────────────────────────

function getStatus(sessionId) {
  const session = getEffectiveSession(sessionId);
  return session ? session.status : 'disconnected';
}

function getQR(sessionId) {
  const session = sessions.get(sessionId);
  return session ? session.qrBase64 : null;
}

function getPairingCode(sessionId) {
  const session = sessions.get(sessionId);
  return session ? session.pairingCode : null;
}

async function updateConnectedProfile(sessionId) {
  const session = sessions.get(sessionId);
  if (session && session.status === 'connected' && session.sock) {
    const user = session.sock.user || session.sock.authState?.creds?.me;
    if (user) {
      const rawJid = user.id || '';
      const phonePart = rawJid.split('@')[0].split(':')[0];
      const selfJid = `${phonePart}@s.whatsapp.net`;

      // Enhanced profile name fallback chain
      let displayName = user.name || user.notify || user.verifiedName || user.pushName;

      if (!displayName && session.sock.authState?.creds?.me?.name) {
        displayName = session.sock.authState.creds.me.name;
      }

      // Try cached contacts
      if (!displayName) {
        displayName = session.contactCache[selfJid] || session.contactCache[rawJid];
      }

      // Try to fetch self profile if still no name
      if (!displayName && session.sock) {
        try {
          const profile = await session.sock.getBusinessProfile(selfJid).catch(() => null);
          if (profile?.description) {
            displayName = profile.description;
          }
        } catch (err) {
          console.log(`[WA] [${sessionId}] Could not fetch self profile:`, err.message);
        }
      }

      // Load/save from MongoDB User document
      try {
        const userDoc = await db.User.findOne({ sessionId });
        if (userDoc && userDoc.name) {
          displayName = userDoc.name;
        } else {
          await db.User.updateOne(
            { sessionId },
            { $set: { phoneNumber: phonePart, name: displayName || '' } },
            { upsert: true }
          );
        }
      } catch (dbErr) {
        console.error(`[WA] [${sessionId}] User DB load/save error:`, dbErr.message);
      }

      session.connectedProfile = {
        name: displayName || `User +${phonePart}`,
        phone: phonePart,
        jid: rawJid,
      };

      console.log(`[WA] [${sessionId}] Profile updated: ${session.connectedProfile.name} (+${phonePart})`);
    }
  }
}

function getConnectedProfile(sessionId) {
  const session = getEffectiveSession(sessionId);
  return session ? session.connectedProfile : { name: null, phone: null, jid: null };
}

function getSyncStatus(sessionId) {
  const session = getEffectiveSession(sessionId);
  return session ? Boolean(session.isSyncing) : false;
}

function getSessionByPhone(phone) {
  const cleaned = String(phone).replace(/\D/g, '');
  for (const session of sessions.values()) {
    const currentPhone = session.connectedProfile.phone || getPhoneFromSession(session.sessionId);
    if (currentPhone && currentPhone.replace(/\D/g, '') === cleaned) {
      return session;
    }
  }
  return null;
}

function getAllActiveSessions() {
  return Array.from(sessions.values()).map(session => ({
    sessionId: session.sessionId,
    status: session.status,
    phone: session.connectedProfile.phone,
    name: session.connectedProfile.name
  }));
}

function setMessageStatusListener(listener) { messageStatusListener = listener; }

async function syncGroups(sessionId) {
  const session = sessions.get(sessionId);
  if (!session || session.status !== 'connected' || !session.sock) {
    throw new Error('WhatsApp is not connected.');
  }

  session.isSyncing = true;
  
  const groupSyncPromise = (async () => {
    try {
      console.log(`[WA] [${sessionId}] Starting manual group sync...`);
      const groups = await session.sock.groupFetchAllParticipating();
      const groupContacts = [];
      for (const [id, metadata] of Object.entries(groups)) {
        const subject = metadata.subject || metadata.name || '';
        if (subject) {
          groupContacts.push({
            id,
            name: subject.trim(),
            isGroup: true,
            source: 'manual_group_sync'
          });
        }
      }
      if (groupContacts.length > 0) {
        console.log(`[WA] [${sessionId}] Manually syncing ${groupContacts.length} groups.`);
        cacheContacts(session, groupContacts);
        await flushContactsBuffer(session);
      }
    } catch (err) {
      console.error(`[WA] [${sessionId}] Manual group sync error:`, err.message);
      throw err;
    }
  })();

  const timeoutPromise = new Promise((_, reject) => {
    setTimeout(() => {
      reject(new Error('Group sync timed out after 30 seconds.'));
    }, 30000);
  });

  try {
    await Promise.race([groupSyncPromise, timeoutPromise]);
  } finally {
    session.isSyncing = false;
  }
}

function updateProfileName(sessionId, name) {
  const session = sessions.get(sessionId);
  if (session) {
    session.connectedProfile.name = name;
  }
}

// ─── Periodic RAM Monitor & Idle Session Reaper (Render 512MB RAM Guard) ──────
setInterval(async () => {
  try {
    const mem = process.memoryUsage();
    const rssMB = Math.round(mem.rss / (1024 * 1024));
    const heapMB = Math.round(mem.heapUsed / (1024 * 1024));
    console.log(`[RAM Monitor] RSS: ${rssMB} MB, Heap: ${heapMB} MB, Active WA sockets: ${sessions.size}`);

    // If memory is climbing high (>340MB), invoke GC if available
    if (global.gc && rssMB > 340) {
      console.log('[RAM Monitor] Memory above 340MB, invoking Garbage Collector...');
      global.gc();
    }

    // Idle session reaper: if more than 2 active sessions and session was idle for > 45 minutes
    if (sessions.size > 2) {
      const now = Date.now();
      for (const [sId, session] of sessions.entries()) {
        const idleTime = now - (session.lastActivityAt || now);
        if (idleTime > 45 * 60 * 1000) {
          // Check if session has pending messages in next 30 min
          const soonMessages = await db.ScheduledMessage.countDocuments({
            sessionId: sId,
            status: 'pending',
            scheduledAt: { $lte: new Date(now + 30 * 60 * 1000) }
          });

          if (soonMessages === 0) {
            console.log(`[WA] Idle session reaper: unloading inactive session ${sId} (idle for ${Math.round(idleTime / 60000)}m) to free RAM.`);
            try {
              session.isExplicitClosing = true;
              if (session.sock) {
                session.sock.ev.removeAllListeners();
                session.sock.end(undefined);
              }
            } catch (_) {}
            sessions.delete(sId);
          }
        }
      }
    }
  } catch (err) {
    console.error('[RAM Monitor] Error:', err.message);
  }
}, 10 * 60 * 1000);

function cacheMessage(sessionId, waId, message) {
  if (!sessionId || !waId || !message) return;
  const session = sessions.get(sessionId);
  if (session) {
    if (!session.messageCache) session.messageCache = new Map();
    session.messageCache.set(waId, message);
  }
}

// ─── Exports ──────────────────────────────────────────────────────────────────

module.exports = {
  cacheMessage,
  getEffectiveSession,
  getEffectiveSessionAsync,
  hasSession,
  shouldReinitialize,
  initWhatsApp,
  bootstrapSessions,
  sendMessage,
  resolveRecipientJid,
  setMessageStatusListener,
  requestPairingCode,
  getContactName,
  verifyContact,
  getContactNameSync,
  getAllContacts,
  resolveContactLive,
  getAllActiveSessions,
  logout,
  getStatus,
  getQR,
  getPairingCode,
  getConnectedProfile,
  getSessionByPhone,
  getPhoneFromSession,
  getSyncStatus,
  searchContactsSync,
  importContactsToCache,
  syncGroups,
  updateProfileName,
  hasSavedCredentials,
};
