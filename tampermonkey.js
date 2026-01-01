// ==UserScript==
// @name         LinkedIn Candidate Automation (DOM-safe)
// @namespace    http://tampermonkey.net/
// @version      3.1
// @description  Automate candidate processing - DOM-safe version for LinkedIn CSP
// @author       NINJIO Engineering
// @match        https://www.linkedin.com/hiring/*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addStyle
// @grant        GM_download
// @connect      homework.metacto.com
// @connect      ninjio.atlassian.net
// @run-at       document-idle
// ==/UserScript==

(function() {
    'use strict';

    console.log('[LinkedIn Automation v2.4] Starting...');

    // ============================================================
    // CONFIGURATION
    // ============================================================
    const CONFIG = {
        atsUrl: 'https://homework.metacto.com/admin',
        jobOpening: 'NINJIO Backend Pod3',
        messageTemplate: `Hi {{name}}, thank you for your interest in our team! We're skipping the traditional phone screen and doing something way better instead.

I have added you to our coding assignment platform where you can show off your skills on your own time (~2 hours). You'll get a magic link to log in and can use AI tools, Stack Overflow, whatever you normally code with.

Way more fun than a 15-minute call where we both pretend to learn something useful 😄

The assignment actually mirrors real work you'd be doing here, so it's a much better fit test for everyone.

Access https://homework.metacto.com/ to start - use the email in your resume to login! After requesting login, please check your Spam folder for the sign-in magic link email.`,
        messageSignature: 'homework.metacto.com',
        delays: {
            quick: [400, 700],
            fast: [2500, 11800],
            slow: [7500, 22000],
            super_slow: [14000, 31000],
            typing: [30, 90]
        }
    };

    // ============================================================
    // STATE
    // ============================================================
    let processing = false;
    let paused = false;
    let candidates = [];
    let currentIndex = 0;
    let processedCount = 0;
    let errorCount = 0;
    let csvData = [];
    let logEl = null;

    // ============================================================
    // UTILITIES
    // ============================================================
    const rand = (min, max) => Math.random() * (max - min) + min;
    const sleep = range => Array.isArray(range) 
        ? new Promise(r => setTimeout(r, rand(...range)))
        : new Promise(r => setTimeout(r, range));
    
    const { quick, fast, slow, super_slow, typing } = CONFIG.delays;

    function findByText(tag, text) {
        for (const el of document.querySelectorAll(tag)) {
            if (el.textContent.toLowerCase().includes(text.toLowerCase())) return el;
        }
        return null;
    }

    function findButton(text) {
        return findByText('button', text) || findByText('[role="button"]', text);
    }

    const sanitize = str => str.replace(/[<>:"/\\|?*]/g, '_');

    // ============================================================
    // LOGGING
    // ============================================================
    function log(msg, type = 'info') {
        const time = new Date().toLocaleTimeString();
        const icon = { info: 'ℹ️', success: '✅', error: '❌', warning: '⚠️' }[type] || 'ℹ️';
        console.log(`[LinkedIn Automation ${time}] ${icon} ${msg}`);
        
        if (logEl) {
            const line = document.createElement('div');
            line.style.cssText = 'margin-bottom:2px;font-size:10px;';
            const colors = { info: '#aaa', success: '#27ae60', error: '#e74c3c', warning: '#f39c12' };
            line.textContent = `[${time}] ${icon} ${msg}`;
            line.style.color = colors[type] || '#aaa';
            logEl.appendChild(line);
            logEl.scrollTop = logEl.scrollHeight;
        }
    }

    // ============================================================
    // UI - Built with DOM methods (no innerHTML)
    // ============================================================
    function createEl(tag, styles = {}, attrs = {}) {
        const el = document.createElement(tag);
        Object.assign(el.style, styles);
        for (const [k, v] of Object.entries(attrs)) {
            if (k === 'text') el.textContent = v;
            else if (k === 'onclick') el.onclick = v;
            else el.setAttribute(k, v);
        }
        return el;
    }

    function createDashboard() {
        console.log('[LinkedIn Automation] Creating DOM-safe dashboard...');
        
        // Remove existing
        const old = document.getElementById('li-auto-dash');
        if (old) old.remove();

        // Main container
        const dash = createEl('div', {
            position: 'fixed',
            top: '20px',
            right: '20px',
            width: '340px',
            background: '#1a1a2e',
            border: '2px solid #0A66C2',
            borderRadius: '12px',
            padding: '15px',
            boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
            zIndex: '999999',
            fontFamily: 'Arial, sans-serif',
            color: '#fff'
        }, { id: 'li-auto-dash' });

        // Title bar
        const titleBar = createEl('div', { display: 'flex', justifyContent: 'space-between', marginBottom: '10px' });
        const title = createEl('span', { color: '#0A66C2', fontWeight: 'bold', fontSize: '14px' }, { text: '🤖 Candidate Automation v3.1' });
        const minimize = createEl('button', { background: 'none', border: 'none', color: '#888', cursor: 'pointer', fontSize: '16px' }, { text: '—' });
        titleBar.appendChild(title);
        titleBar.appendChild(minimize);
        dash.appendChild(titleBar);

        // Content wrapper (for minimize toggle)
        const content = createEl('div', {}, { id: 'li-auto-content' });

        // Stats row
        const statsRow = createEl('div', { display: 'flex', justifyContent: 'space-around', marginBottom: '10px', background: 'rgba(255,255,255,0.05)', padding: '10px', borderRadius: '6px' });
        
        const statBox = (id, label, color) => {
            const box = createEl('div', { textAlign: 'center' });
            const num = createEl('div', { fontSize: '20px', fontWeight: 'bold', color }, { id, text: '0' });
            const lbl = createEl('div', { fontSize: '9px', color: '#888' }, { text: label });
            box.appendChild(num);
            box.appendChild(lbl);
            return box;
        };
        
        statsRow.appendChild(statBox('stat-done', 'Done', '#0A66C2'));
        statsRow.appendChild(statBox('stat-total', 'Total', '#27ae60'));
        statsRow.appendChild(statBox('stat-err', 'Errors', '#e74c3c'));
        content.appendChild(statsRow);

        // Status
        const statusRow = createEl('div', { display: 'flex', justifyContent: 'space-between', marginBottom: '8px', fontSize: '11px' });
        statusRow.appendChild(createEl('span', { color: '#888' }, { text: 'Status:' }));
        statusRow.appendChild(createEl('span', { color: '#0A66C2' }, { id: 'stat-status', text: 'Ready' }));
        content.appendChild(statusRow);

        // Buttons
        const btnRow = createEl('div', { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', marginBottom: '10px' });
        
        const btn = (text, bg, onclick) => createEl('button', {
            padding: '8px 4px',
            background: bg,
            color: '#fff',
            border: 'none',
            borderRadius: '6px',
            cursor: 'pointer',
            fontWeight: 'bold',
            fontSize: '10px'
        }, { text, onclick });
        
        btnRow.appendChild(btn('🔍 SCAN', '#2563eb', scanCandidates));
        const startBtn = btn('▶ START', '#0A66C2', startProcessing);
        startBtn.id = 'btn-start';
        btnRow.appendChild(startBtn);
        const pauseBtn = btn('⏸ PAUSE', '#f5a623', togglePause);
        pauseBtn.id = 'btn-pause';
        btnRow.appendChild(pauseBtn);
        btnRow.appendChild(btn('📥 CSV', '#27ae60', exportCSV));
        content.appendChild(btnRow);

        // Options
        const optBox = createEl('div', { background: 'rgba(255,255,255,0.05)', padding: '10px', borderRadius: '6px', marginBottom: '10px' });
        const optTitle = createEl('div', { fontSize: '10px', color: '#888', marginBottom: '6px' }, { text: 'Actions:' });
        optBox.appendChild(optTitle);
        
        const optGrid = createEl('div', { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' });
        
        const checkbox = (id, label, checked = false) => {
            const wrap = createEl('label', { display: 'flex', alignItems: 'center', fontSize: '11px', color: '#ccc', cursor: 'pointer' });
            const cb = createEl('input', { marginRight: '5px' }, { type: 'checkbox', id });
            if (checked) cb.checked = true;
            wrap.appendChild(cb);
            wrap.appendChild(document.createTextNode(label));
            return wrap;
        };
        
        optGrid.appendChild(checkbox('opt-extract', 'Extract Data', true));
        optGrid.appendChild(checkbox('opt-resume', 'Download Resume', true));
        optGrid.appendChild(checkbox('opt-message', 'Send Message', false));
        optGrid.appendChild(checkbox('opt-ats', 'Add to ATS', false));
        optBox.appendChild(optGrid);
        content.appendChild(optBox);

        // Speed slider
        const speedRow = createEl('div', { display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' });
        speedRow.appendChild(createEl('span', { fontSize: '10px', color: '#888' }, { text: 'Speed:' }));
        const slider = createEl('input', { flex: '1' }, { type: 'range', min: '1', max: '5', value: '2', id: 'speed-slider' });
        const speedVal = createEl('span', { fontSize: '10px', color: '#0A66C2', minWidth: '25px' }, { id: 'speed-val', text: '2x' });
        slider.oninput = () => { speedVal.textContent = slider.value + 'x'; };
        speedRow.appendChild(slider);
        speedRow.appendChild(speedVal);
        content.appendChild(speedRow);

        // Log area
        const logBox = createEl('div', {
            maxHeight: '120px',
            overflowY: 'auto',
            background: 'rgba(0,0,0,0.3)',
            border: '1px solid rgba(255,255,255,0.1)',
            borderRadius: '6px',
            padding: '8px',
            fontFamily: 'monospace',
            fontSize: '9px'
        }, { id: 'li-auto-log' });
        content.appendChild(logBox);
        logEl = logBox;

        dash.appendChild(content);
        
        // Minimize toggle
        minimize.onclick = () => {
            content.style.display = content.style.display === 'none' ? 'block' : 'none';
        };

        document.body.appendChild(dash);
        log('Dashboard ready! Click SCAN to find candidates', 'success');
    }

    function updateStats() {
        const done = document.getElementById('stat-done');
        const total = document.getElementById('stat-total');
        const err = document.getElementById('stat-err');
        if (done) done.textContent = processedCount;
        if (total) total.textContent = candidates.length;
        if (err) err.textContent = errorCount;
    }

    function setStatus(text) {
        const el = document.getElementById('stat-status');
        if (el) el.textContent = text;
    }

    // ============================================================
    // SCANNING (with infinite scroll support)
    // ============================================================
    async function scanCandidates() {
        candidates = [];
        csvData = [];
        log('Scanning for candidates...', 'info');

        // Find the scrollable container
        const applicantList = document.querySelector('[data-testid="applicantListCollectionRef"]');
        if (!applicantList) {
            log('Applicant list not found. Are you on the Applicants tab?', 'error');
            return;
        }

        // Find the scroll container (parent with overflow)
        let scrollContainer = applicantList;
        let parent = applicantList.parentElement;
        while (parent) {
            const style = getComputedStyle(parent);
            if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
                scrollContainer = parent;
                break;
            }
            parent = parent.parentElement;
        }

        log('Loading all candidates via scroll...', 'info');
        setStatus('Scrolling...');

        let lastCount = 0;
        let sameCountTimes = 0;
        const maxScrollAttempts = 50; // Safety limit
        let scrollAttempts = 0;

        // Scroll loop to load all candidates
        while (scrollAttempts < maxScrollAttempts) {
            // Count current cards
            const currentCards = applicantList.querySelectorAll('div[role="button"]');
            const visibleCards = Array.from(currentCards).filter(div => {
                return div.offsetHeight > 50 && div.querySelector('img, figure');
            });

            log(`Loaded ${visibleCards.length} candidates...`, 'info');

            // Check if we've stopped loading new ones
            if (visibleCards.length === lastCount) {
                sameCountTimes++;
                if (sameCountTimes >= 3) {
                    log('No more candidates to load', 'info');
                    break;
                }
            } else {
                sameCountTimes = 0;
                lastCount = visibleCards.length;
            }

            // Scroll down
            scrollContainer.scrollTo({
                top: scrollContainer.scrollHeight,
                behavior: 'smooth'
            });

            // Wait for content to load
            await sleep([800, 1200]);
            scrollAttempts++;

            // Update UI
            const totalEl = document.getElementById('stat-total');
            if (totalEl) totalEl.textContent = visibleCards.length;
        }

        // Now extract all loaded candidates
        let allCards = Array.from(applicantList.querySelectorAll('div[role="button"]')).filter(div => {
            const hasImage = div.querySelector('img, figure');
            const isVisible = div.offsetHeight > 50;
            return hasImage && isVisible;
        });

        // Remove nested duplicates - keep only outermost matching elements
        allCards = allCards.filter(card => {
            // Check if this card is inside another card we already have
            return !allCards.some(other => other !== card && other.contains(card));
        });

        log(`Found ${allCards.length} unique candidates after scrolling`, 'info');

        // Scroll back to top
        scrollContainer.scrollTo({ top: 0, behavior: 'smooth' });
        await sleep(500);

        // Extract candidate info
        allCards.forEach((card, i) => {
            let name = 'Unknown';
            
            // Method 1: aria-label contains the name (most reliable)
            const ariaEl = card.querySelector('[aria-label*=","]');
            if (ariaEl) {
                const ariaLabel = ariaEl.getAttribute('aria-label');
                name = ariaLabel.split(',')[0].trim();
            }
            
            // Method 2: Fallback to text parsing
            if (name === 'Unknown') {
                const textNodes = card.querySelectorAll('span, p');
                for (const node of textNodes) {
                    let txt = node.textContent.trim();
                    
                    if (txt.length < 3 || txt.length > 50) continue;
                    if (txt.includes('/5') || txt.includes('Must-have') || txt.includes('Preferred')) continue;
                    if (/^(Software|Senior|Lead|Full|Engineer|Developer|Manager|Director)/i.test(txt)) continue;
                    
                    txt = txt.replace(/\s*[·•]\s*(1st|2nd|3rd).*$/i, '').trim();
                    
                    if (/^[A-Z][a-záàâãéèêíïóôõöúçñ'-]+\s+[A-Z][a-záàâãéèêíïóôõöúçñ'-]*\.?/.test(txt)) {
                        name = txt.split('\n')[0].trim();
                        break;
                    }
                }
            }

            candidates.push({
                index: i,
                element: card,
                name,
                email: null,
                phone: null,
                resumeUrl: null,
                processed: false
            });
        });

        log(`Detected ${candidates.length} candidates total`, 'success');
        setStatus('Ready');
        updateStats();
    }

    // ============================================================
    // DATA EXTRACTION
    // ============================================================
    async function extractCandidateData(candidate) {
        // Click candidate to load details
        if (candidate.element) {
            const link = candidate.element.querySelector('a') || candidate.element;
            link.click();
            await sleep(slow);
        }

        // Get name from detail pane
        const nameEl = document.querySelector('h1');
        if (nameEl) {
            candidate.name = nameEl.textContent.trim().split('\n')[0];
        }

        // Try Contact button
        const contactBtn = findButton('Contact');
        if (contactBtn) {
            contactBtn.click();
            await sleep(fast);

            const emailEl = document.querySelector('a[href^="mailto:"]');
            if (emailEl) {
                candidate.email = emailEl.href.replace('mailto:', '').trim();
            }

            const phoneEl = document.querySelector('a[href^="tel:"]');
            if (phoneEl) {
                candidate.phone = phoneEl.href.replace('tel:', '').trim();
            }

            // Close dropdown
            document.body.click();
            await sleep(quick);
        }

        // Fallback email search
        if (!candidate.email) {
            const match = document.body.innerText.match(/[\w.-]+@[\w.-]+\.\w{2,}/);
            if (match) candidate.email = match[0];
        }

        return candidate;
    }

    async function downloadResume(candidate) {
        const resumeLink = document.querySelector('a[href*="resume"], a[href*=".pdf"]') || findByText('a', 'Resume');
        
        if (resumeLink && resumeLink.href) {
            candidate.resumeUrl = resumeLink.href;
            const filename = `${sanitize(candidate.name)}_${Date.now()}.pdf`;
            
            try {
                if (typeof GM_download !== 'undefined') {
                    GM_download({ url: resumeLink.href, name: filename, saveAs: false });
                    log(`Resume downloaded: ${filename}`, 'success');
                }
            } catch (e) {
                log(`Resume URL: ${resumeLink.href}`, 'info');
            }
            await sleep(slow);
        }
        return candidate;
    }

    async function sendMessage(candidate) {
        const msgBtn = findButton('Message');
        if (!msgBtn) throw new Error('Message button not found');

        msgBtn.click();
        await sleep(fast);

        // Wait for message dialog
        let msgInput = null;
        for (let i = 0; i < 20 && !msgInput; i++) {
            msgInput = document.querySelector('[contenteditable="true"], textarea');
            if (!msgInput) await sleep([200, 400]);
        }

        if (!msgInput) throw new Error('Message input not found');

        // Check for existing conversation
        const existingMsgs = document.querySelectorAll('[class*="msg-s-message"]');
        for (const msg of existingMsgs) {
            if (msg.textContent.includes(CONFIG.messageSignature)) {
                log(`Already messaged ${candidate.name}`, 'warning');
                return;
            }
        }

        // Type message
        const firstName = candidate.name.split(' ')[0];
        const message = CONFIG.messageTemplate.replace('{{name}}', firstName);

        msgInput.focus();
        await sleep(quick);

        // Type character by character
        for (const char of message) {
            if (msgInput.contentEditable === 'true') {
                document.execCommand('insertText', false, char);
            } else {
                msgInput.value += char;
                msgInput.dispatchEvent(new Event('input', { bubbles: true }));
            }
            await sleep(typing);
        }

        await sleep(quick);

        // Send
        const sendBtn = document.querySelector('[class*="send-button"], button[type="submit"]') || findButton('Send');
        if (sendBtn && !sendBtn.disabled) {
            sendBtn.click();
            log(`Message sent to ${candidate.name}`, 'success');
            await sleep(slow);
        }
    }

    async function addToATS(candidate) {
        if (!candidate.email) throw new Error('No email for ATS');

        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method: 'POST',
                url: CONFIG.atsUrl,
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                data: `email=${encodeURIComponent(candidate.email)}&job_opening=${encodeURIComponent(CONFIG.jobOpening)}&name=${encodeURIComponent(candidate.name)}`,
                onload: r => r.status >= 200 && r.status < 300 ? resolve(true) : reject(new Error(`ATS: ${r.status}`)),
                onerror: () => reject(new Error('ATS failed'))
            });
        });
    }

    // ============================================================
    // MAIN LOOP
    // ============================================================
    async function startProcessing() {
        if (processing) return;

        if (candidates.length === 0) {
            scanCandidates();
            if (candidates.length === 0) {
                log('No candidates to process', 'error');
                return;
            }
        }

        processing = true;
        paused = false;
        setStatus('Running...');

        const startBtn = document.getElementById('btn-start');
        if (startBtn) {
            startBtn.textContent = '⏹ STOP';
            startBtn.style.background = '#e74c3c';
            startBtn.onclick = stopProcessing;
        }

        const opts = {
            extract: document.getElementById('opt-extract')?.checked,
            resume: document.getElementById('opt-resume')?.checked,
            message: document.getElementById('opt-message')?.checked,
            ats: document.getElementById('opt-ats')?.checked
        };

        for (let i = currentIndex; i < candidates.length; i++) {
            if (!processing) break;

            while (paused) {
                await sleep(500);
                if (!processing) break;
            }

            currentIndex = i;
            const c = candidates[i];

            log(`Processing ${i + 1}/${candidates.length}: ${c.name}`, 'info');

            if (c.element) {
                c.element.scrollIntoView({ behavior: 'smooth', block: 'center' });
                await sleep(quick);
            }

            try {
                if (opts.extract) {
                    await extractCandidateData(c);
                    if (c.email) log(`Email: ${c.email}`, 'success');
                }

                if (opts.resume) await downloadResume(c);
                if (opts.message) await sendMessage(c);
                if (opts.ats && c.email) {
                    await addToATS(c);
                    log(`Added to ATS: ${c.email}`, 'success');
                }

                csvData.push({
                    name: c.name,
                    email: c.email || '',
                    phone: c.phone || '',
                    resumeUrl: c.resumeUrl || ''
                });

                c.processed = true;
                processedCount++;
                errorCount = 0;

            } catch (err) {
                errorCount++;
                log(`Error: ${err.message}`, 'error');
                csvData.push({ name: c.name, email: 'ERROR', phone: '', resumeUrl: '' });

                if (errorCount >= 3) {
                    log('Too many errors - pausing', 'warning');
                    paused = true;
                    setStatus('Paused (errors)');
                }
            }

            updateStats();

            const mult = parseInt(document.getElementById('speed-slider')?.value || 2);
            await sleep([slow[0] * mult / 2, slow[1] * mult / 2]);
        }

        if (processing && currentIndex >= candidates.length - 1) {
            log(`Done! Processed ${processedCount} candidates`, 'success');
            setStatus('Completed');
        }

        processing = false;
        resetStartBtn();
    }

    function stopProcessing() {
        processing = false;
        setStatus('Stopped');
        log('Stopped', 'warning');
        resetStartBtn();
    }

    function togglePause() {
        paused = !paused;
        const btn = document.getElementById('btn-pause');
        if (paused) {
            setStatus('Paused');
            if (btn) { btn.textContent = '▶ RESUME'; btn.style.background = '#27ae60'; }
            log('Paused', 'warning');
        } else {
            setStatus('Running...');
            if (btn) { btn.textContent = '⏸ PAUSE'; btn.style.background = '#f5a623'; }
            log('Resumed', 'info');
        }
    }

    function resetStartBtn() {
        const btn = document.getElementById('btn-start');
        if (btn) {
            btn.textContent = '▶ START';
            btn.style.background = '#0A66C2';
            btn.onclick = startProcessing;
        }
    }

    // ============================================================
    // CSV EXPORT
    // ============================================================
    function exportCSV() {
        if (csvData.length === 0) {
            log('No data to export', 'warning');
            return;
        }

        const headers = 'Name,Email,Phone,Resume URL\n';
        const rows = csvData.map(c => `"${c.name}","${c.email}","${c.phone}","${c.resumeUrl}"`).join('\n');
        const csv = headers + rows;

        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `linkedin_candidates_${new Date().toISOString().split('T')[0]}.csv`;
        a.click();
        URL.revokeObjectURL(url);

        log(`Exported ${csvData.length} candidates`, 'success');
    }

    // ============================================================
    // INIT
    // ============================================================
    if (window.location.href.includes('/hiring')) {
        setTimeout(createDashboard, 500);
    }

    window.linkedInAutomation = { createDashboard, scanCandidates, startProcessing, exportCSV, candidates, csvData };
    console.log('[LinkedIn Automation v2.4] Ready. Use window.linkedInAutomation for debugging.');
})();
