const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MEDIA_DIR = path.join(__dirname, '..', 'data', 'media_storage');
if (!fs.existsSync(MEDIA_DIR)) {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
}

function getGridFSBucket() {
  try {
    const mongoose = require('mongoose');
    if (mongoose.connection && mongoose.connection.readyState === 1 && mongoose.connection.db) {
      return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'media_assets' });
    }
  } catch (_) {}
  return null;
}

async function saveBufferToGridFS(filename, buffer) {
  const bucket = getGridFSBucket();
  if (!bucket || !filename || !buffer || !buffer.length) return;
  try {
    await new Promise((resolve, reject) => {
      const uploadStream = bucket.openUploadStream(filename);
      uploadStream.on('finish', resolve);
      uploadStream.on('error', reject);
      uploadStream.end(buffer);
    });
  } catch (err) {
    console.warn(`[MediaStorage] GridFS backup warning for ${filename}:`, err.message);
  }
}

async function readBufferFromGridFS(filename) {
  const bucket = getGridFSBucket();
  if (!bucket || !filename) return null;
  try {
    const files = await bucket.find({ filename }).limit(1).toArray();
    if (!files || files.length === 0) return null;
    const chunks = [];
    await new Promise((resolve, reject) => {
      const downloadStream = bucket.openDownloadStreamByName(filename);
      downloadStream.on('data', (chunk) => chunks.push(chunk));
      downloadStream.on('end', resolve);
      downloadStream.on('error', reject);
    });
    const buf = Buffer.concat(chunks);
    return buf.length > 0 ? buf : null;
  } catch (err) {
    console.warn(`[MediaStorage] GridFS read warning for ${filename}:`, err.message);
    return null;
  }
}

async function deleteFromGridFS(filename) {
  const bucket = getGridFSBucket();
  if (!bucket || !filename) return;
  try {
    const files = await bucket.find({ filename }).toArray();
    for (const f of files) {
      await bucket.delete(f._id).catch(() => {});
    }
  } catch (_) {}
}

/**
 * Saves a base64 or Data URI payload to disk AND backs up to MongoDB GridFS.
 * Returns 'disk:<absoluteFilePath>' or original payload if already a reference.
 */
async function saveMediaToDisk(payload, filename = null, mimeType = null) {
  if (!payload || typeof payload !== 'string') return payload;

  // If already on disk, or an existing media API reference, return as is
  if (payload.startsWith('disk:') || payload.startsWith('/api/media/') || payload.startsWith('http://') || payload.startsWith('https://')) {
    return payload;
  }

  try {
    let buffer;
    let ext = 'bin';

    if (payload.startsWith('data:')) {
      const commaIdx = payload.indexOf(',');
      if (commaIdx !== -1) {
        const header = payload.slice(0, commaIdx);
        const mimeMatch = header.match(/data:([^;]+)/);
        if (mimeMatch) {
          const m = mimeMatch[1].toLowerCase();
          if (m.includes('jpeg') || m.includes('jpg')) ext = 'jpg';
          else if (m.includes('png')) ext = 'png';
          else if (m.includes('webp')) ext = 'webp';
          else if (m.includes('gif')) ext = 'gif';
          else if (m.includes('mp4') || m.includes('m4a')) ext = 'm4a';
          else if (m.includes('aac')) ext = 'aac';
          else if (m.includes('opus')) ext = 'opus';
          else if (m.includes('webm')) ext = 'webm';
          else if (m.includes('mpeg') || m.includes('mp3')) ext = 'mp3';
          else if (m.includes('pdf')) ext = 'pdf';
          else if (m.includes('ogg')) ext = 'ogg';
          else if (m.includes('wav')) ext = 'wav';
        }
        const rawBase64 = payload.slice(commaIdx + 1).replace(/\s+/g, '');
        buffer = Buffer.from(rawBase64, 'base64');
      } else {
        buffer = Buffer.from(payload.replace(/\s+/g, ''), 'base64');
      }
    } else {
      buffer = Buffer.from(payload.replace(/\s+/g, ''), 'base64');
    }

    if (filename) {
      const extMatch = filename.match(/\.([a-zA-Z0-9]+)$/);
      if (extMatch) ext = extMatch[1].toLowerCase();
    }

    const uniqueId = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
    const baseName = `media_${uniqueId}.${ext}`;
    await fs.promises.mkdir(MEDIA_DIR, { recursive: true });
    const filePath = path.join(MEDIA_DIR, baseName);
    await fs.promises.writeFile(filePath, buffer);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Failed to persist media file to disk: ${filePath}`);
    }

    // Store backup copy in MongoDB GridFS so media never vanishes across restarts/directories
    await saveBufferToGridFS(baseName, buffer);

    return `disk:${filePath}`;
  } catch (err) {
    console.error('[MediaStorage] Error offloading media to disk:', err.message);
    return payload;
  }
}

/**
 * Reads a media payload into a Buffer.
 * Supports 'disk:<filePath>' (with automatic GridFS recovery), 'data:<mime>;base64,<data>', raw base64, or Buffer.
 */
async function readMediaBuffer(storedPayload, fallbackPayload = null) {
  if (!storedPayload && fallbackPayload) {
    return await readMediaBuffer(fallbackPayload);
  }
  if (!storedPayload) return null;

  if (Buffer.isBuffer(storedPayload)) {
    return storedPayload;
  }

  if (typeof storedPayload === 'string') {
    if (storedPayload.startsWith('disk:')) {
      const filePath = storedPayload.slice(5);
      if (fs.existsSync(filePath)) {
        return await fs.promises.readFile(filePath);
      }

      // Recover automatically from MongoDB GridFS if disk file was missing
      const baseName = path.basename(filePath);
      const gridBuf = await readBufferFromGridFS(baseName);
      if (gridBuf) {
        try {
          await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
          await fs.promises.writeFile(filePath, gridBuf);
        } catch (_) {}
        return gridBuf;
      }

      // If primary disk path + GridFS are not found, attempt fallback before failing
      if (fallbackPayload && fallbackPayload !== storedPayload) {
        console.warn(`[MediaStorage] Primary disk file not found (${filePath}), attempting fallback payload...`);
        try {
          const fallbackBuf = await readMediaBuffer(fallbackPayload);
          if (fallbackBuf) return fallbackBuf;
        } catch (_) {}
      }
      throw new Error(`Media file on disk not found: ${filePath}`);
    }

    if (storedPayload.startsWith('/api/media/')) {
      try {
        const urlParts = storedPayload.replace('/api/media/', '').split('?');
        const msgId = urlParts[0];
        const idxParam = new URLSearchParams(urlParts[1] || '').get('idx');
        const idx = idxParam !== null ? parseInt(idxParam, 10) : null;
        const mongoose = require('mongoose');
        const ScheduledMessage = mongoose.model('ScheduledMessage');
        const sourceMsg = await ScheduledMessage.findById(msgId).lean();
        if (sourceMsg) {
          let nested = null;
          if (idx !== null && Array.isArray(sourceMsg.mediaList) && sourceMsg.mediaList[idx]?.data) {
            nested = sourceMsg.mediaList[idx].data;
          } else {
            nested = sourceMsg.mediaData || (sourceMsg.mediaList && sourceMsg.mediaList[0]?.data);
          }
          if (nested && nested !== storedPayload) {
            return await readMediaBuffer(nested);
          }
        }
      } catch (err) {
        console.error('[readMediaBuffer] Failed to resolve nested /api/media URL:', err.message);
      }
    }

    if (storedPayload.startsWith('http://') || storedPayload.startsWith('https://')) {
      const { buffer } = await fetchRemoteMedia(storedPayload, 30000);
      return buffer;
    }

    if (storedPayload.startsWith('data:')) {
      const commaIdx = storedPayload.indexOf(',');
      if (commaIdx !== -1) {
        const rawBase64 = storedPayload.slice(commaIdx + 1).replace(/\s+/g, '');
        return Buffer.from(rawBase64, 'base64');
      }
    }

    return Buffer.from(storedPayload.replace(/\s+/g, ''), 'base64');
  }

  return null;
}

/**
 * Fetches a remote HTTP(S) media URL into a Buffer using native Node fetch (no axios dependency).
 */
async function fetchRemoteMedia(url, timeoutMs = 30000) {
  const response = await fetch(url, {
    method: 'GET',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    }
  });
  if (!response.ok) {
    throw new Error(`Remote media fetch failed with status ${response.status}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  const contentType = response.headers.get('content-type') || null;
  return { buffer, contentType };
}

/**
 * Safely removes a file from disk if path starts with disk:
 * Verifies that NO other unpurged ScheduledMessage still references this exact file before unlinking!
 */
async function removeMediaFile(storedPayload, excludeMessageIds = null) {
  if (typeof storedPayload === 'string' && storedPayload.startsWith('disk:')) {
    const filePath = storedPayload.slice(5);
    try {
      const mongoose = require('mongoose');
      if (mongoose.connection && mongoose.connection.readyState === 1) {
        const ScheduledMessage = mongoose.model('ScheduledMessage');
        const excludeList = Array.isArray(excludeMessageIds)
          ? excludeMessageIds.filter(Boolean)
          : (excludeMessageIds ? [excludeMessageIds] : []);
        const filter = {
          mediaPurged: { $ne: true },
          $or: [
            { mediaData: storedPayload },
            { 'mediaList.data': storedPayload }
          ]
        };
        if (excludeList.length > 0) {
          filter._id = { $nin: excludeList };
        }
        const activeUsage = await ScheduledMessage.findOne(filter).select('_id').lean();

        if (activeUsage) {
          // File is still referenced by another active/history message — keep it intact!
          return;
        }
      }

      if (fs.existsSync(filePath)) {
        await fs.promises.unlink(filePath);
      }
      await deleteFromGridFS(path.basename(filePath));
    } catch (_) {}
  }
}

module.exports = {
  saveMediaToDisk,
  readMediaBuffer,
  removeMediaFile,
  fetchRemoteMedia,
  MEDIA_DIR
};

