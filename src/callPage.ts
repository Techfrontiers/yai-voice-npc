/** Browser call page for Yai. No secrets, no external CDNs, bilingual TH/EN, mobile-ready. */
export function callPageHtml(): string {
  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#3a2312">
  <title>โทรหายาย · Call Yai</title>
  <style>
    :root {
      color-scheme: light;
      --bg-a: #fbf4e8;
      --bg-b: #f0dfca;
      --card: #fffaf2;
      --line: #dcc6ab;
      --ink: #342010;
      --muted: #785d44;
      --accent: #9a4414;
      --accent-hover: #7f350d;
      --gold: #d99a38;
      --sage: #2e6b4f;
      --danger-bg: #f6dfd3;
      --danger-ink: #7d2814;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100dvh;
      font-family: "Sarabun", "Noto Sans Thai", system-ui, -apple-system, sans-serif;
      background:
        radial-gradient(ellipse at 50% 0%, rgba(217, 154, 56, 0.22), transparent 52%),
        linear-gradient(165deg, var(--bg-a), var(--bg-b));
      color: var(--ink);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px 14px 28px;
    }
    main {
      width: min(100%, 440px);
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 26px;
      padding: 22px 22px 24px;
      box-shadow:
        0 20px 55px rgba(58, 35, 18, 0.14),
        0 2px 0 rgba(255, 255, 255, 0.7) inset;
      position: relative;
    }
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 14px;
    }
    .bkk-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 11px;
      border-radius: 999px;
      background: #f5e9d7;
      border: 1px solid #e2ccb0;
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--muted);
    }
    .bkk-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--sage);
      box-shadow: 0 0 0 3px rgba(46, 107, 79, 0.18);
    }
    .lang-toggle {
      display: inline-flex;
      border: 1px solid var(--line);
      border-radius: 999px;
      overflow: hidden;
      background: #f6ede0;
    }
    .lang-toggle button {
      border: 0;
      background: transparent;
      color: var(--muted);
      min-height: 30px;
      padding: 4px 11px;
      font-size: 0.75rem;
      font-weight: 700;
      letter-spacing: 0.04em;
      cursor: pointer;
    }
    .lang-toggle button[aria-pressed="true"] {
      background: var(--accent);
      color: #fff;
    }
    .hero {
      text-align: center;
      padding: 4px 0 14px;
    }
    .avatar-ring {
      width: 112px;
      height: 112px;
      margin: 0 auto 12px;
      border-radius: 50%;
      padding: 5px;
      background: linear-gradient(145deg, #f3d092, #d48c45);
      box-shadow: 0 10px 26px rgba(154, 68, 20, 0.22);
      position: relative;
      transition: transform 0.25s ease;
    }
    .avatar-ring.live {
      animation: pulse-ring 1.7s ease-in-out infinite;
    }
    @keyframes pulse-ring {
      0%, 100% { box-shadow: 0 0 0 0 rgba(46, 107, 79, 0.42), 0 10px 26px rgba(46, 107, 79, 0.22); }
      50% { box-shadow: 0 0 0 14px rgba(46, 107, 79, 0), 0 12px 30px rgba(46, 107, 79, 0.30); }
    }
    .avatar-ring svg {
      display: block;
      width: 100%;
      height: 100%;
      border-radius: 50%;
      background: #fae8cf;
    }
    h1 {
      font-size: 1.9rem;
      line-height: 1.15;
      margin: 0 0 6px;
      letter-spacing: -0.01em;
    }
    .subtitle {
      margin: 0;
      color: var(--muted);
      font-size: 0.96rem;
      line-height: 1.48;
    }
    .wave-bar {
      display: none;
      align-items: center;
      justify-content: center;
      gap: 4px;
      height: 22px;
      margin: 10px 0 0;
    }
    .wave-bar.active { display: flex; }
    .wave-bar span {
      width: 4px;
      border-radius: 99px;
      background: var(--sage);
      animation: eq 0.95s ease-in-out infinite;
    }
    .wave-bar span:nth-child(2) { animation-delay: 0.14s; }
    .wave-bar span:nth-child(3) { animation-delay: 0.28s; }
    .wave-bar span:nth-child(4) { animation-delay: 0.42s; }
    .wave-bar span:nth-child(5) { animation-delay: 0.56s; }
    @keyframes eq {
      0%, 100% { height: 5px; opacity: 0.5; }
      50% { height: 20px; opacity: 1; }
    }
    .timer {
      display: none;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 0.95rem;
      font-weight: 700;
      color: var(--sage);
      margin-top: 6px;
    }
    .timer.active { display: block; }
    .card-body {
      margin-top: 14px;
      padding-top: 14px;
      border-top: 1px dashed #e3cfb4;
    }
    label {
      display: block;
      font-size: 0.88rem;
      font-weight: 700;
      color: var(--muted);
      margin: 0 0 6px;
    }
    input, select {
      width: 100%;
      font-size: 1.05rem;
      font-family: inherit;
      padding: 13px 14px;
      border-radius: 13px;
      border: 1px solid #d4bfa4;
      background: #fff;
      color: var(--ink);
      margin-bottom: 13px;
      transition: border-color 0.15s, box-shadow 0.15s;
    }
    input:focus, select:focus {
      outline: none;
      border-color: var(--accent);
      box-shadow: 0 0 0 3px rgba(154, 68, 20, 0.15);
    }
    .actions {
      display: grid;
      grid-template-columns: 1.35fr 1fr;
      gap: 10px;
      margin-top: 6px;
    }
    .btn {
      font-family: inherit;
      font-size: 1.12rem;
      font-weight: 700;
      min-height: 54px;
      border: 0;
      border-radius: 15px;
      padding: 12px 14px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      transition: transform 0.1s, background 0.15s, opacity 0.15s;
    }
    .btn:active:not(:disabled) { transform: scale(0.98); }
    #call {
      background: linear-gradient(145deg, #b25219, var(--accent));
      color: #fff;
      box-shadow: 0 8px 20px rgba(154, 68, 20, 0.28);
    }
    #call:hover:not(:disabled) { background: linear-gradient(145deg, #9d4614, var(--accent-hover)); }
    #hangup {
      background: var(--danger-bg);
      color: var(--danger-ink);
    }
    .dtmf-row {
      display: none;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      margin-top: 10px;
    }
    .dtmf-row.active { display: grid; }
    .dtmf-btn {
      font-family: inherit;
      font-size: 0.92rem;
      font-weight: 700;
      min-height: 44px;
      border-radius: 12px;
      border: 1px solid #d4bfa4;
      background: #f6ede0;
      color: var(--ink);
      cursor: pointer;
    }
    .dtmf-btn:hover { background: #eedcc4; border-color: var(--accent); }
    .dtmf-btn:active { transform: scale(0.98); }
    .btn:disabled { opacity: 0.42; cursor: not-allowed; box-shadow: none; }
    #status {
      min-height: 1.45em;
      margin-top: 13px;
      padding: 9px 12px;
      border-radius: 11px;
      background: #f6ede0;
      text-align: center;
      font-size: 0.96rem;
      font-weight: 600;
      color: var(--ink);
    }
    #status:empty { display: none; }
    #status.is-live { background: #e3f2ea; color: #1d5139; }
    #status.is-error { background: #fbe7e2; color: #7d2814; }
    .prompts {
      margin-top: 16px;
      padding-top: 12px;
      border-top: 1px dashed #e3cfb4;
    }
    .prompts-title {
      font-size: 0.78rem;
      font-weight: 700;
      letter-spacing: 0.04em;
      color: var(--muted);
      margin-bottom: 8px;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .chip {
      font-size: 0.8rem;
      padding: 6px 10px;
      border-radius: 999px;
      background: #f5e8d6;
      border: 1px solid #e3cfb4;
      color: #543720;
    }
    .foot {
      margin-top: 14px;
      text-align: center;
      font-size: 0.74rem;
      color: var(--muted);
    }
    @media (max-width: 420px) {
      main { padding: 18px 16px 20px; border-radius: 22px; }
      .actions { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <main>
    <div class="topbar">
      <div class="bkk-badge"><span class="bkk-dot"></span><span id="bkk-time">Bangkok</span></div>
      <div class="lang-toggle" role="group" aria-label="Language">
        <button type="button" id="ui-th" aria-pressed="true">TH</button>
        <button type="button" id="ui-en" aria-pressed="false">EN</button>
      </div>
    </div>

    <section class="hero">
      <div class="avatar-ring" id="avatar-ring" aria-hidden="true">
        <svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="bgGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#fdecd2"/>
              <stop offset="100%" stop-color="#f2cda0"/>
            </linearGradient>
          </defs>
          <rect width="120" height="120" fill="url(#bgGrad)"/>
          <ellipse cx="60" cy="112" rx="40" ry="26" fill="#9a4414"/>
          <path d="M44 92 Q60 103 76 92 L72 86 Q60 94 48 86 Z" fill="#fff3e1"/>
          <rect x="52" y="76" width="16" height="16" rx="6" fill="#ecc098"/>
          <circle cx="60" cy="24" r="14" fill="#d9d5d0"/>
          <circle cx="60" cy="23" r="14" fill="#e8e5e1"/>
          <path d="M31 54 C30 33 44 26 60 26 C76 26 90 33 89 54 C85 41 72 37 60 39 C48 37 35 41 31 54 Z" fill="#e8e5e1"/>
          <ellipse cx="60" cy="56" rx="25" ry="26" fill="#f5cda8"/>
          <circle cx="35" cy="58" r="5" fill="#ecc098"/>
          <circle cx="85" cy="58" r="5" fill="#ecc098"/>
          <ellipse cx="44" cy="63" rx="6" ry="3.5" fill="#e89b87" opacity="0.45"/>
          <ellipse cx="76" cy="63" rx="6" ry="3.5" fill="#e89b87" opacity="0.45"/>
          <circle cx="49" cy="54" r="8.5" fill="none" stroke="#6c4526" stroke-width="2.4"/>
          <circle cx="71" cy="54" r="8.5" fill="none" stroke="#6c4526" stroke-width="2.4"/>
          <line x1="57.5" y1="54" x2="62.5" y2="54" stroke="#6c4526" stroke-width="2.2"/>
          <path d="M45 54 Q49 50 53 54" fill="none" stroke="#3c2413" stroke-width="2.3" stroke-linecap="round"/>
          <path d="M67 54 Q71 50 75 54" fill="none" stroke="#3c2413" stroke-width="2.3" stroke-linecap="round"/>
          <path d="M51 67 Q60 75 69 67" fill="none" stroke="#8a3e1f" stroke-width="2.5" stroke-linecap="round"/>
          <path d="M68 20 Q74 16 77 24" fill="none" stroke="#d99a38" stroke-width="3" stroke-linecap="round"/>
          <circle cx="76" cy="24" r="3" fill="#fff7e2"/>
        </svg>
      </div>
      <h1 id="title">โทรหายาย</h1>
      <p class="subtitle" id="subtitle">ยายเป็นตัวละคร AI คุยได้ทั้งไทยและอังกฤษ ระบบจะแปลงเสียงเป็นข้อความเพื่อตอบระหว่างสาย</p>
      <div class="wave-bar" id="wave-bar" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div>
      <div class="timer" id="timer">00:00</div>
    </section>

    <div class="card-body">
      <label for="language" id="lang-label">ภาษาที่คุยกับยาย</label>
      <select id="language">
        <option value="th" selected id="opt-th">ไทยตลอดสาย</option>
        <option value="en" lang="en" id="opt-en">English only</option>
        <option value="auto" id="opt-auto">อัตโนมัติ · สลับไทยและอังกฤษ</option>
      </select>
      <label for="passcode" id="pass-label">รหัสผ่าน</label>
      <input id="passcode" type="password" autocomplete="current-password" enterkeyhint="go" placeholder="••••••••">
      <div class="actions">
        <button id="call" class="btn" type="button">โทร</button>
        <button id="hangup" class="btn" type="button" disabled>วางสาย</button>
      </div>
      <div class="dtmf-row" id="dtmf-row" role="group" aria-label="Switch language during call">
        <button id="dtmf-th" class="dtmf-btn" type="button">1 · พูดไทย</button>
        <button id="dtmf-en" class="dtmf-btn" type="button">2 · English</button>
      </div>
      <div id="status" role="status"></div>
    </div>

    <div class="prompts">
      <div class="prompts-title" id="prompts-title">ลองคุยกับยายได้ เช่น</div>
      <div class="chips" id="chips">
        <span class="chip">“ยายกินข้าวหรือยัง”</span>
        <span class="chip">“วันนี้ได้งานใหม่แล้วนะ”</span>
        <span class="chip">“Can you speak English?”</span>
      </div>
    </div>

    <div class="foot" id="foot">Twilio Conversation Relay · ElevenLabs v4_turbo · Sub-1s Live Voice</div>
  </main>

  <script src="/call/voice.js"></script>
  <script>
    const I18N = {
      th: {
        title: "โทรหายาย",
        subtitle: "ยายเป็นตัวละคร AI คุยได้ทั้งไทยและอังกฤษ ระบบจะแปลงเสียงเป็นข้อความเพื่อตอบระหว่างสาย",
        langLabel: "ภาษาที่คุยกับยาย",
        optTh: "ไทยตลอดสาย",
        optEn: "English only",
        optAuto: "อัตโนมัติ · สลับไทยและอังกฤษ",
        passLabel: "รหัสผ่าน",
        call: "โทร",
        hangup: "วางสาย",
        promptsTitle: "ลองคุยกับยายได้ เช่น",
        chips: ["“ยายกินข้าวหรือยัง”", "“วันนี้ได้งานใหม่แล้วนะ”", "กด 1 ไทย · กด 2 อังกฤษ"],
        needPass: "ใส่รหัสก่อนนะ",
        micAsk: "กำลังขออนุญาตใช้ไมค์",
        micDeny: "อนุญาตใช้ไมค์ก่อนนะ",
        sdkFail: "โหลดตัวโทรไม่สำเร็จ ลองเปิดใหม่",
        calling: "กำลังโทรหายาย...",
        badPass: "รหัสไม่ถูก",
        rateLimit: "ลองใหม่ทีหลังนะ",
        failed: "โทรไม่สำเร็จ",
        lineErr: "สายมีปัญหา ลองโทรใหม่นะ",
        live: "กำลังคุยกับยาย",
        ended: "วางสายแล้ว",
        bkkPrefix: "กรุงเทพฯ"
      },
      en: {
        title: "Call Yai",
        subtitle: "A warm Thai grandmother voice NPC. She chats in Thai or English, remembers the call, and pivots cleanly if you interrupt.",
        langLabel: "Conversation language",
        optTh: "Thai only",
        optEn: "English only",
        optAuto: "Auto · Switch Thai & English",
        passLabel: "Passcode",
        call: "Call Yai",
        hangup: "Hang up",
        promptsTitle: "Try saying",
        chips: ["“Have you eaten yet?”", "“I got a new job today!”", "Press 1 Thai · 2 English"],
        needPass: "Please enter the passcode first.",
        micAsk: "Requesting microphone access…",
        micDeny: "Please allow microphone access.",
        sdkFail: "Could not load voice SDK. Refresh and try again.",
        calling: "Ringing Yai…",
        badPass: "Incorrect passcode.",
        rateLimit: "Too many attempts. Try again later.",
        failed: "Call could not connect.",
        lineErr: "Connection issue. Please try calling again.",
        live: "Connected with Yai",
        ended: "Call ended",
        bkkPrefix: "Bangkok"
      }
    };

    const $ = (id) => document.getElementById(id);
    const status = $("status");
    const callBtn = $("call");
    const hangBtn = $("hangup");
    const language = $("language");
    const passInput = $("passcode");
    const avatarRing = $("avatar-ring");
    const waveBar = $("wave-bar");
    const timerEl = $("timer");
    const dtmfRow = $("dtmf-row");
    let uiLang = new URLSearchParams(location.search).get("lang") === "en"
      ? "en"
      : (localStorage.getItem("yai-ui-lang") === "en" ? "en" : "th");
    let device = null;
    let active = null;
    let timerId = null;
    let startedAt = 0;

    function t(key) { return I18N[uiLang][key]; }

    function updateClock() {
      try {
        const now = new Date().toLocaleTimeString("en-GB", {
          timeZone: "Asia/Bangkok",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false
        });
        $("bkk-time").textContent = t("bkkPrefix") + " " + now;
      } catch {
        $("bkk-time").textContent = t("bkkPrefix");
      }
    }

    function applyUiLang(next) {
      uiLang = next;
      try { localStorage.setItem("yai-ui-lang", next); } catch {}
      document.documentElement.lang = next;
      $("ui-th").setAttribute("aria-pressed", String(next === "th"));
      $("ui-en").setAttribute("aria-pressed", String(next === "en"));
      $("title").textContent = t("title");
      $("subtitle").textContent = t("subtitle");
      $("lang-label").textContent = t("langLabel");
      $("opt-th").textContent = t("optTh");
      $("opt-en").textContent = t("optEn");
      $("opt-auto").textContent = t("optAuto");
      $("pass-label").textContent = t("passLabel");
      callBtn.textContent = t("call");
      hangBtn.textContent = t("hangup");
      $("prompts-title").textContent = t("promptsTitle");
      const chipsWrap = $("chips");
      chipsWrap.replaceChildren(...t("chips").map((text) => {
        const span = document.createElement("span");
        span.className = "chip";
        span.textContent = text;
        return span;
      }));
      updateClock();
    }

    $("ui-th").addEventListener("click", () => applyUiLang("th"));
    $("ui-en").addEventListener("click", () => applyUiLang("en"));
    applyUiLang(uiLang);
    setInterval(updateClock, 30000);

    function say(text, kind) {
      status.textContent = text;
      status.className = kind ? "is-" + kind : "";
    }

    function startTimer() {
      stopTimer();
      startedAt = Date.now();
      timerEl.textContent = "00:00";
      timerEl.classList.add("active");
      waveBar.classList.add("active");
      avatarRing.classList.add("live");
      dtmfRow.classList.add("active");
      timerId = setInterval(() => {
        const sec = Math.floor((Date.now() - startedAt) / 1000);
        const mm = String(Math.floor(sec / 60)).padStart(2, "0");
        const ss = String(sec % 60).padStart(2, "0");
        timerEl.textContent = mm + ":" + ss;
      }, 1000);
    }

    function stopTimer() {
      if (timerId) { clearInterval(timerId); timerId = null; }
      timerEl.classList.remove("active");
      waveBar.classList.remove("active");
      avatarRing.classList.remove("live");
      dtmfRow.classList.remove("active");
    }

    function sendDigit(digit) {
      if (active && typeof active.sendDigits === "function") {
        active.sendDigits(digit);
      }
    }
    $("dtmf-th").addEventListener("click", () => sendDigit("1"));
    $("dtmf-en").addEventListener("click", () => sendDigit("2"));
    window.addEventListener("keydown", (e) => {
      if (!active) return;
      if (e.key === "1" || e.key === "2") sendDigit(e.key);
    });

    function idle() {
      stopTimer();
      language.disabled = false;
      callBtn.disabled = false;
      hangBtn.disabled = true;
    }

    hangBtn.addEventListener("click", () => {
      if (active) active.disconnect();
      active = null;
      say(t("ended"));
      idle();
    });

    passInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !callBtn.disabled) callBtn.click();
    });

    callBtn.addEventListener("click", async () => {
      const passcode = passInput.value;
      if (!passcode) {
        say(t("needPass"), "error");
        return;
      }
      language.disabled = true;
      callBtn.disabled = true;
      say(t("micAsk"));
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
      } catch {
        say(t("micDeny"), "error");
        idle();
        return;
      }
      if (!window.Twilio || !Twilio.Device) {
        say(t("sdkFail"), "error");
        idle();
        return;
      }
      say(t("calling"));
      let token;
      try {
        const response = await fetch("/call/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ passcode })
        });
        if (response.status === 401) {
          say(t("badPass"), "error");
          idle();
          return;
        }
        if (response.status === 429) {
          say(t("rateLimit"), "error");
          idle();
          return;
        }
        if (!response.ok) {
          say(t("failed"), "error");
          idle();
          return;
        }
        token = (await response.json()).token;
      } catch {
        say(t("failed"), "error");
        idle();
        return;
      }
      try {
        if (device) device.destroy();
        device = new Twilio.Device(token, { edge: "singapore", logLevel: "error" });
        device.on("error", () => say(t("lineErr"), "error"));
        active = await device.connect({ params: { YaiLanguage: language.value } });
        active.on("accept", () => {
          say(t("live"), "live");
          startTimer();
          hangBtn.disabled = false;
        });
        active.on("disconnect", () => {
          active = null;
          say(t("ended"));
          idle();
        });
        hangBtn.disabled = false;
      } catch {
        say(t("failed"), "error");
        idle();
      }
    });
  </script>
</body>
</html>
`;
}
