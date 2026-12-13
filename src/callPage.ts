/** Owner-only page. No secrets. Thai UI, large controls, Android Chrome. */
export function callPageHtml(): string {
  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#3d2914">
  <title>โทรหายาย</title>
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100dvh;
      font-family: "Sarabun", "Noto Sans Thai", sans-serif;
      background: #f6efe4;
      color: #3d2914;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px 16px;
    }
    main {
      width: min(100%, 420px);
    }
    h1 { font-size: 2rem; margin: 0 0 8px; }
    p { margin: 0 0 20px; line-height: 1.45; }
    label { display: block; font-size: 1rem; margin-bottom: 8px; }
    select { margin-bottom: 16px; color: inherit; }
    input, select {
      width: 100%;
      font-size: 1.125rem;
      padding: 14px 16px;
      border-radius: 12px;
      border: 1px solid #c4b29a;
      background: #fff;
    }
    .actions { display: flex; flex-direction: column; gap: 12px; margin-top: 16px; }
    button {
      font-size: 1.25rem;
      min-height: 56px;
      border: 0;
      border-radius: 14px;
      padding: 12px 16px;
    }
    #call { background: #8b4513; color: #fff; }
    #hangup { background: #f0d8c4; color: #3d2914; }
    button:disabled { opacity: 0.45; }
    #status { min-height: 1.4em; margin-top: 16px; font-size: 1.05rem; }
  </style>
</head>
<body>
  <main>
    <h1>โทรหายาย</h1>
    <p>ยายเป็นตัวละคร AI คุยได้ทั้งไทยและอังกฤษ ระบบจะแปลงเสียงเป็นข้อความเพื่อตอบระหว่างสาย</p>
    <label for="language">ภาษาที่คุยกับยาย</label>
    <select id="language">
      <option value="th" selected>ไทยตลอดสาย</option>
      <option value="en" lang="en">English only</option>
      <option value="auto">อัตโนมัติ · สลับไทยและอังกฤษ</option>
    </select>
    <label for="passcode">รหัสผ่าน</label>
    <input id="passcode" type="password" autocomplete="current-password" enterkeyhint="go">
    <div class="actions">
      <button id="call" type="button">โทร</button>
      <button id="hangup" type="button" disabled>วางสาย</button>
    </div>
    <div id="status" role="status"></div>
  </main>
  <script src="/call/voice.js"></script>
  <script>
    const status = document.getElementById("status");
    const callBtn = document.getElementById("call");
    const hangBtn = document.getElementById("hangup");
    const language = document.getElementById("language");
    const passInput = document.getElementById("passcode");
    let device = null;
    let active = null;

    function say(text) { status.textContent = text; }

    function idle() {
      language.disabled = false;
      callBtn.disabled = false;
      hangBtn.disabled = true;
    }

    hangBtn.addEventListener("click", () => {
      if (active) active.disconnect();
      active = null;
      say("วางสายแล้ว");
      idle();
    });

    callBtn.addEventListener("click", async () => {
      const passcode = passInput.value;
      if (!passcode) {
        say("ใส่รหัสก่อนนะ");
        return;
      }
      language.disabled = true;
      callBtn.disabled = true;
      say("กำลังขออนุญาตใช้ไมค์");
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
      } catch {
        say("อนุญาตใช้ไมค์ก่อนนะ");
        idle();
        return;
      }
      if (!window.Twilio || !Twilio.Device) {
        say("โหลดตัวโทรไม่สำเร็จ ลองเปิดใหม่");
        idle();
        return;
      }
      say("กำลังโทรหายาย");
      let token;
      try {
        const response = await fetch("/call/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ passcode })
        });
        if (response.status === 401) {
          say("รหัสไม่ถูก");
          idle();
          return;
        }
        if (response.status === 429) {
          say("ลองใหม่ทีหลังนะ");
          idle();
          return;
        }
        if (!response.ok) {
          say("โทรไม่สำเร็จ");
          idle();
          return;
        }
        token = (await response.json()).token;
      } catch {
        say("โทรไม่สำเร็จ");
        idle();
        return;
      }
      try {
        if (device) device.destroy();
        device = new Twilio.Device(token, { edge: "singapore", logLevel: "error" });
        device.on("error", () => say("สายมีปัญหา ลองโทรใหม่นะ"));
        active = await device.connect({ params: { YaiLanguage: language.value } });
        active.on("accept", () => {
          say("กำลังคุยกับยาย");
          hangBtn.disabled = false;
        });
        active.on("disconnect", () => {
          active = null;
          say("วางสายแล้ว");
          idle();
        });
        hangBtn.disabled = false;
      } catch {
        say("โทรไม่สำเร็จ");
        idle();
      }
    });
  </script>
</body>
</html>
`;
}
