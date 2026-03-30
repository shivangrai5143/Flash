/* ================================================================
   SpeedPulse Pro – Network Performance Analyzer
   ================================================================ */
(() => {
    'use strict';

    // ─── CONFIG ────────────────────────────────────────────────
    const CF_DOWN = 'https://speed.cloudflare.com/__down?bytes=';
    const CF_UP = 'https://speed.cloudflare.com/__up';

    const SERVERS = [
        { name: 'Cloudflare CDN', url: 'https://speed.cloudflare.com/__down?bytes=0' },
        { name: 'Cloudflare Trace', url: 'https://www.cloudflare.com/cdn-cgi/trace' },
        { name: 'Local Gateway', url: '/ping' },
    ];

    // ─── DOM ───────────────────────────────────────────────────
    const $ = (s) => document.querySelector(s);
    const gaugeCanvas = $('#gauge');
    const bwCanvas = $('#bw-graph');
    const speedVal = $('#speed-value');
    const statusText = $('#status-text');
    const startBtn = $('#start-btn');
    const spinnerEl = $('#spinner');
    const resultsEl = $('#results-section');
    const qualityEl = $('#quality-section');
    const actionsEl = $('#actions-section');
    const themeToggle = $('#theme-toggle');
    const connBadge = $('#connection-type');

    // ─── STATE ─────────────────────────────────────────────────
    let isTesting = false;
    let curSpeed = 0;
    let tgtSpeed = 0;
    let bwSamples = [];      // { t, speed } for live graph
    let results = {};      // final test results

    // ═══════════════════════════════════════════════════════════
    // 1. GAUGE (Canvas semicircle)
    // ═══════════════════════════════════════════════════════════
    const GAUGE_MAX = 100;

    function drawGauge(val) {
        const ctx = gaugeCanvas.getContext('2d');
        const dpr = window.devicePixelRatio || 1;
        const w = gaugeCanvas.clientWidth;
        const h = gaugeCanvas.clientHeight;
        if (gaugeCanvas.width !== w * dpr || gaugeCanvas.height !== h * dpr) {
            gaugeCanvas.width = w * dpr; gaugeCanvas.height = h * dpr;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        const cx = w / 2, cy = h - 16, r = Math.min(cx - 18, cy - 8);
        const sA = Math.PI, eA = 2 * Math.PI;
        const frac = Math.min(val / GAUGE_MAX, 1);

        // bg arc
        ctx.beginPath(); ctx.arc(cx, cy, r, sA, eA);
        ctx.lineWidth = 14; ctx.lineCap = 'round';
        ctx.strokeStyle = getCS('--border') || 'rgba(255,255,255,0.06)';
        ctx.stroke();

        // colored arc
        if (frac > 0.003) {
            const grad = ctx.createLinearGradient(cx - r, cy, cx + r, cy);
            grad.addColorStop(0, '#ef4444');
            grad.addColorStop(0.3, '#f97316');
            grad.addColorStop(0.55, '#eab308');
            grad.addColorStop(0.8, '#22c55e');
            grad.addColorStop(1, '#06b6d4');
            ctx.beginPath(); ctx.arc(cx, cy, r, sA, sA + frac * Math.PI);
            ctx.lineWidth = 14; ctx.lineCap = 'round';
            ctx.strokeStyle = grad; ctx.stroke();
        }

        // ticks + labels
        const tickC = getCS('--text-2') || '#64748b';
        for (let i = 0; i <= 10; i++) {
            const a = sA + (i / 10) * Math.PI;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(a) * (r - 20), cy + Math.sin(a) * (r - 20));
            ctx.lineTo(cx + Math.cos(a) * (r - 12), cy + Math.sin(a) * (r - 12));
            ctx.lineWidth = 2; ctx.strokeStyle = tickC; ctx.stroke();
            if (i % 2 === 0) {
                const lr = r - 32;
                ctx.font = '500 9px Inter,sans-serif'; ctx.fillStyle = tickC;
                ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillText(String(i * 10), cx + Math.cos(a) * lr, cy + Math.sin(a) * lr);
            }
        }

        // needle
        const nA = sA + frac * Math.PI;
        const nLen = r - 38;
        ctx.beginPath(); ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(nA) * nLen, cy + Math.sin(nA) * nLen);
        ctx.lineWidth = 3; ctx.strokeStyle = '#f43f5e'; ctx.lineCap = 'round'; ctx.stroke();
        ctx.beginPath(); ctx.arc(cx, cy, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#f43f5e'; ctx.fill();
    }

    function getCS(prop) { return getComputedStyle(document.documentElement).getPropertyValue(prop).trim(); }

    // Animation loop
    (function tick() {
        curSpeed += (tgtSpeed - curSpeed) * 0.12;
        if (Math.abs(tgtSpeed - curSpeed) < 0.01) curSpeed = tgtSpeed;
        drawGauge(curSpeed);
        speedVal.textContent = curSpeed.toFixed(2);
        requestAnimationFrame(tick);
    })();

    function setGauge(v) { tgtSpeed = v; }

    // ═══════════════════════════════════════════════════════════
    // 2. BANDWIDTH GRAPH (live mini-chart)
    // ═══════════════════════════════════════════════════════════
    function drawBW(color) {
        const ctx = bwCanvas.getContext('2d');
        const dpr = window.devicePixelRatio || 1;
        const w = bwCanvas.clientWidth, h = bwCanvas.clientHeight;
        bwCanvas.width = w * dpr; bwCanvas.height = h * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        if (bwSamples.length < 2) return;

        const maxS = Math.max(...bwSamples.map(s => s.speed)) * 1.15 || 1;
        const tMin = bwSamples[0].t, tRange = (bwSamples[bwSamples.length - 1].t - tMin) || 1;

        // grid
        ctx.strokeStyle = getCS('--border') || 'rgba(255,255,255,0.04)';
        ctx.lineWidth = 1;
        for (let i = 1; i <= 3; i++) {
            const y = h - (i / 3) * h;
            ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
        }

        // area fill
        ctx.beginPath(); ctx.moveTo(0, h);
        bwSamples.forEach(s => {
            ctx.lineTo(((s.t - tMin) / tRange) * w, h - (s.speed / maxS) * h);
        });
        ctx.lineTo(w, h); ctx.closePath();
        const grd = ctx.createLinearGradient(0, 0, 0, h);
        grd.addColorStop(0, color + '25'); grd.addColorStop(1, color + '03');
        ctx.fillStyle = grd; ctx.fill();

        // line
        ctx.beginPath();
        bwSamples.forEach((s, i) => {
            const x = ((s.t - tMin) / tRange) * w, y = h - (s.speed / maxS) * h;
            i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        });
        ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
    }

    // ═══════════════════════════════════════════════════════════
    // 3. SERVER SELECTION
    // ═══════════════════════════════════════════════════════════
    async function selectServer() {
        setPhase('server');
        statusText.textContent = 'Selecting optimal server…';
        statusText.classList.add('active');
        $('#server-title').textContent = 'Selecting Server…';

        let best = 0, bestPing = Infinity;

        for (let i = 0; i < SERVERS.length; i++) {
            const card = $(`.server-card[data-idx="${i}"]`);
            card.classList.add('testing');
            try {
                const t0 = performance.now();
                await fetch(SERVERS[i].url, { cache: 'no-store', mode: 'no-cors' });
                const ms = performance.now() - t0;
                $(`#srv-ping-${i}`).textContent = ms.toFixed(0) + ' ms';
                if (ms < bestPing) { bestPing = ms; best = i; }
            } catch {
                $(`#srv-ping-${i}`).textContent = 'timeout';
            }
            card.classList.remove('testing');
        }

        // highlight selected
        document.querySelectorAll('.server-card').forEach(c => c.classList.remove('selected'));
        $(`.server-card[data-idx="${best}"]`).classList.add('selected');
        $('#server-title').textContent = `Server: ${SERVERS[best].name}`;
        return best;
    }

    // ═══════════════════════════════════════════════════════════
    // 4. PING / JITTER / PACKET LOSS
    // ═══════════════════════════════════════════════════════════
    async function testLatency() {
        setPhase('latency');
        statusText.textContent = 'Testing Ping…';

        // warm-up
        await fetch(CF_DOWN + '0', { cache: 'no-store' }).catch(() => { });

        const samples = [];
        for (let i = 0; i < 10; i++) {
            const t0 = performance.now();
            await fetch(CF_DOWN + '0&t=' + Date.now(), { cache: 'no-store' });
            samples.push(performance.now() - t0);
        }

        samples.sort((a, b) => a - b);
        const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
        const median = samples[Math.floor(samples.length / 2)];
        const min = samples[0];
        const max = samples[samples.length - 1];

        // jitter = avg difference between consecutive pings
        let jitterSum = 0;
        for (let i = 1; i < samples.length; i++) jitterSum += Math.abs(samples[i] - samples[i - 1]);
        const jitter = jitterSum / (samples.length - 1);

        return {
            ping: +avg.toFixed(2), median: +median.toFixed(2),
            min: +min.toFixed(2), max: +max.toFixed(2),
            jitter: +jitter.toFixed(2),
        };
    }

    async function testPacketLoss() {
        statusText.textContent = 'Testing Packet Loss…';
        const TOTAL = 20;
        let lost = 0;

        const promises = [];
        for (let i = 0; i < TOTAL; i++) {
            promises.push(
                fetch(CF_DOWN + '0&pl=' + i, { cache: 'no-store' })
                    .then(() => { })
                    .catch(() => { lost++; })
            );
        }
        await Promise.all(promises);
        return +((lost / TOTAL) * 100).toFixed(1);
    }

    // ═══════════════════════════════════════════════════════════
    // 5. DOWNLOAD
    // ═══════════════════════════════════════════════════════════
    async function testDownload() {
        setPhase('download');
        statusText.textContent = 'Testing Download…';
        bwSamples = [];
        setGauge(0);

        const SIZE = 25 * 1024 * 1024;
        const t0 = performance.now();
        const res = await fetch(CF_DOWN + SIZE + '&t=' + Date.now(), { cache: 'no-store' });
        const reader = res.body.getReader();
        let total = 0;

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.length;
            const elapsed = (performance.now() - t0) / 1000;
            if (elapsed > 0) {
                const mbps = (total * 8) / elapsed / (1024 * 1024);
                setGauge(mbps);
                bwSamples.push({ t: performance.now(), speed: mbps });
                drawBW('#22c55e');
            }
        }

        const elapsed = (performance.now() - t0) / 1000;
        return +((total * 8) / elapsed / (1024 * 1024)).toFixed(2);
    }

    // ═══════════════════════════════════════════════════════════
    // 6. UPLOAD
    // ═══════════════════════════════════════════════════════════
    async function testUpload() {
        setPhase('upload');
        statusText.textContent = 'Testing Upload…';
        bwSamples = [];
        setGauge(0);

        const SIZE = 5 * 1024 * 1024;
        const data = new Uint8Array(SIZE);
        crypto.getRandomValues(new Uint8Array(data.buffer, 0, Math.min(65536, SIZE)));
        for (let i = 65536; i < SIZE; i += 65536) data.set(data.subarray(0, Math.min(65536, SIZE - i)), i);

        const t0 = performance.now();
        await fetch(CF_UP, { method: 'POST', body: data.buffer });
        const elapsed = (performance.now() - t0) / 1000;
        const mbps = (SIZE * 8) / elapsed / (1024 * 1024);
        setGauge(mbps);
        bwSamples.push({ t: t0, speed: 0 }, { t: performance.now(), speed: mbps });
        drawBW('#6366f1');
        return +mbps.toFixed(2);
    }

    // ═══════════════════════════════════════════════════════════
    // 7. QUALITY RATING & RECOMMENDATIONS
    // ═══════════════════════════════════════════════════════════
    function calcQuality(r) {
        let score = 100;
        if (r.ping > 150) score -= 25; else if (r.ping > 80) score -= 15; else if (r.ping > 40) score -= 5;
        if (r.download < 5) score -= 30; else if (r.download < 15) score -= 20; else if (r.download < 50) score -= 10;
        if (r.upload < 2) score -= 15; else if (r.upload < 5) score -= 10; else if (r.upload < 10) score -= 5;
        if (r.jitter > 30) score -= 15; else if (r.jitter > 15) score -= 10; else if (r.jitter > 5) score -= 5;
        if (r.packetLoss > 5) score -= 20; else if (r.packetLoss > 2) score -= 15; else if (r.packetLoss > 0) score -= 5;
        score = Math.max(0, Math.min(100, score));

        let grade, rating, color;
        if (score >= 90) { grade = 'A+'; rating = 'Excellent'; color = '#22c55e'; }
        else if (score >= 80) { grade = 'A'; rating = 'Excellent'; color = '#22c55e'; }
        else if (score >= 70) { grade = 'B'; rating = 'Good'; color = '#3b82f6'; }
        else if (score >= 55) { grade = 'C'; rating = 'Average'; color = '#eab308'; }
        else if (score >= 40) { grade = 'D'; rating = 'Poor'; color = '#f97316'; }
        else { grade = 'F'; rating = 'Poor'; color = '#ef4444'; }

        return { score, grade, rating, color };
    }

    function getRecommendations(r) {
        const rec = (good, ok) => good ? 'excellent' : ok ? 'fair' : 'poor';
        const labels = { excellent: '✅ Excellent', fair: '⚠️ Fair', poor: '❌ Poor' };
        const gaming = rec(r.ping < 50 && r.jitter < 15 && r.packetLoss < 1,
            r.ping < 100 && r.jitter < 30 && r.packetLoss < 3);
        const streaming = rec(r.download >= 25, r.download >= 5);
        const video = rec(r.download >= 5 && r.upload >= 2 && r.ping < 80,
            r.download >= 2 && r.upload >= 1 && r.ping < 150);
        const browsing = rec(r.download >= 5 && r.ping < 100, r.download >= 1);
        return { gaming, streaming, video, browsing, labels };
    }

    function renderQuality(r) {
        const q = calcQuality(r);
        const badge = $('#grade-badge');
        badge.textContent = q.grade;
        badge.style.background = q.color;
        badge.style.boxShadow = `0 4px 24px ${q.color}40`;
        $('#grade-rating').textContent = q.rating;
        $('#grade-rating').style.color = q.color;
        $('#grade-desc').textContent = `Network score: ${q.score}/100`;

        const recs = getRecommendations(r);
        const apply = (id, key) => {
            const el = $(`#${id}-status`);
            el.textContent = recs.labels[recs[key]];
            el.className = 'rec-status ' + recs[key];
        };
        apply('rec-gaming', 'gaming');
        apply('rec-streaming', 'streaming');
        apply('rec-video', 'video');
        apply('rec-browsing', 'browsing');
    }

    // Stability score
    function calcStability(jitter, packetLoss) {
        let s = 100;
        s -= Math.min(jitter * 1.5, 40);
        s -= packetLoss * 8;
        return Math.max(0, Math.round(s));
    }

    // ═══════════════════════════════════════════════════════════
    // 8. PHASES UI
    // ═══════════════════════════════════════════════════════════
    const PHASES = ['server', 'latency', 'download', 'upload'];
    function setPhase(name) {
        const idx = PHASES.indexOf(name);
        PHASES.forEach((p, i) => {
            const el = $(`#ph-${p}`);
            el.classList.remove('active', 'done');
            if (i < idx) el.classList.add('done');
            else if (i === idx) el.classList.add('active');
        });
    }
    function allPhasesDone() {
        PHASES.forEach(p => { const el = $(`#ph-${p}`); el.classList.remove('active'); el.classList.add('done'); });
    }

    // ═══════════════════════════════════════════════════════════
    // 9. FULL TEST
    // ═══════════════════════════════════════════════════════════
    async function runTest() {
        if (isTesting) return;
        isTesting = true;
        startBtn.disabled = true;
        spinnerEl.classList.remove('hidden');
        resultsEl.classList.add('hidden');
        qualityEl.classList.add('hidden');
        actionsEl.classList.add('hidden');
        setGauge(0);

        try {
            await selectServer();
            const lat = await testLatency();
            const packetLoss = await testPacketLoss();
            const download = await testDownload();
            const upload = await testUpload();

            const stability = calcStability(lat.jitter, packetLoss);

            results = {
                ping: lat.ping, pingMin: lat.min, pingMax: lat.max, pingMedian: lat.median,
                jitter: lat.jitter, packetLoss, download, upload, stability,
                ip: $('#isp-ip').textContent,
                isp: $('#isp-name').textContent,
                location: $('#isp-location').textContent,
            };

            // Render results
            $('#res-ping').textContent = lat.ping;
            $('#res-ping-detail').textContent = `Min ${lat.min} · Max ${lat.max} · Med ${lat.median}`;
            $('#res-download').textContent = download;
            $('#res-upload').textContent = upload;
            $('#res-jitter').textContent = lat.jitter;
            $('#res-loss').textContent = packetLoss;
            $('#res-stability').textContent = stability;

            renderQuality(results);

            allPhasesDone();
            resultsEl.classList.remove('hidden');
            qualityEl.classList.remove('hidden');
            actionsEl.classList.remove('hidden');
            statusText.textContent = 'Test Complete!';
            statusText.classList.remove('active');
        } catch (err) {
            statusText.textContent = 'Error: ' + err.message;
            statusText.classList.remove('active');
            console.error(err);
        } finally {
            isTesting = false;
            startBtn.disabled = false;
            spinnerEl.classList.add('hidden');
        }
    }

    // ═══════════════════════════════════════════════════════════
    // 10. PDF EXPORT
    // ═══════════════════════════════════════════════════════════
    function exportPDF() {
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF();
        const r = results;
        const now = new Date().toLocaleString();

        // Header
        doc.setFillColor(99, 102, 241);
        doc.rect(0, 0, 210, 38, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFontSize(20); doc.setFont('helvetica', 'bold');
        doc.text('SpeedPulse Pro', 16, 18);
        doc.setFontSize(11); doc.setFont('helvetica', 'normal');
        doc.text('Network Performance Report', 16, 28);
        doc.setFontSize(9);
        doc.text(now, 210 - 16 - doc.getTextWidth(now), 28);

        // Connection info
        doc.setTextColor(60, 60, 60);
        doc.setFontSize(13); doc.setFont('helvetica', 'bold');
        doc.text('Connection Details', 16, 52);
        doc.setFontSize(10); doc.setFont('helvetica', 'normal');
        doc.text(`IP Address:  ${r.ip}`, 16, 62);
        doc.text(`ISP:         ${r.isp}`, 16, 70);
        doc.text(`Location:    ${r.location}`, 16, 78);

        // Divider
        doc.setDrawColor(220, 220, 220); doc.line(16, 84, 194, 84);

        // Results
        doc.setFontSize(13); doc.setFont('helvetica', 'bold');
        doc.text('Test Results', 16, 96);
        doc.setFontSize(10); doc.setFont('helvetica', 'normal');
        const rows = [
            ['Ping', `${r.ping} ms`, `Min ${r.pingMin} · Max ${r.pingMax} · Median ${r.pingMedian}`],
            ['Download', `${r.download} Mbps`, ''],
            ['Upload', `${r.upload} Mbps`, ''],
            ['Jitter', `${r.jitter} ms`, ''],
            ['Packet Loss', `${r.packetLoss}%`, ''],
            ['Stability', `${r.stability}/100`, ''],
        ];
        let y = 106;
        rows.forEach(([label, value, detail]) => {
            doc.setFont('helvetica', 'bold'); doc.text(label + ':', 16, y);
            doc.setFont('helvetica', 'normal'); doc.text(value, 60, y);
            if (detail) { doc.setFontSize(8); doc.text(detail, 100, y); doc.setFontSize(10); }
            y += 10;
        });

        // Quality
        doc.setDrawColor(220, 220, 220); doc.line(16, y + 2, 194, y + 2);
        y += 14;
        const q = calcQuality(r);
        doc.setFontSize(13); doc.setFont('helvetica', 'bold');
        doc.text('Network Quality', 16, y);
        y += 10;
        doc.setFontSize(11); doc.setFont('helvetica', 'normal');
        doc.text(`Grade: ${q.grade} (${q.rating}) - Score: ${q.score}/100`, 16, y);

        // Recommendations
        y += 14;
        doc.setFontSize(13); doc.setFont('helvetica', 'bold');
        doc.text('Recommendations', 16, y);
        y += 10;
        const recs = getRecommendations(r);
        doc.setFontSize(10); doc.setFont('helvetica', 'normal');
        doc.text(`Gaming:       ${recs.labels[recs.gaming]}`, 16, y); y += 8;
        doc.text(`Streaming:    ${recs.labels[recs.streaming]}`, 16, y); y += 8;
        doc.text(`Video Calling: ${recs.labels[recs.video]}`, 16, y); y += 8;
        doc.text(`Browsing:     ${recs.labels[recs.browsing]}`, 16, y);

        doc.save('speedpulse-report.pdf');
    }

    // ═══════════════════════════════════════════════════════════
    // 11. COPY RESULTS
    // ═══════════════════════════════════════════════════════════
    function copyResults() {
        const r = results;
        const q = calcQuality(r);
        const text = [
            '⚡ SpeedPulse Pro - Network Report',
            `Date: ${new Date().toLocaleString()}`,
            `ISP: ${r.isp} | Location: ${r.location}`,
            '',
            `Ping: ${r.ping} ms (Min ${r.pingMin} · Max ${r.pingMax})`,
            `Download: ${r.download} Mbps`,
            `Upload: ${r.upload} Mbps`,
            `Jitter: ${r.jitter} ms`,
            `Packet Loss: ${r.packetLoss}%`,
            `Stability: ${r.stability}/100`,
            `Grade: ${q.grade} (${q.rating})`,
        ].join('\n');

        navigator.clipboard.writeText(text).then(() => {
            const btn = $('#copy-btn');
            btn.textContent = '✓ Copied!';
            setTimeout(() => { btn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg> Copy Results'; }, 2000);
        });
    }

    // ═══════════════════════════════════════════════════════════
    // 12. ISP DETECTION
    // ═══════════════════════════════════════════════════════════
    async function fetchISP() {
        try {
            const res = await fetch('https://ipapi.co/json/');
            const d = await res.json();
            $('#isp-ip').textContent = d.ip || '-';
            $('#isp-name').textContent = d.org || '-';
            $('#isp-location').textContent = [d.city, d.country_name].filter(Boolean).join(', ') || '-';
        } catch {
            $('#isp-ip').textContent = 'N/A';
            $('#isp-name').textContent = 'N/A';
            $('#isp-location').textContent = 'N/A';
        }
    }

    // ═══════════════════════════════════════════════════════════
    // 13. CONNECTION TYPE
    // ═══════════════════════════════════════════════════════════
    function detectConnection() {
        const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        if (conn && conn.effectiveType) {
            connBadge.textContent = conn.effectiveType.toUpperCase();
            connBadge.classList.remove('hidden');
        }
    }

    // ═══════════════════════════════════════════════════════════
    // 14. THEME TOGGLE (no persistence)
    // ═══════════════════════════════════════════════════════════
    function toggleTheme() {
        const cur = document.documentElement.getAttribute('data-theme');
        document.documentElement.setAttribute('data-theme', cur === 'dark' ? 'light' : 'dark');
    }

    // ═══════════════════════════════════════════════════════════
    // 15. INIT
    // ═══════════════════════════════════════════════════════════
    function init() {
        fetchISP();
        detectConnection();
        startBtn.addEventListener('click', runTest);
        themeToggle.addEventListener('click', toggleTheme);
        $('#export-btn').addEventListener('click', exportPDF);
        $('#copy-btn').addEventListener('click', copyResults);
    }

    init();
})();
