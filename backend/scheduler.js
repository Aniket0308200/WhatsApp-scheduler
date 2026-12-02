/**
 * scheduler.js — Cron-based message dispatcher (Multi-User support via MongoDB)
 *
 * Runs every 5 seconds. Queries pending due messages from MongoDB,
 * and attempts delivery via Baileys with safety timeouts and recovery guards.
 */

const db       = require('./db');
const whatsapp = require('./whatsapp');
const { BufferJSON } = require('@whiskeysockets/baileys');

let isRunning = false;
let lastRunStart = 0;

async function processAllDueMessages() {
  const now = Date.now();
  // Prevent parallel runs, but auto-recover after 45 seconds if a previous run hung
  if (isRunning && (now - lastRunStart < 45_000)) {
    console.log('[Scheduler] Previous run still in progress — skipping tick.');
    return;
  }
  isRunning = true;
  lastRunStart = now;

  try {
    const due = await db.getPendingDueMessages();

    if (due.length === 0) {
      isRunning = false;
      return;
    }

    console.log(`[Scheduler] ── Processing ${due.length} due message(s) ──`);

    // Group due messages by sessionId so multiple accounts dispatch concurrently,
    // but multiple recipients within the same WhatsApp session are sent SEQUENTIALLY
    // with a natural safety stagger to prevent socket write collisions, media errors, or WhatsApp bans.
    const sessionGroups = {};
    for (const msg of due) {
      const sid = msg.sessionId || 'default';
      if (!sessionGroups[sid]) sessionGroups[sid] = [];
      sessionGroups[sid].push(msg);
    }

    await Promise.allSettled(
      Object.entries(sessionGroups).map(async ([sessionId, messages]) => {
        for (let mIdx = 0; mIdx < messages.length; mIdx++) {
          const msg = messages[mIdx];
          let activeSession = typeof whatsapp.getEffectiveSession === 'function' ? whatsapp.getEffectiveSession(sessionId) : null;
          let isConnected = activeSession && activeSession.status === 'connected' && Boolean(activeSession.sock);

          console.log(`[Scheduler] [${sessionId}] Attempting #${msg.id} → +${msg.phone} (${mIdx + 1}/${messages.length}) (scheduled: ${msg.scheduled_at})`);

          // If session is not currently active in memory, attempt auto-restore from DB on demand
          if (!isConnected) {
            const hasCreds = await whatsapp.hasSavedCredentials(sessionId);
            if (hasCreds) {
              console.log(`[Scheduler] [${sessionId}] Auto-restoring session on demand to deliver #${msg.id}...`);
              try {
                await whatsapp.initWhatsApp(sessionId);
                // Wait for socket to connect (up to 8s)
                for (let w = 0; w < 16; w++) {
                  await new Promise(r => setTimeout(r, 500));
                  activeSession = typeof whatsapp.getEffectiveSession === 'function' ? whatsapp.getEffectiveSession(sessionId) : null;
                  if (activeSession && activeSession.status === 'connected') {
                    isConnected = true;
                    break;
                  }
                }
              } catch (restoreErr) {
                console.error(`[Scheduler] [${sessionId}] Auto-restore error:`, restoreErr.message);
              }
            }
          }

          if (!isConnected) {
            const currentStatus = activeSession ? activeSession.status : (whatsapp.getStatus(sessionId) || 'disconnected');
            const errMsg = `WhatsApp not connected (status: ${currentStatus})`;
            console.error(`[Scheduler] [${sessionId}] ✗ #${msg.id}: ${errMsg}`);
            await db.updateMessageStatus(sessionId, msg.id, 'failed', errMsg);
            continue;
          }

          const effectiveSessionId = activeSession?.sessionId || sessionId;

          try {
            let lastResult = null;
            const batchRawMessages = {};

            // Personalize smart name variables ({Name}, {FirstName})
            const recipientDisplayName = (msg.recipient_name && !msg.recipient_name.includes('@')) ? msg.recipient_name : '';
            const personalizedText = (msg.message || '')
              .replace(/\{Name\}/gi, recipientDisplayName || '')
              .replace(/\{FirstName\}/gi, recipientDisplayName ? recipientDisplayName.split(' ')[0] : '');

            if (msg.mediaList && Array.isArray(msg.mediaList) && msg.mediaList.length > 0) {
              console.log(`[Scheduler] [${effectiveSessionId}] Sending batch of ${msg.mediaList.length} media items to ${msg.phone}`);
              for (let i = 0; i < msg.mediaList.length; i++) {
                const item = msg.mediaList[i];
                // First item carries the text caption; subsequent items send clean media
                const caption = i === 0 ? personalizedText : '';

                const sendPromise = whatsapp.sendMessage(
                  effectiveSessionId,
                  msg.phone,
                  caption,
                  item.type,
                  item.data,
                  item.name,
                  null,
                  msg.mentions || [],
                  msg.mediaData // Fallback to msg.mediaData if item.data disk path has issues
                );
                const timeoutPromise = new Promise((_, reject) =>
                  setTimeout(() => reject(new Error(`Media item #${i + 1} (${item.type}) timed out after 120s`)), 120_000)
                );

                lastResult = await Promise.race([sendPromise, timeoutPromise]);

                const itemWaId = lastResult?.id || lastResult?.key?.id;
                if (itemWaId && lastResult?.message) {
                  whatsapp.cacheMessage(effectiveSessionId, itemWaId, lastResult.message);
                  batchRawMessages[itemWaId] = JSON.stringify(lastResult.message, BufferJSON.replacer);
                }

                // Small delay between items to ensure order & avoid socket congestion
                if (i < msg.mediaList.length - 1) {
                  await new Promise(r => setTimeout(r, 800));
                }
              }

              // If a poll was also attached alongside media/audio, deliver it right after the media items
              if (msg.pollData && msg.pollData.question) {
                await new Promise(r => setTimeout(r, 800));
                const pollPromise = whatsapp.sendMessage(
                  effectiveSessionId,
                  msg.phone,
                  '',
                  'poll',
                  null,
                  null,
                  msg.pollData,
                  msg.mentions || []
                );
                const pollTimeoutPromise = new Promise((_, reject) =>
                  setTimeout(() => reject(new Error('WhatsApp poll delivery timed out after 120s')), 120_000)
                );

                lastResult = await Promise.race([pollPromise, pollTimeoutPromise]);
                const pollWaId = lastResult?.id || lastResult?.key?.id;
                if (pollWaId && lastResult?.message) {
                  whatsapp.cacheMessage(effectiveSessionId, pollWaId, lastResult.message);
                  batchRawMessages[pollWaId] = JSON.stringify(lastResult.message, BufferJSON.replacer);
                }
              }
            } else {
              // Single media, poll, or pure text message
              const sendPromise = whatsapp.sendMessage(
                effectiveSessionId,
                msg.phone,
                personalizedText,
                msg.mediaType,
                msg.mediaData,
                msg.mediaName,
                msg.pollData,
                msg.mentions || [],
                msg.mediaList?.[0]?.data // Fallback to mediaList[0] if mediaData disk path has issues
              );
              const timeoutPromise = new Promise((_, reject) =>
                setTimeout(() => reject(new Error('WhatsApp message delivery timed out after 120s')), 120_000)
              );

              lastResult = await Promise.race([sendPromise, timeoutPromise]);

              const singleWaId = lastResult?.id || lastResult?.key?.id;
              if (singleWaId && lastResult?.message) {
                whatsapp.cacheMessage(effectiveSessionId, singleWaId, lastResult.message);
                batchRawMessages[singleWaId] = JSON.stringify(lastResult.message, BufferJSON.replacer);
              }
            }

            const waId = lastResult?.id || lastResult?.key?.id || null;
            const rawMsg = lastResult?.message ? JSON.stringify(lastResult.message, BufferJSON.replacer) : null;
            // Atomically mark as sent and store WhatsApp message id, full raw message, and map of all batch items
            await db.ScheduledMessage.updateOne(
              { _id: msg.id },
              { $set: { status: 'sent', waMessageId: waId, rawMessage: rawMsg, rawMessageMap: batchRawMessages, error: null } }
            );
            console.log(`[Scheduler] [${sessionId}] ✓ #${msg.id} sent to +${msg.phone} (waId: ${waId}, items: ${Object.keys(batchRawMessages).length})`);
          } catch (err) {
            const errMsg = err?.message || String(err) || 'Unknown send error';
            console.error(`[Scheduler] [${sessionId}] ✗ #${msg.id} FAILED: ${errMsg}`);
            await db.updateMessageStatus(sessionId, msg.id, 'failed', errMsg);
          }

          // Safety stagger delay between sequential recipients in the same session
          if (mIdx < messages.length - 1) {
            await new Promise(r => setTimeout(r, 2000));
          }
        }
      })
    );
  } catch (err) {
    console.error('[Scheduler] Error processing due messages:', err?.message || err);
  } finally {
    isRunning = false;
  }
}

function startScheduler() {
  // Fire high-precision check every 5 seconds
  setInterval(async () => {
    await processAllDueMessages();
  }, 5_000);

  // 2-Day Data Cleanup Cron: Runs on startup and every 1 hour
  // Purges heavy raw media payloads older than 48 hours for sent messages
  if (typeof db.purgeOldMediaData === 'function') {
    db.purgeOldMediaData();
    setInterval(() => {
      db.purgeOldMediaData();
    }, 60 * 60 * 1000); // every 1 hour
  }

  // Also run immediately on startup
  processAllDueMessages();

  console.log('[Scheduler] Started — high-precision check active every 5 seconds.');
}

module.exports = { startScheduler, processAllDueMessages };
