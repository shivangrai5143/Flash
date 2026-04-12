const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.static(path.join(__dirname, 'public')));

// ─── PING ────────────────────────────────────────────────
app.get('/ping', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.status(200).send('pong');
});

// ─── DOWNLOAD (25 MB streamed) ───────────────────────────
app.get('/download', (req, res) => {
  const SIZE = 25 * 1024 * 1024;
  const CHUNK = 64 * 1024;

  res.set({
    'Content-Type': 'application/octet-stream',
    'Content-Length': SIZE,
    'Cache-Control': 'no-store',
  });

  let remaining = SIZE;
  function sendChunk() {
    while (remaining > 0) {
      const bytes = Math.min(CHUNK, remaining);
      const buffer = crypto.randomBytes(bytes);
      const ok = res.write(buffer);
      remaining -= bytes;
      if (!ok) { res.once('drain', sendChunk); return; }
    }
    res.end();
  }
  sendChunk();
});

// ─── UPLOAD (up to 20 MB) ────────────────────────────────
app.post('/upload', express.raw({ type: '*/*', limit: '20mb' }), (req, res) => {
  const bytes = req.body ? req.body.length : 0;
  res.json({ status: 'ok', bytesReceived: bytes });
});

// ─── START ───────────────────────────────────────────────
if (process.env.NODE_ENV !== 'production') {
  app.listen(PORT, () => {
    console.log(`⚡ SpeedPulse Pro running at http://localhost:${PORT}`);
  });
}

module.exports = app;
