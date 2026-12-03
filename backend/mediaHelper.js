let sharp = null;
try {
  sharp = require('sharp');
} catch (e) {
  console.warn('[mediaHelper] sharp module not loaded, using raw buffer pass-through:', e.message);
}
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync } = require('child_process');

/**
 * Ensures buffer is a valid WhatsApp WebP sticker (512x512, transparent, WebP container).
 * Fixes the issue where stickers wouldn't render on WhatsApp mobile (Android/iOS).
 */
async function formatStickerBuffer(buffer) {
  if (!sharp) {
    return buffer;
  }
  try {
    let sharpInstance;
    try {
      sharpInstance = sharp(buffer, { animated: true });
      const meta = await sharpInstance.metadata();
      if (meta.format === 'webp' && meta.width === 512 && meta.height === 512 && (!meta.pages || meta.pages <= 1)) {
        return buffer;
      }
      return await sharpInstance
        .resize(512, 512, {
          fit: 'contain',
          background: { r: 0, g: 0, b: 0, alpha: 0 }
        })
        .webp({ quality: 80, effort: 4 })
        .toBuffer();
    } catch {
      // Fallback for non-animated images
      return await sharp(buffer)
        .resize(512, 512, {
          fit: 'contain',
          background: { r: 0, g: 0, b: 0, alpha: 0 }
        })
        .webp({ quality: 80, effort: 4 })
        .toBuffer();
    }
  } catch (err) {
    console.warn('[mediaHelper] Sticker formatting warning:', err.message);
    return buffer;
  }
}

/**
 * Ensures GIF buffer is converted into WhatsApp-compatible MP4 for native looping autoplay.
 */
async function formatGifBuffer(buffer) {
  // Check if buffer is already MP4 (contains 'ftyp' box near start)
  const isMp4 = buffer.length > 8 && buffer.indexOf(Buffer.from('ftyp')) >= 4 && buffer.indexOf(Buffer.from('ftyp')) <= 16;
  if (isMp4) {
    return buffer;
  }

  // Convert .gif to WhatsApp-compatible mp4 video with ffmpeg
  const id = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  const tmpIn = path.join(os.tmpdir(), `wa_in_${id}.gif`);
  const tmpOut = path.join(os.tmpdir(), `wa_out_${id}.mp4`);

  try {
    await fs.promises.writeFile(tmpIn, buffer);
    // Use h264, yuv420p, even dimensions, faststart
    execSync(
      `ffmpeg -y -i "${tmpIn}" -movflags faststart -pix_fmt yuv420p -vf "scale=trunc(iw/2)*2:trunc(ih/2)*2" -c:v libx264 -an "${tmpOut}"`,
      { stdio: 'ignore', timeout: 15000 }
    );
    const mp4Buffer = await fs.promises.readFile(tmpOut);
    return mp4Buffer;
  } catch (err) {
    console.warn('[mediaHelper] GIF to MP4 ffmpeg conversion fallback:', err.message);
    return buffer;
  } finally {
    try { await fs.promises.unlink(tmpIn); } catch {}
    try { await fs.promises.unlink(tmpOut); } catch {}
  }
}

/**
 * Ensures any uploaded audio buffer (.wav, .webm, .ogg, .aac, .mp3, etc.) is converted into
 * WhatsApp-compatible AAC-in-MP4 (.m4a, mimetype 'audio/mp4') so Android, iOS, and Desktop play it reliably.
 */
async function formatAudioBuffer(buffer, originalName = '', detectedMime = '') {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Audio buffer is empty.');
  }

  const lowerName = String(originalName || '').toLowerCase();
  const lowerMime = String(detectedMime || '').toLowerCase();
  const isWav =
    (buffer.length >= 12 && buffer.slice(0, 4).toString('ascii') === 'RIFF' && buffer.slice(8, 12).toString('ascii') === 'WAVE') ||
    lowerName.endsWith('.wav') ||
    lowerMime.includes('wav');
  const isMp4Container = buffer.length >= 16 && buffer.indexOf(Buffer.from('ftyp')) >= 4 && buffer.indexOf(Buffer.from('ftyp')) <= 16;

  let inputExt = 'audio';
  if (isWav) inputExt = 'wav';
  else if (lowerName.endsWith('.mp3') || lowerMime.includes('mpeg')) inputExt = 'mp3';
  else if (lowerName.endsWith('.ogg') || lowerName.endsWith('.opus') || lowerMime.includes('ogg') || lowerMime.includes('opus')) inputExt = 'ogg';
  else if (lowerName.endsWith('.webm') || lowerMime.includes('webm')) inputExt = 'webm';
  else if (lowerName.endsWith('.aac') || lowerMime.includes('aac')) inputExt = 'aac';
  else if (lowerName.endsWith('.m4a') || lowerName.endsWith('.mp4') || isMp4Container) inputExt = 'm4a';

  const id = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  const tmpIn = path.join(os.tmpdir(), `wa_aud_in_${id}.${inputExt}`);
  const tmpOut = path.join(os.tmpdir(), `wa_aud_out_${id}.m4a`);

  try {
    await fs.promises.writeFile(tmpIn, buffer);
    // Transcode to standard WhatsApp-compatible AAC-LC inside faststart M4A container
    execSync(
      `ffmpeg -y -i "${tmpIn}" -vn -c:a aac -b:a 128k -ar 44100 -movflags +faststart "${tmpOut}"`,
      { stdio: 'ignore', timeout: 30000 }
    );
    const outBuffer = await fs.promises.readFile(tmpOut);
    if (outBuffer && outBuffer.length > 0) {
      return {
        buffer: outBuffer,
        mimetype: 'audio/mp4',
        converted: true
      };
    }
  } catch (err) {
    console.warn('[mediaHelper] Audio ffmpeg conversion warning:', err.message);
    if (isWav || inputExt === 'webm') {
      throw new Error(`Audio format (.${inputExt}) requires ffmpeg conversion on server: ${err.message}`);
    }
  } finally {
    try { await fs.promises.unlink(tmpIn); } catch {}
    try { await fs.promises.unlink(tmpOut); } catch {}
  }

  // Fallback if ffmpeg is unavailable for already-native formats (.mp3 / .m4a / .ogg)
  let fallbackMime = detectedMime || 'audio/mp4';
  if (inputExt === 'mp3') fallbackMime = 'audio/mpeg';
  else if (inputExt === 'ogg') fallbackMime = 'audio/ogg; codecs=opus';
  else if (inputExt === 'aac') fallbackMime = 'audio/aac';
  else if (inputExt === 'm4a') fallbackMime = 'audio/mp4';

  return {
    buffer,
    mimetype: fallbackMime,
    converted: false
  };
}

module.exports = {
  formatStickerBuffer,
  formatGifBuffer,
  formatAudioBuffer
};

