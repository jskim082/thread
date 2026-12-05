// geminiregen.js — 제미나이 탭에서 **실제로 일하는 쪽** (v0.2.23).
//
// 🔧 이번에 바꾼 것 — «창만 열리고 사진첨부·프롬프트 입력을 안 하던» 문제 (사장님 지적 2026-11-26)
//   기법을 `네이버_애드포스트발행/src/lib/geminiWeb.js`(제미나이 웹 자동화) 에서 그대로 가져왔다:
//     ① **«이미지 만들기» 모드를 먼저 켠다** — 안 켜면 제미나이는 그림을 아예 안 만든다
//        (업로드 및 도구 → 오버레이 안의 «이미지 만들기»).  ← 전에는 이 단계가 아예 없었다
//     ② 입력칸을 rich-textarea / ql-editor 목록으로 찾는다 (화면이 조금 바뀌어도 하나는 걸린다)
//     ③ 사진은 ①파일칸 ②도구서랍→«파일 업로드» ③붙여넣기 순서로 넣고,
//        **정말 들어갔는지 화면을 보고 확인**한다 (전에는 «넣었다» 고 혼자 믿었다)
//     ④ 프롬프트는 execCommand 로 넣고 **글자수를 세어** 확인한다 (Quill 이 긴 글을 흘리면 다시 넣는다)
//     ⑤ 응답은 «시그니처가 2회 연속 그대로» 일 때 완성으로 본다 (중지 버튼이 떠 있으면 아직 생성 중)
//     ⑥ blob: 그림은 캔버스로 굽는다 (제미나이가 objectURL 을 곧 회수해 fetch 로는 못 받는다)
//
// ⚠️ 진행 상황을 **제미나이 화면 오른쪽 아래 배지**로 보여 준다.
//   전에는 실패해도 «뒤에 있는 스레드 탭» 에만 말해서, 보고 있는 제미나이 창에서는
//   아무 일도 안 일어난 것처럼 보였다 — 실패한 이유를 그 자리에서 볼 수 있어야 한다.
//
// 🔧 v0.2.21 — «사진은 안 붙고 글만 나가서 **원본 그대로** 돌아오던» 문제 (사장님 지적 2026-11-26)
//   ① 첨부 확인을 **그림 주소 집합의 변화**로 바꿨다 (전에는 개수만 세서 다른 이유로도 «붙었다» 가 됐다)
//   ② 첨부 길을 하나 늘렸다 — **입력칸에 끌어다 놓기(drop)**. 그래도 안 되면 화면에 «직접 붙여 달라» 고
//      띄우고 90초 기다린다 (그 사이 붙이면 알아서 이어서 프롬프트를 넣고 보낸다)
//   ③ **사진이 안 붙었으면 보내지 않는다** — 보내기 직전에 한 번 더 확인한다
//   ④ 결과로 **내가 올린 사진·내 메시지 속 그림은 받지 않는다** (원본이 결과로 되돌아오던 원인)
//   ⑤ 그래도 원본과 똑같은 그림이 오면 «실패» 로 끝낸다 (같은 사진으로 조용히 바꾸지 않는다)
//
// 🔧 v0.2.23 — «창만 열고 아무것도 안 하는» 문제 (사장님 지적 2026-11-26)
//   ① 일감을 **저장소에서도 직접** 읽는다 (워커가 잠들어 메시지가 끊겨도 잃지 않는다)
//   ② 자동 첨부 시도를 15초로 줄였다 — 전에는 50초를 쳐다보느라 «멈춘 것» 처럼 보였다
//   ③ 배지에 **단계 체크리스트**를 붙였다 (어디서 멈췄는지 화면에서 바로 보인다)
//   참고: 네이버_애드포스트발행/src/lib/geminiWeb.js 는 **사진을 안 붙이고 글만** 보내는 방식이라
//         «프롬프트는 잘 들어간다». 사진이 필요한 우리 쪽은 첨부가 따로 풀어야 할 문제다.

(function () {
  const HDK = (window.HDK = window.HDK || {});
  if (!HDK.regen) return;                 // regen.js 가 먼저 안 실렸으면 아무것도 안 한다
  if (!/^https:\/\/gemini\.google\.com\//.test(location.href)) return;

  const LOG = (...a) => { try { console.log("[바이럴훅/제미나이]", ...a); } catch {} };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ───────────────────── 화면에 보이는 진행 배지 ───────────────────── */

  let badge = null;
  /* 어디까지 됐는지 — 사장님이 «어디서 멈췄는지» 한눈에 볼 수 있게 배지에 같이 보여 준다. */
  const steps = [];
  function mark(label, ok) {
    steps.push((ok === false ? "⚠️ " : "✅ ") + label);
  }
  function show(text, tone) {
    try {
      if (!badge || !badge.isConnected) {
        badge = document.createElement("div");
        badge.id = "vhl-gemini-badge";
        badge.style.cssText = [
          "position:fixed", "z-index:2147483647", "right:16px", "bottom:16px",
          'font:13px/1.55 "Malgun Gothic","Apple SD Gothic Neo",system-ui,sans-serif',
          "max-width:340px", "padding:10px 14px", "border-radius:12px",
          "color:#fff", "background:#111827",
          "box-shadow:0 8px 28px rgba(0,0,0,.38)",
          "white-space:pre-wrap", "word-break:break-word", "pointer-events:none",
        ].join(";");
        (document.body || document.documentElement).appendChild(badge);
      }
      badge.textContent = "바이럴훅 · " + (steps.length ? steps.join("\n") + "\n\n" : "") + text;
      badge.style.background =
        tone === "bad" ? "#b91c1c" : tone === "ok" ? "#065f46" : tone === "warn" ? "#b45309" : "#111827";
    } catch { /* 배지를 못 그려도 일은 계속한다 */ }
  }
  function hideBadge(ms) {
    setTimeout(() => { try { badge && badge.remove(); } catch {} badge = null; }, ms || 0);
  }

  /* ───────────────────── 화면 도우미 ───────────────────── */

  /** 화면에 실제로 보이는가 — 숨은 복제본을 눌러 버리는 사고를 막는다. */
  const vis = (e) => {
    if (!e || !e.isConnected) return false;
    try {
      const r = e.getBoundingClientRect();
      return r.width > 2 && r.height > 2;
    } catch { return false; }
  };
  const all = (sel, root) => { try { return [...(root || document).querySelectorAll(sel)]; } catch { return []; } };
  const shown = (sel, root) => all(sel, root).filter(vis);

  const txt = (e) => String((e && (e.innerText || e.textContent)) || "").replace(/\s+/g, " ").trim();
  const chars = (s) => String(s || "").replace(/\s+/g, "").length;

  /* ───────────────────── 일감 받기 ───────────────────── */

  const JOB_KEY = "vhRegenJob";

  /** 패널이 «이번에 연 탭» 에만 붙여 주는 표식 (#vhl=...).
   *  ⚠️ 전에 시도려고 열어 둔 제미나이 탭들이 남아 있으면, 그 탭이 일감을 먼저 채가서
   *     엉뚱한 탭에서 돌다 실패하고 일감은 지워진다 — 새 탭은 «할 일 없음» 으로 끝난다.
   *     그게 화면에 «창만 열린다» 로 보인다. */
  const MY_NONCE = (/#vhl=([a-z0-9]+)/i.exec(location.hash || "") || [])[1] || "";

  /** 내 탭 앞으로 온 일감인가 — 패널이 표식을 붙였으면 그것과 맞아야 한다. */
  const mine = (j) => {
    if (!j || !j.dataUrl) return null;
    if (!j.nonce) return j;                        // 표식 없는 일감(옛 패널)은 그대로 받는다
    if (j.nonce === MY_NONCE) return j;            // 우리가 연 탭
    /* 제미나이가 주소를 바꾸며 #vhl 을 떨어뜨리는 경우가 있다 → 그때는 **방금 열린 탭** 이면 받는다.
       (예전에 열어 둔 탭이 일감을 채가는 것은 이 «나이» 로 막힌다) */
    try {
      if (Date.now() - (performance.timeOrigin || 0) < 90000) return j;
    } catch { /* timeOrigin 이 없으면 받지 않는다 */ }
    return null;
  };

  /** 일감을 **두 길로** 받는다 — ① 워커에 물어보기 ② 저장소에서 직접 읽기.
   *  ⚠️ MV3 워커는 30초쯤 슬면 잠든다. 그때 메시지로는 «없다» 는 답만 오고
   *     탭은 아무것도 못 한 채 끝난다 («창만 열린다» 의 주원인). */
  const askJob = async () => {
    const viaMsg = await new Promise((res) => {
      try { chrome.runtime.sendMessage({ type: "vh-regen-fetch" }, (x) => res(x || null)); }
      catch { res(null); }
    });
    const a = mine(viaMsg && viaMsg.ok ? viaMsg : null);
    if (a) return a;
    try {
      const o = await chrome.storage.session.get(JOB_KEY);
      const j = o && o[JOB_KEY];
      if (j && Date.now() - j.at < 10 * 60 * 1000) return mine(j);
    } catch { /* 저장소를 못 읽으면 메시지 결과만 쓴다 */ }
    return null;
  };

  /** 탭이 먼저 열리고 일감은 조금 뒤에 도착한다 — 한 번 묻고 포기하지 않는다.
   *  ⚠️ 워커가 잠들면 메모리의 일감이 사라진다(그래서 background 가 storage.session 에도 남긴다).
   *     여기서는 **3분**을 기다린다 — 그 사이 사장님이 🔄 를 다시 누르면 그 일감이 바로 걸린다.
   *     전에는 30초 만에 조용히 끝나서 «창만 열리고 아무 일도 안 하는» 것처럼 보였다. */
  async function waitJob(ms) {
    const total = Math.round((ms || 180000) / 1000);
    const t0 = Date.now();
    while (true) {
      const j = await askJob();
      if (j && j.ok && j.dataUrl) return j;
      const spent = Math.round((Date.now() - t0) / 1000);
      if (spent > total) return null;
      /* 8초까지만 «연결 확인 중» 을 보여 주고 치운다 — 그냥 제미나이를 쓰는 사람에게
         배지가 몇 분씩 붙어 있으면 성가시다. 일감이 오면 그때 다시 띄운다. */
      if (spent === 8) { hideBadge(0); LOG("일감 대기 중 — 배지는 치우고 조용히 기다린다"); }
      await sleep(700);
    }
  }

  function toFile(dataUrl, name, mime) {
    const m = /^data:([^;]+);base64,([\s\S]*)$/.exec(String(dataUrl || ""));
    if (!m) return null;
    try {
      const type = mime || m[1] || "image/jpeg";
      const bin = atob(m[2]);
      const buf = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      const ext = (type.split("/")[1] || "jpg").replace("jpeg", "jpg");
      const base = String(name || "사진").replace(/\.[^.]+$/, "") || "사진";
      return new File([buf], `${base}.${ext}`, { type });
    } catch (e) { LOG("사진 되살리기 실패", e && e.message); return null; }
  }

  function blobToData(b) {
    return new Promise((res) => {
      try {
        const fr = new FileReader();
        fr.onload = () => res(String(fr.result || ""));
        fr.onerror = () => res("");
        fr.readAsDataURL(b);
      } catch { res(""); }
    });
  }

  /* ───────────────────── 입력칸 (기법②) ───────────────────── */

  const PROMPT_SELECTORS = [
    'rich-textarea div[contenteditable="true"]',
    'div[contenteditable="true"][role="textbox"]',
    'div.ql-editor[contenteditable="true"]',
    'div[aria-label*="프롬프트 입력"]',
    'div[aria-label*="Prompt"]',
    'div.ql-editor',
    'div[contenteditable="true"]',
    "textarea",
  ];

  function findEditorNow() {
    for (const s of PROMPT_SELECTORS) {
      const e = all(s).find(vis);
      if (e) return e;
    }
    return null;
  }

  async function waitEditor(ms) {
    const t0 = Date.now();
    while (Date.now() - t0 < (ms || 30000)) {
      const e = findEditorNow();
      if (e) return e;
      await sleep(400);
    }
    return null;
  }

  /* ───────────────────── 오버레이 닫기 ───────────────────── */

  const OVERLAY_SEL = '.cdk-overlay-backdrop, .cdk-overlay-container .mat-mdc-menu-panel, .cdk-overlay-container [role="menu"]';
  const overlayOpen = () => shown(OVERLAY_SEL).length > 0;

  /** Angular 오버레이(서랍·메뉴·백드롭)를 닫는다 — 남아 있으면 입력칸 클릭이 막힌다. */
  async function closeOverlays() {
    try {
      if (!overlayOpen()) return;
      /* ① 백드롭을 직접 누른다 (합성 클릭도 각도기 메뉴는 닫는다) */
      const bd = shown(".cdk-overlay-backdrop")[0];
      if (bd) { try { bd.click(); } catch {} }
      await sleep(250);
      /* ② 그래도 남아 있으면 ESC — 문서와 포커스된 요소 양쪽에 보낸다 */
      if (overlayOpen()) {
        const targets = [document, document.activeElement || document.body];
        for (const t of targets) {
          try {
            t.dispatchEvent(new KeyboardEvent("keydown", {
              key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true, cancelable: true,
            }));
          } catch { /* 무시 */ }
        }
      }
      await sleep(300);
    } catch { /* 오버레이가 없으면 그만 */ }
  }

  /* ───────────────────── «이미지 만들기» 모드 (기법①) ───────────────────── */

  const DRAWER_SELECTORS = [
    'button[aria-label*="업로드 및 도구"]',
    'button[aria-label*="업로드"]',
    'button[aria-label*="Upload and tools"]',
    'button[aria-label*="Upload"]',
    'button[aria-label*="도구"]',
  ];

  const IMAGE_MODE_TEXTS = ["이미지 만들기", "이미지 생성", "create an image", "create image"];

  /** 오버레이 **안에서만** 글자로 항목을 찾는다.
   *  전체 문서를 훑으면 사이드바 대화 기록(«…이미지 생성 옵션 더보기»)을 먼저 잡아 오탐한다. */
  async function overlayItem(texts, ms) {
    const t0 = Date.now();
    do {
      /* ⚠️ 컨테이너 자체는 **높이가 0** 인 일이 많다(자식이 전부 absolute).
           그래서 컨테이너는 «보이는가» 로 거르지 않고, 그 **안의 항목**만 거른다.
           컨테이너까지 vis() 로 걸렀다면 메뉴를 통째로 못 보고 «못 찾음» 이 됐을 것이다. */
      const zones = all('.cdk-overlay-container, [role="menu"], [role="dialog"], mat-menu, .mat-mdc-menu-panel');
      for (const z of zones) {
        /* 실제로 눌리는 것부터, 래퍼(li·div)는 그다음 — 래퍼를 누르면 안쪽 버튼이 안 눌린다. */
        for (const sel of ['button, [role="menuitem"], [role="option"]', 'li, a, [role="button"], div[tabindex]']) {
          const nodes = shown(sel, z);
          for (const want of texts) {
            const w = want.toLowerCase();
            const hits = nodes.filter((n) => txt(n).toLowerCase().includes(w));
            if (hits.length) {
              hits.sort((a, b) => txt(a).length - txt(b).length);   // 가장 짧은 것 = 항목 자체
              return hits[0];
            }
          }
        }
      }
      await sleep(250);
    } while (Date.now() - t0 < (ms || 6000));
    return null;
  }

  /** «업로드 및 도구» 서랍을 열고 그 안의 «이미지 만들기» 를 켠다.
   *  @returns {"already"|"on"|"not-found"} */
  async function ensureImageMode() {
    try {
      const drawer = DRAWER_SELECTORS.map((s) => shown(s)[0]).find(Boolean);
      if (drawer) {
        const expanded = drawer.getAttribute("aria-expanded") === "true";
        if (!expanded) {
          try { drawer.click(); } catch {}
          await sleep(700);                    // 서랍 애니메이션
        }
      }

      const item = await overlayItem(IMAGE_MODE_TEXTS, 6000);
      if (!item) {
        await closeOverlays();
        return "not-found";
      }

      const on =
        item.getAttribute("aria-checked") === "true" ||
        item.getAttribute("aria-selected") === "true" ||
        item.getAttribute("aria-pressed") === "true" ||
        /selected|checked/i.test(String(item.className));
      if (on) {
        await closeOverlays();
        return "already";
      }

      try { item.click(); } catch {}
      await sleep(600);
      await closeOverlays();                   // 백드롭이 입력칸을 덮지 않게
      return "on";
    } catch (e) {
      LOG("이미지 모드 실패", e && e.message);
      await closeOverlays();
      return "not-found";
    }
  }

  /* ───────────────────── 사진 첨부 (기법③) ───────────────────── */

  /** 파일 칸이 «진짜 파일 선택창» 을 띄우지 못하게 막는다 — 우리가 files 를 직접 넣는다.
   *  ⚠️ «파일 업로드» 메뉴는 JS 로 input.click() 을 부른다 → 여기서 막지 않으면
   *     윈도우 파일 선택창이 떠서 자동화가 그대로 멈춘다.
   *  ⚠️⚠️ 그렇다고 **계속** 켜 두면 안 된다 — 그러면 사장님이 직접 «파일 업로드» 를 눌러도
   *      선택창이 안 떠서 **손으로 붙이는 것까지 막힌다**. 자동 시도가 끝나면 반드시 풀어 준다. */
  let pickerGuard = null;
  function guardFilePicker() {
    if (pickerGuard) return;
    pickerGuard = (e) => {
      const t = e.target;
      if (t && t.tagName === "INPUT" && String(t.type).toLowerCase() === "file") e.preventDefault();
    };
    document.addEventListener("click", pickerGuard, true);
  }
  function unguardFilePicker() {
    if (!pickerGuard) return;
    try { document.removeEventListener("click", pickerGuard, true); } catch {}
    pickerGuard = null;
  }

  function putIntoInput(inp, file) {
    try {
      const dt = new DataTransfer();
      dt.items.add(file);
      inp.files = dt.files;
      inp.dispatchEvent(new Event("input", { bubbles: true }));
      inp.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    } catch (e) {
      LOG("파일 칸에 넣기 실패", e && e.message);
      return false;
    }
  }

  /** 화면에 **보이는 그림**의 주소를 모은다 — 첨부 확인과 «결과에서 내 사진 빼기» 에 같이 쓴다.
   *  ⚠️ 개수만 세면 안 된다. 광고·아바타·이전 대화 그림이 늦게 뜨기만 해도 «첨부됐다» 가 된다. */
  function picSrcs(min) {
    const out = new Set();
    const m = Number(min) || 20;
    for (const i of all("img")) {
      if (!vis(i)) continue;
      try {
        const r = i.getBoundingClientRect();
        if (r.width < m || r.height < m) continue;
      } catch { continue; }
      const s = i.currentSrc || i.src || "";
      if (/^(blob:|data:image\/)/i.test(s)) out.add(s);
    }
    return out;
  }

  /** «첨부가 먹혔나» 판 — 그림 주소 집합 + 첨부 카드 수. */
  function attachState() {
    const srcs = picSrcs(20);
    const chips = shown('[class*="attachment"], [class*="upload-card"], [class*="file-chip"], [class*="uploaded"]').length;
    return { srcs, chips, sig: srcs.size + "|" + chips };
  }

  /** 첨부 전에 없던 그림 주소들 = «이번에 새로 들어온 것» */
  const newPics = (before) => [...picSrcs(20)].filter((s) => !before.srcs.has(s));

  async function attachSettled(before, ms) {
    const t0 = Date.now();
    while (Date.now() - t0 < (ms || 12000)) {
      await sleep(500);
      if (attachState().sig !== before.sig) return true;
    }
    return false;
  }

  /** 끌어다 놓을 자리 — 입력칸을 감싸는 블록. */
  function dropZone() {
    try {
      const ed = findEditorNow();
      return (
        (ed && ed.closest('form, .input-area, input-area-v2, [class*="input-container"], [class*="composer"], [class*="text-input"]')) ||
        document.querySelector("main") ||
        document.body
      );
    } catch { return document.body; }
  }

  /** 네 가지 길로 넣어 본다 — ①② 파일 칸, ③ 끌어다 놓기, ④ 붙여넣기.
   *  @returns {{how: string, srcs: string[]}}  how 가 "" 면 하나도 안 먹혔다 */
  async function attachImage(file, before) {
    guardFilePicker();
    const snap = before || attachState();
    const inputs = () => {
      const out = [...all('input[type="file"]')];
      /* 화면에 없으면 shadow DOM 안쪽까지 — 컴포넌트가 감싸 두는 경우가 있다 */
      if (!out.length) {
        for (const host of all("*")) {
          const sr = host.shadowRoot;
          if (!sr) continue;
          try { out.push(...sr.querySelectorAll('input[type="file"]')); } catch {}
        }
      }
      return out;
    };
    const hit = (how) => { unguardFilePicker(); return { how, srcs: newPics(snap) }; };
    LOG("파일 칸", inputs().length, "개 ·", inputs().map((i) => i.accept || "제한없음").join(" / ") || "없음");

    /* ① 이미 화면에 있는 파일 칸에 바로 넣는다 (가장 흔한 길) */
    for (const inp of inputs()) {
      if (!putIntoInput(inp, file)) continue;
      LOG("파일 칸에 넣음", inp.accept || "");
      if (await attachSettled(snap, 4000)) return hit("input");
    }

    /* ② 도구서랍 → «파일 업로드» 로 파일 칸을 만들어 낸다 (제미나이는 이때 칸을 만든다) */
    const drawer = DRAWER_SELECTORS.map((s) => shown(s)[0]).find(Boolean);
    if (drawer) {
      try { drawer.click(); } catch {}
      await sleep(800);
      const item = await overlayItem(
        ["파일 업로드", "사진 업로드", "이미지 업로드", "컴퓨터에서 업로드", "파일 선택", "사진 선택",
         "Upload files", "Upload file", "Upload image", "Add files"],
        5000
      );
      if (item) {
        try { item.click(); } catch {}
        await sleep(800);
      }
      /* 파일 칸은 «조금 뒤에» 생긴다 — 바로 포기하지 않고 3초 본다 */
      let late = inputs();
      for (let i = 0; i < 15 && !late.length; i++) { await sleep(200); late = inputs(); }
      for (const inp of late) {
        if (!putIntoInput(inp, file)) continue;
        LOG("서랍을 거쳐 파일 칸에 넣음");
        if (await attachSettled(snap, 4000)) { await closeOverlays(); return hit("input-menu"); }
      }
      await closeOverlays();
    }

    /* ③ 입력칸에 **끌어다 놓기** — 제미나이는 drop 업로드를 받는다 */
    const zone = dropZone();
    if (zone) {
      try {
        const dt = new DataTransfer();
        dt.items.add(file);
        for (const t of ["dragenter", "dragover", "drop"]) {
          zone.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt }));
          await sleep(180);
        }
        LOG("끌어다 놓기로 시도", zone.tagName);
        if (await attachSettled(snap, 3500)) return hit("drop");
      } catch (e) { LOG("끌어다 놓기 실패", e && e.message); }
    }

    /* ④ 붙여넣기 (제미나이는 붙여넣은 그림을 받는다) */
    const ed = findEditorNow();
    if (ed) {
      try {
        ed.focus();
        const mk = () => {
          const dt = new DataTransfer();
          dt.items.add(file);
          return new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
        };
        ed.dispatchEvent(mk());
        document.dispatchEvent(mk());
        LOG("붙여넣기로 시도");
        if (await attachSettled(snap, 2500)) return hit("paste");
      } catch (e) { LOG("붙여넣기 실패", e && e.message); }
    }

    unguardFilePicker();       // 손으로 붙이는 길을 막지 않는다
    return { how: "", srcs: [] };
  }

  /** 자동 첨부가 전부 실패했을 때 — «사진만 직접 붙여 달라» 고 띄우고 기다린다.
   *  프롬프트는 이미 들어가 있으므로, 사진만 붙이면 그대로 이어서 보낸다. */
  async function waitManualAttach(before, ms) {
    const total = Math.round((ms || 120000) / 1000);
    const t0 = Date.now();
    let last = -1;
    while (true) {
      const left = total - Math.round((Date.now() - t0) / 1000);
      if (left <= 0) return false;
      if (left !== last && left % 5 === 0) {
        last = left;
        show(`사진만 직접 붙여 주세요 — 자동으로는 못 붙였습니다.\n제미나이 입력칸에 사진을 붙여넣기(Ctrl+V)·끌어다 놓기 하면\n알아서 보냅니다 · ${left}초 남음`, "warn");
      }
      await sleep(1000);
      if (attachState().sig !== before.sig) return true;
    }
  }

  /* ───────────────────── 프롬프트 입력 (기법④) ───────────────────── */

  const chunked = (s, n) => {
    const out = [];
    for (let i = 0; i < s.length; i += n) out.push(s.slice(i, i + n));
    return out;
  };

  async function fillPrompt(text, attempt) {
    const tries = Number(attempt) || 0;
    const ed = await waitEditor(15000);
    if (!ed) return false;

    try { ed.focus(); } catch {}
    try { ed.click(); } catch {}

    const expected = chars(text);
    const got = () => chars(ed.innerText || ed.value || "");

    /* textarea 인 경우(드물다)는 값 직접 넣기 */
    if ("value" in ed && typeof ed.value === "string") {
      ed.value = text;
      ed.dispatchEvent(new Event("input", { bubbles: true }));
      ed.dispatchEvent(new Event("change", { bubbles: true }));
      await sleep(200);
      LOG("프롬프트 입력(값)", chars(ed.value), "/", expected);
      return chars(ed.value) >= expected * 0.8;
    }

    /* 남은 글 지우기 */
    if (String(ed.innerText || "").trim()) {
      try { document.execCommand("selectAll", false); } catch {}
      try { document.execCommand("delete", false); } catch {}
      await sleep(150);
    }

    /* ① execCommand — contenteditable 에 가장 안전하게 들어간다 */
    let ok = false;
    try { ok = document.execCommand("insertText", false, text); } catch {}
    await sleep(250);

    /* ② 붙여넣기 폴백 */
    if (!ok || got() < expected * 0.8) {
      try {
        const dt = new DataTransfer();
        dt.setData("text/plain", text);
        ed.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
      } catch (e) { LOG("프롬프트 붙여넣기 실패", e && e.message); }
      await sleep(300);
    }

    /* ③ 그래도 모자라면 잘게 나눠 넣는다 (Quill 이 아주 긴 입력을 흘릴 때) */
    if (got() < expected * 0.8) {
      for (const part of chunked(text, 800)) {
        try { document.execCommand("insertText", false, part); } catch {}
        await sleep(60);
      }
      await sleep(200);
    }

    const have = got();
    LOG("프롬프트 입력", have, "/", expected);
    if (have >= expected * 0.8) return true;

    /* 한 번만 다시 (입력칸이 다시 그려진 경우) */
    if (tries < 1) { await sleep(800); return fillPrompt(text, tries + 1); }
    return false;
  }

  /* ───────────────────── 보내기 ───────────────────── */

  function findSendButton() {
    const label = (b) => `${b.getAttribute("aria-label") || ""} ${b.title || ""}`;
    const usable = (b) => !b.disabled && b.getAttribute("aria-disabled") !== "true";
    const btns = shown("button");
    const byLabel = btns.find((b) => /보내기|메시지 보내기|send|submit/i.test(label(b)) && usable(b));
    if (byLabel) return byLabel;
    /* 아이콘만 있는 경우 — send 아이콘을 품은 버튼 */
    const icon = shown('mat-icon, .material-symbols-outlined, [fonticon]')
      .find((i) => /send/i.test(`${i.getAttribute("fonticon") || ""} ${i.textContent || ""}`));
    if (icon) {
      const b = icon.closest("button");
      if (b && usable(b)) return b;
    }
    return null;
  }

  async function pressSend(ed) {
    const b = findSendButton();
    if (b) {
      try { b.click(); LOG("보내기 버튼 누름"); return true; } catch (e) { LOG("버튼 클릭 실패", e && e.message); }
    }
    /* 버튼을 못 찾으면 엔터 — 각도기는 (keydown.enter) 를 DOM 이벤트로도 받는다 */
    try {
      ed = ed || findEditorNow();
      if (!ed) return false;
      ed.focus();
      for (const type of ["keydown", "keypress", "keyup"]) {
        ed.dispatchEvent(new KeyboardEvent(type, {
          key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true,
        }));
      }
      LOG("엔터로 보냄");
      return true;
    } catch { return false; }
  }

  /* ───────────────────── 응답 감지 (기법⑤) ───────────────────── */

  const RESPONSE_SELECTORS = [
    "model-response",
    "response-container",
    ".response-container",
    '[data-message-author-role="model"]',
    "message-content[model-response]",
    "message-content",
  ];

  const RESPONSE_IMAGE_SELECTORS = [
    ".attachment-container.generated-images img",
    "generated-image img",
    "single-image.generated-image img",
    ".inline-image-container img",
    "img",
  ];

  const REFUSAL_PATTERN = /이미지를 생성해 드릴 수 없습니다|이미지 생성 기능이 제공되지|create images right now|Sign in to create/i;

  /** ⚠️ `exclude` = 내가 올린 사진 주소들. 이걸 빼지 않으면 «내 사진» 이 결과로 되돌아온다. */
  function latestResponse(exclude) {
    const ex = new Set(Array.isArray(exclude) ? exclude : []);
    const list = [];
    const seenNode = new Set();
    for (const n of all(RESPONSE_SELECTORS.join(","))) {
      if (seenNode.has(n) || !vis(n)) continue;
      /* 내가 쓴 메시지 속 그림은 «결과» 가 아니다 */
      try {
        if (n.closest('user-query, .user-query-container, [class*="user-query"], [data-message-author-role="user"]')) continue;
      } catch { /* closest 가 없으면 그대로 간다 */ }
      seenNode.add(n);
      const text = txt(n);
      const images = [];
      const seenImg = new Set();
      for (const s of RESPONSE_IMAGE_SELECTORS) {
        for (const im of all(s, n)) {
          if (seenImg.has(im)) continue;
          seenImg.add(im);
          if (!vis(im)) continue;
          if (ex.has(im.currentSrc || im.src || "")) continue;   // 내가 올린 사진
          const r = im.getBoundingClientRect();
          if (r.width < 96 || r.height < 96) continue;
          images.push(im);
        }
      }
      if (text || images.length) list.push({ node: n, text, images });
    }
    /* ⚠️ 응답은 «model-response > message-content» 처럼 **겹쳐서** 잡힌다.
       목록의 마지막을 그냥 쓰면 안쪽 message-content 가 뽑혀, 그 옆에 붙은
       generated-image 를 놓친다 → «그림이 없습니다» 로 잘못 끝난다 (하네스에서 실제로 났다).
       그래서 다른 후보에 «포함된» 후보는 버리고 바깥 응답 하나만 남긴다. */
    const top = list.filter((a, i) => !list.some((b, j) => j !== i && b.node.contains(a.node)));
    const last = top[top.length - 1];
    if (!last) return { signature: "", text: "", images: [], imageSrcs: [] };
    const imageSrcs = last.images.map((i) => i.currentSrc || i.src || "").filter(Boolean);
    return {
      signature: `${top.length}:${last.text.slice(0, 160)}:${last.images.length}`,
      text: last.text,
      images: last.images,
      imageSrcs,
    };
  }

  /** «아직 그리고 있는 중» 인가 — 중지 버튼이 떠 있으면 완성이 아니다. */
  function isGenerating() {
    return shown("button").some((b) => /stop|중지|정지/i.test(`${b.getAttribute("aria-label") || ""} ${b.getAttribute("mattooltip") || ""}`));
  }

  /** 새 시그니처 + 생성 중 아님 + 내용이 2회 연속(1.2초 간격) 그대로 → 완성.
   *  ⚠️ `promptHead` 는 «내가 방금 보낸 글» 의 앞부분이다. 제미나이 화면에는 내 글이
   *     먼저 그려지므로, 그걸 응답으로 착각하면 «그림이 없습니다» 로 너무 일찍 끝난다 → 걸러낸다. */
  async function waitCompleted(previous, timeoutMs, promptHead, exclude) {
    const t0 = Date.now();
    const head = String(promptHead || "");
    let lastText = "";
    let lastCount = -1;
    let stable = 0;
    while (Date.now() - t0 < timeoutMs) {
      const cur = latestResponse(exclude);
      const generating = isGenerating();
      const echo = !!head && chars(cur.text) >= 40 && cur.text.replace(/\s+/g, "").includes(head);
      const fresh = cur.signature && cur.signature !== previous && !echo;
      if (!fresh || generating) {
        stable = 0; lastText = ""; lastCount = -1;
        /* 새 응답이 20초 넘게 안 뜨고 생성 중도 아니면 «전송 실패» 로 보고 일찍 끝낸다 */
        if (!fresh && !generating && Date.now() - t0 > 20000) return null;
      } else if (cur.text === lastText && cur.images.length === lastCount) {
        stable += 1;
        if (stable >= 2) return cur;
      } else {
        stable = 0; lastText = cur.text; lastCount = cur.images.length;
      }
      await sleep(1200);
    }
    return null;
  }

  /* ───────────────────── 그림 가져오기 (기법⑥) ───────────────────── */

  async function grab(src, imgEl) {
    /* ① 캔버스 — blob: 은 제미나이가 objectURL 을 곧 회수해서 fetch 로는 못 받는다 */
    try {
      const el = imgEl && imgEl.isConnected ? imgEl : shown("img").find((i) => (i.currentSrc || i.src) === src);
      if (el) {
        if (!el.complete) { try { await el.decode(); } catch {} }
        const w = el.naturalWidth || el.width;
        const h = el.naturalHeight || el.height;
        if (w > 16 && h > 16) {
          const c = document.createElement("canvas");
          c.width = w; c.height = h;
          c.getContext("2d").drawImage(el, 0, 0);
          const d = c.toDataURL("image/png");
          if (d && d.length > 4000) return d;
        }
      }
    } catch (e) { LOG("캔버스 실패", e && e.message); }

    /* ② 직접 받기 */
    try {
      const r = await fetch(src, { credentials: "include" });
      if (r.ok) {
        const b = await r.blob();
        if (b.size > 2000) {
          const d = await blobToData(b);
          if (d) return d;
        }
      }
    } catch (e) { LOG("직접 받기 실패", e && e.message); }

    /* ③ 서비스 워커에 부탁 (host_permissions 로만 가능) */
    const r2 = await new Promise((res) => {
      try { chrome.runtime.sendMessage({ type: "vh-regen-grab", url: src }, (x) => res(x || null)); }
      catch { res(null); }
    });
    return r2 && r2.ok ? r2.dataUrl : "";
  }

  /* ───────────────────── «원본 그대로» 인지 보기 ───────────────────── */

  /** 그림을 32×32 로 줄여 픽셀을 꺼낸다 (같은 그림인지 볼 때만 쓴다). */
  function thumb32(dataUrl) {
    return new Promise((res) => {
      try {
        const im = new Image();
        im.onload = () => {
          try {
            const c = document.createElement("canvas");
            c.width = c.height = 32;
            const g = c.getContext("2d");
            g.drawImage(im, 0, 0, 32, 32);
            res(g.getImageData(0, 0, 32, 32).data);
          } catch { res(null); }
        };
        im.onerror = () => res(null);
        im.src = String(dataUrl || "");
      } catch { res(null); }
    });
  }

  /** 두 그림이 사실상 같은가 — 채널 평균 차이가 6/255 미만이면 «같은 그림» 으로 본다.
   *  ⚠️ 사진이 첨부되지 않은 채 글만 나가면 제미나이가 **원본을 그대로** 돌려주는 일이 있다.
   *     그때 조용히 같은 사진으로 바꾸면 «왜 안 바뀌지?» 만 남는다 → 실패로 알린다. */
  async function lookSame(a, b) {
    const [x, y] = await Promise.all([thumb32(a), thumb32(b)]);
    if (!x || !y || x.length !== y.length) return false;
    let sum = 0;
    for (let i = 0; i < x.length; i += 4) {
      sum += Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]);
    }
    return sum / (x.length / 4) / 3 < 6;
  }

  /* ───────────────────── 진행 ───────────────────── */

  function done(index, dataUrl) {
    try { chrome.runtime.sendMessage({ type: "vh-regen-done", index, dataUrl }); } catch {}
  }
  function fail(error) {
    LOG("실패:", error);
    show("실패 — " + error, "bad");
    try { chrome.runtime.sendMessage({ type: "vh-regen-fail", error }); } catch {}
  }

  async function run() {
    LOG("시작", location.href, "v0.2.23", "표식:" + (MY_NONCE || "없음"));
    show("연결 확인 중…");
    const job = await waitJob(180000);
    if (!job) {
      hideBadge(0);
      LOG("일감 없음 — 이 탭에서는 아무것도 안 한다 (그냥 제미나이를 쓰는 경우)");
      return;
    }
    LOG("일감 받음", { index: job.index, name: job.name, mime: job.mime });
    mark("일감 받음");

    const prompt = String(job.prompt || (HDK.regen && HDK.regen.prompt) || "");
    if (!prompt) return fail("보낼 프롬프트가 비어 있습니다");

    show("입력칸을 찾는 중…");
    if (!(await waitEditor(30000))) {
      return fail("제미나이 입력칸을 찾지 못했습니다 — 화면이 바뀐 것 같습니다");
    }
    mark("입력칸 찾음");

    /* ① 이미지 만들기 모드 — 이걸 안 켜면 제미나이는 그림을 안 만든다 */
    show("이미지 만들기 모드로 바꾸는 중…");
    const mode = await ensureImageMode();
    LOG("이미지 모드:", mode);
    mark("이미지 모드 " + mode, mode !== "not-found");
    if (mode === "not-found") show("이미지 만들기 메뉴를 못 찾았습니다 — 기본 모드로 계속합니다");

    const file = toFile(job.dataUrl, job.name, job.mime);
    if (!file) return fail("넘겨받은 사진을 열지 못했습니다");

    /* ③ 사진 첨부 — ⚠️ 여기서 «붙었다» 고 넘겨짚으면 글만 나가고 원본이 그대로 돌아온다 */
    show("사진을 첨부하는 중…");
    const beforeAtt = attachState();
    const att = await attachImage(file, beforeAtt);
    let attached = att.srcs;
    let how = att.how;
    LOG("첨부 방식:", how || "실패", "· 새 그림", attached.length);
    mark(how ? `사진 첨부 ${how}(${attached.length}장)` : "사진 자동 첨부 실패", !!how);

    await sleep(1200);           // 사진이 먼저 올라가야 프롬프트와 함께 나간다

    /* ④ 프롬프트 — ⚠️ «자동 첨부 성공» 을 기다리지 않고 **먼저** 넣는다.
       안 붙었다고 아무것도 안 하고 서 있으면 «창만 열고 논다» 로 보인다 (사장님 지적 2026-11-26). */
    show("프롬프트를 넣는 중…");
    if (!(await fillPrompt(prompt, 0))) {
      mark("프롬프트 입력 실패", false);
      return fail("프롬프트를 입력칸에 넣지 못했습니다 — 제미나이 입력칸을 한 번 눌러 준 뒤 다시 시도해 주세요");
    }
    mark("프롬프트 입력");

    /* ④-b 자동으로 못 붙였으면 — 프롬프트는 이미 들어가 있다. 사진만 직접 붙이면 이어서 보낸다. */
    if (!how) {
      const now = attachState();
      if (await waitManualAttach(now, 120000)) {
        attached = newPics(now);
        how = "manual";
        LOG("직접 붙인 사진을 확인", attached.length);
        mark("직접 붙인 사진 확인");
      }
      if (!how) {
        return fail("사진이 붙지 않아 보내지 않았습니다 — 프롬프트는 입력해 두었으니 사진을 붙이고 [보내기]를 눌러 주세요");
      }
    }

    await sleep(600);

    /* ⑤ 보내기 — ⚠️ 사진이 아직 붙어 있는지 **한 번 더** 보고 보낸다 */
    const nowAtt = attachState();
    const alive =
      attached.some((s) => nowAtt.srcs.has(s)) ||
      nowAtt.chips > beforeAtt.chips ||
      nowAtt.srcs.size > beforeAtt.srcs.size;
    if (!alive) {
      return fail("사진이 실제로 첨부되지 않았습니다 — 글도 보내지 않았습니다. 제미나이 창에서 사진을 붙인 뒤 다시 눌러 주세요");
    }

    const before = latestResponse(attached).signature;
    show("제미나이에게 보내는 중…");
    if (!(await pressSend(findEditorNow()))) return fail("보내기 버튼을 찾지 못했습니다 — 직접 보내 주세요");
    mark("전송");

    show("그림을 만드는 중… (1~4분 걸립니다 · 창을 닫지 마세요)");
    const res = await waitCompleted(before, 240000, chars(prompt) > 0 ? prompt.replace(/\s+/g, "").slice(0, 40) : "", attached);
    if (!res) return fail("제미나이 응답이 오지 않았습니다 (4분 초과) — 대화창을 확인해 주세요");
    if (!res.imageSrcs.length) {
      const why = REFUSAL_PATTERN.test(res.text) ? "제미나이가 이미지 생성을 거부했습니다" : "응답에 그림이 없습니다";
      return fail(why + (res.text ? " — " + res.text.slice(0, 80) : ""));
    }

    /* ⑥ 그림 회수 */
    show("그림을 가져오는 중…");
    const dataUrl = await grab(res.imageSrcs[0], res.images[0]);
    if (!dataUrl) return fail("만든 그림을 가져오지 못했습니다 — 그림을 직접 저장해 주세요");
    if (await lookSame(job.dataUrl, dataUrl)) {
      return fail("원본과 똑같은 사진이 돌아왔습니다 — 사진이 붙지 않은 채 글이 나갔을 때 이렇게 됩니다. 제미나이 창에서 사진을 붙인 뒤 다시 눌러 주세요");
    }

    LOG("결과 넘김", Math.round(dataUrl.length / 1024) + "KB");
    show("완료 — 스레드 화면으로 돌아갑니다", "ok");
    hideBadge(5000);
    done(job.index, dataUrl);
  }

  /* 제미나이는 화면 전환이 잦다 — 한 탭에서 한 번만 돈다. */
  let started = false;
  (async () => {
    if (started) return;
    started = true;
    try { await run(); } catch (e) { fail((e && e.message) || String(e)); }
  })();
})();
