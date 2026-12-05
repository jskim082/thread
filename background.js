// background.js — 서비스 워커. **바깥 호출은 전부 여기서 한다.**
//
// ⚠️ 콘텐트 스크립트에서 제미나이를 부르면 페이지(threads.com)의 CSP 에 막힌다.
//   **에러도 안 나고 아무 일도 안 일어난다** — 가장 알아채기 어려운 고장이다.
//   서비스 워커는 CSP 를 안 타므로 여기서 부른다.
//
// 🔑 **키를 여기서 저장하지 않는다.** 부르는 쪽(gemini.js)이 실어 보낸다.
//   저장하는 곳이 둘이 되면 «어느 게 진짜 키인가» 가 갈린다.

/* ⚠️ `chrome.storage.session` 은 기본으로 **확장 페이지·워커만** 읽는다.
   제미나이 탭(콘텐츠 스크립트)이 일감을 **직접** 읽을 수 있게 열어 준다 — 그래야 워커가
   잠들어 메시지가 끊겨도 «창만 열리고 끝나는» 일이 없다. (Chrome 102+) */
try { chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" }); } catch {}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== "vh-gemini") return;

  (async () => {
    const model = String(msg.model || "gemini-3.5-flash-lite");
    const url =
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    try {
      /* ⚠️ **`thinkingConfig` 를 넣지 마라** (2026-09-03 사고).
           제미나이 3.x 의 «생각» 을 끄면 빨라질 줄 알고 넣었더니, 구글이 그 항목을
           **모르는 항목이라며 400 을 냈고 글이 아예 안 만들어졌다.**
           («지원 안 하면 무시하겠지» 라고 넘겨짚은 것이 원인이다 — 구글은 무시하지 않는다)

         ⚡ 속도는 **프롬프트를 줄여서** 낸다. 실제로 오늘 2,418자 → 1,834자로 줄였고
           그러면서 훅 품질은 오히려 올라갔다(A/B 로 확인). 그쪽이 안전하고 효과도 확실하다. */
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": String(msg.key || "") },
        body: JSON.stringify({
          /* 🛍 **parts 를 그대로 넘길 수 있게 열어 둔다** (2026-11-28).
               사진별 프롬프트는 «사진을 보고» 써야 맞는다 — 글만 보내면 무엇이 찍혔는지 모른다.
             ⚠️ 예전 호출(prompt 만)은 **한 글자도 달라지면 안 된다** — 그 길로 지금 글쓰기가 돈다. */
          contents: [{
            parts: Array.isArray(msg.parts) && msg.parts.length
              ? msg.parts
              : [{ text: String(msg.prompt || "") }],
          }],
          generationConfig: {
            temperature: 0.9,
            /* ⚠️ 기본 2048 을 그대로 둔다 — 마지막으로 «되던» 값이다.
               고칠 이유가 없는 것을 같이 고치면, 깨졌을 때 무엇 때문인지 알 수 없다.
               (사진별 프롬프트처럼 여러 개를 한 번에 받을 때만 부르는 쪽이 올려 보낸다) */
            maxOutputTokens: Number(msg.maxOutputTokens) > 0 ? Number(msg.maxOutputTokens) : 2048,
          },
        }),
      });

      const j = await r.json().catch(() => null);

      if (!r.ok) {
        /* 구글이 준 이유를 **살려서** 넘긴다. «실패했습니다» 한 마디로 뭉개면
           키가 틀린 건지, 무료 한도를 넘은 건지, 모델 이름이 죽은 건지 알 수가 없다.
           이 셋은 사용자가 해야 할 일이 전부 다르다. */
        const why = j?.error?.message || `HTTP ${r.status}`;
        const quota = r.status === 429;
        const badKey = r.status === 400 || r.status === 403;
        const gone = r.status === 404;      // 모델 이름이 바뀌었거나 사라졌다
        sendResponse({
          ok: false, quota, badKey, gone,
          error: quota ? "무료 한도를 넘었습니다 — 잠시 뒤 다시 해 주세요"
               : badKey ? "키가 올바르지 않습니다 — 확장 아이콘에서 다시 넣어 주세요"
               : gone ? "이 모델이 사라졌습니다 — 다른 모델로 다시 해 봅니다"
               : why,
          detail: why,
        });
        return;
      }

      const text = (j?.candidates?.[0]?.content?.parts || [])
        .map((p) => p?.text || "").join("").trim();
      if (!text) {
        /* 안전 필터에 걸리면 후보가 비어 온다 — 그 사실을 그대로 말한다. */
        const why = j?.promptFeedback?.blockReason;
        sendResponse({
          ok: false,
          error: why ? `제미나이가 답을 거부했습니다 (${why}) — 원문을 바꿔 보세요`
                     : "제미나이가 답을 안 줬습니다",
        });
        return;
      }
      sendResponse({ ok: true, text });
    } catch (e) {
      sendResponse({ ok: false, error: "제미나이를 못 불렀습니다 — " + (e?.message || e) });
    }
  })();

  return true;   // ⚠️ 비동기 응답 — true 를 안 돌려주면 sendResponse 가 죽는다
});


/* 📥 **원본에 붙어 있던 사진·영상을 그대로 받아 온다** (사장님 지시 2026-09-03:
     "원본에 있는소스가 그대로 옮겨오게").

   ⚠️ 콘텐트 스크립트에서 바로 `fetch` 하면 안 된다 — 인스타 CDN 은 CORS 를 안 열어 줘서
     threads.com 오리진으로는 막힌다. 서비스 워커는 host_permissions 로 받아 올 수 있다.
   ⚠️ blob 은 메시지로 못 넘긴다. **base64 로 바꿔** 넘기고 받는 쪽에서 File 로 되살린다.
   ⚠️ **크기에 상한을 둔다.** 영상은 수십 MB 가 되기도 하는데, base64 로 바꾸면
     1.33배로 부풀어 메모리를 그만큼 더 먹는다. 넘치면 «못 담았다» 고 정직하게 알린다. */
const MEDIA_MAX = 40 * 1024 * 1024;      // 40MB

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== "vh-media") return;

  (async () => {
    try {
      const r = await fetch(String(msg.url || ""));
      if (!r.ok) { sendResponse({ ok: false, error: `HTTP ${r.status}` }); return; }
      const buf = await r.arrayBuffer();
      if (buf.byteLength > MEDIA_MAX) {
        sendResponse({ ok: false, error: `너무 큽니다 (${Math.round(buf.byteLength / 1048576)}MB)` });
        return;
      }
      /* ⚠️ CDN 이 `application/octet-stream` 을 주는 일이 있다. 그대로 쓰면
           받는 쪽에서 «동영상이 아니네» 로 읽어 썸네일도 안 나오고 작성창도 거부한다.
           → 종류를 아는 쪽(수집할 때 본 것)이 이긴다. */
      const head = r.headers.get("content-type") || "";
      const mime = /^(image|video)\//.test(head)
        ? head.split(";")[0]
        : (msg.kind === "video" ? "video/mp4" : "image/jpeg");
      /* 큰 배열을 한 번에 String.fromCharCode 에 넣으면 «인자가 너무 많다» 로 터진다.
         **나눠서** 돌린다. */
      const bytes = new Uint8Array(buf);
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      sendResponse({ ok: true, b64: btoa(bin), mime, size: buf.byteLength });
    } catch (e) {
      sendResponse({ ok: false, error: e?.message || String(e) });
    }
  })();

  return true;   // ⚠️ 비동기 응답
});

/* 🚪 **깔면 곧바로 쓸 수 있는 화면으로 데려간다** (사장님 지시 2026-09-04:
     "확장프로그램 설치하면 이 장면부터 나왔으면 좋겠는데 여기서 api 비어있는상태로").

   왜 필요한가
     이 확장의 화면은 **스레드 안에서만** 그려진다(콘텐트 스크립트). 그래서 깔고 나서
     스스로 스레드에 들어가기 전까지는 아무것도 안 보인다 — 깔았는데 «아무 일도 안 일어난다».
     열어 주기만 하면 패널이 저절로 뜨고, 키가 없으면 넣는 칸까지 펼쳐져 있다(panel.js).

 ⚠️ **처음 깔 때만** 연다. 업데이트마다 탭이 뜨면 성가시다.
 ⚠️ 실패해도 아무 일도 일어나면 안 된다 — 탭을 못 열었다고 확장이 망가지면 안 된다. */
chrome.runtime.onInstalled.addListener((d) => {
  if (d?.reason !== "install") return;
  try { chrome.tabs.create({ url: "https://www.threads.com/" }); } catch { /* 못 열어도 확장은 돈다 */ }
});

/* 🔄 **사진 다시 만들기** — threads 패널과 제미나이 탭을 잇는 다리 (사장님 지시 2026-11-26).

   왜 워커가 필요한가
     ① 콘텐트 스크립트끼리는 직접 말할 수 없다(다른 사이트라 서로의 존재를 모른다).
     ② 사진 바이트를 페이지→페이지로 넘길 때 blob 은 메시지로 못 간다 — base64 로 바꿔야 한다.

   ⚠️ 사진을 **chrome.storage 에 넣지 않는다.** 저장소는 기본 10MB 라 사진 두세 장이면 꽉 차고,
     그러면 사용자 키나 설정까지 같이 망가진다. 워커 **메모리**에 잠깐 들고 있다가 넘긴다.
     (워커가 잠들면 일감이 사라진다 — 그때는 사진 밑 [🔄] 를 다시 누르면 된다. 조용히 실패하지 않고
      «일감 없음» 으로 끝나므로 패널도 «다시 눌러 주세요» 를 말할 수 있다.) */
let regenJob = null;
const REGEN_TTL = 10 * 60 * 1000;      // 10분 지난 일감은 버린다

/* ⚠️ 메모리만 믿으면 안 된다 (2026-11-26 사고). MV3 워커는 30초쯤 쉬면 잠들고
   그리로 **메모리에 있던 일감이 같이 사라진다**. 그리로 제미나이 탭이 물어보면 «일감 없음»
   이라 대답하고, 탭은 아무것도 안 한 채 끝난다 — 화면에는 «창만 열렸다» 로 보인다.
   그래서 **storage.session 에도 같이 남긴다** (탭을 닫으면 같이 지워지는 임시 저장소).
   ⚠️ 용량(10MB)이 작아 큰 사진은 실패할 수 있다 → 실패해도 메모리 일감으로 계속 간다. */
const JOB_KEY = "vhRegenJob";
async function saveJob(job) {
  try { await chrome.storage.session.set({ [JOB_KEY]: job }); } catch { /* 큰 사진이면 그냥 메모리로 */ }
}
async function loadJob() {
  if (regenJob) return regenJob;
  try {
    const o = await chrome.storage.session.get(JOB_KEY);
    const j = o && o[JOB_KEY];
    if (j && j.dataUrl) { regenJob = j; return j; }
  } catch { /* 저장소를 못 읽으면 메모리 값만 쓴다 */ }
  return null;
}
async function clearJob() {
  try { await chrome.storage.session.remove(JOB_KEY); } catch {}
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const t = msg?.type || "";

  /* 패널이 사진과 프롬프트를 맡긴다. */
  if (t === "vh-regen-start") {
    regenJob = {
      index: Number(msg.index) || 0,
      name: String(msg.name || "사진.jpg"),
      mime: String(msg.mime || "image/jpeg"),
      dataUrl: String(msg.dataUrl || ""),
      prompt: String(msg.prompt || ""),
      nonce: String(msg.nonce || ""),      // ⚠️ 패널이 연 그 탭만 이 일감을 집는다
      tabId: sender?.tab?.id ?? null,       // ⚠️ 돌아갈 자리 — 이게 없으면 결과를 못 보낸다
      at: Date.now(),
    };
    saveJob(regenJob);                    // 워커가 잠들어도 일감을 잃지 않게
    sendResponse({ ok: !!regenJob.dataUrl, error: regenJob.dataUrl ? "" : "사진이 비어 있습니다" });
    return;
  }

  /* 팝업이 막혔을 때만 패널이 부탁한다. */
  if (t === "vh-regen-open") {
    try {
      chrome.tabs.create({ url: String(msg.url || "") });
      sendResponse({ ok: true });
    } catch (e) { sendResponse({ ok: false, error: e?.message || String(e) }); }
    return;
  }

  /* 제미나이 탭이 «내가 할 일 있나» 물어본다. */
  if (t === "vh-regen-fetch") {
    (async () => {
      const j = await loadJob();
      const fresh = j && Date.now() - j.at < REGEN_TTL;
      sendResponse(fresh
        ? { ok: true, index: j.index, nonce: j.nonce || "", name: j.name, mime: j.mime, dataUrl: j.dataUrl, prompt: j.prompt }
        : { ok: false });
    })();
    return true;   // ⚠️ 저장소를 읽는 동안 응답을 잡아 둔다 (비동기)
  }

  /* 제미나이 탭이 «만들었다» 고 넘긴다 → 원래 화면으로 돌려준다. */
  if (t === "vh-regen-done") {
    const job = regenJob;
    regenJob = null;
    clearJob();
    if (job?.tabId != null) {
      try { chrome.tabs.sendMessage(job.tabId, { type: "vh-regen-result", index: job.index, dataUrl: msg.dataUrl }); } catch {}
      /* 패널이 보이게 원래 스레드 화면으로 돌린다 — 안 돌리면 «끝났다» 는 말을 못 본다. */
      try { chrome.tabs.update(job.tabId, { active: true }); } catch {}
    }
    sendResponse({ ok: true });
    return;
  }

  if (t === "vh-regen-fail") {
    const job = regenJob;
    regenJob = null;
    clearJob();          // ⚠️ 실패한 일감을 남겨두면 새로 연 제미나이 탭이 그것을 집어 또 돈다
    if (job?.tabId != null) {
      try { chrome.tabs.sendMessage(job.tabId, { type: "vh-regen-fail", error: String(msg.error || "제미나이에서 실패했습니다") }); } catch {}
    }
    sendResponse({ ok: true });
    return;
  }

  /* 제미나이 탭이 그림을 직접 못 가져올 때 대신 받아 준다 (host_permissions 로만 가능). */
  if (t === "vh-regen-grab") {
    (async () => {
      try {
        const r = await fetch(String(msg.url || ""));
        if (!r.ok) { sendResponse({ ok: false, error: `HTTP ${r.status}` }); return; }
        const b = await r.blob();
        if (b.size > 20 * 1024 * 1024) { sendResponse({ ok: false, error: "그림이 너무 큽니다" }); return; }
        const bytes = new Uint8Array(await b.arrayBuffer());
        let bin = "";
        for (let i = 0; i < bytes.length; i += 0x8000) {
          bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        }
        sendResponse({ ok: true, dataUrl: `data:${b.type || "image/png"};base64,${btoa(bin)}` });
      } catch (e) { sendResponse({ ok: false, error: e?.message || String(e) }); }
    })();
    return true;   // ⚠️ 비동기 응답
  }
});
/* 🛍 **상품 페이지(쿠팡 파트너스 / 네이버 쇼핑 커넥트)를 읽어 온다** (사장님 지시 2026-11-28).

   세 길을 차례로 쓴다 — ① 사장님이 열어 둔 상품 탭 ② 워커가 직접 받아 오기
   ③ **워커가 상품 탭을 직접 열어 «화면» 을 읽기**(느리지만 거의 된다).

   왜 여기서 하나 — 콘텐트 스크립트가 link.coupang.com · smartstore.naver.com 을 직접 부르면
   threads.com 오리진 기준 CORS 에 막힌다. 막히면 **에러도 안 나고 아무 일도 안 일어난다.**
   호스트 권한을 가진 서비스 워커만 받아 올 수 있다.

   ⚠️ «Failed to fetch» 는 대개 **상품 사이트가 브라우저 아닌 요청을 막은 것**이다.
     그래서 ③ 이 필요하다 — 진짜 탭으로 열면 사람이 여는 것과 같은 요청이 된다.
   ⚠️ 페이지 크기에 상한을 둔다. 상세페이지는 이미지 주소만 수천 개일 수 있는데,
     그걸 다 넘기면 메시지가 죽는다. 글자를 뽑는 데 2MB 면 충분하다. */
const SHOP_MAX = 2 * 1024 * 1024;
const SHOP_SLEEP = (ms) => new Promise((r) => setTimeout(r, ms));

/* 상품 사이트인가 — 스레드 탭을 긁을 일은 없다. */
const SHOP_HOST = /^https?:\/\/([a-z0-9-]+\.)*(coupang\.com|naver\.com|naver\.me)\//i;
/* 상품 «상세» 주소인가 — 네이버 메인·검색 탭을 잡으면 상품이 아닌 글을 읽는다. */
const PRODUCT_URL = /coupang\.com\/(vp|np)\/products|smartstore\.naver\.com|brandconnect\.naver\.com|shopping\.naver\.com/i;
const SHOP_TAB_PATTERNS = ["*://*.coupang.com/*", "*://coupa.ng/*", "*://*.naver.com/*", "*://naver.me/*", "*://*.naver.me/*"];

/* ───────────────────────── ① 직접 받아 오기 ───────────────────────── */
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== "vh-shop") return;
  (async () => {
    try {
      /* ⚠️ 이제 «상품명» 만 얻으면 된다 — **상한 시간**을 두고 넘으면 포기한다(2026-11-28).
           상한이 없으면 막는 사이트에서 몇십 초를 매달려 «느리다» 는 말이 나온다. */
      const ac = new AbortController();
      const ms = Number(msg.timeoutMs) > 0 ? Number(msg.timeoutMs) : 20000;
      const timer = setTimeout(() => { try { ac.abort(); } catch (e) {} }, ms);
      try {
        const r = await fetch(String(msg.url || ""), {
          signal: ac.signal,
          redirect: "follow",
          credentials: "omit",
          cache: "no-store",
          headers: {
            accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "accept-language": "ko-KR,ko;q=0.9,en;q=0.6",
          },
        });
        const finalUrl = r.url || String(msg.url || "");
        if (!r.ok) { sendResponse({ ok: false, status: r.status, finalUrl, error: `HTTP ${r.status}` }); return; }
        /* 이름은 <head> 에 있다 — 본문 전체를 넘길 이유가 없다. */
        const html = (await r.text()).slice(0, 300000);
        sendResponse({ ok: true, html, finalUrl });
      } finally { clearTimeout(timer); }
    } catch (e) {
      /* 이유를 붙여 넘긴다 — 부르는 쪽이 «다음 길(탭 열기)» 로 넘어갈지 판단해야 한다. */
      sendResponse({ ok: false, error: `직접 받기 실패: ${e?.message || e}` });
    }
  })();
  return true;   // ⚠️ 비동기 응답
});

/* ─────────────── 탭 안에서 도는 함수 (바깥 변수를 쓰지 않는다) ─────────────── */
/* ⚠️ executeScript 는 이 함수를 **글자로 직렬화해** 페이지에 심는다.
     바깥의 도우미·상수를 하나라도 쓰면 그 자리에서 터진다. */
function vhReadShop(expand) {
  const T = (e) => String((e && (e.innerText || e.textContent)) || "").replace(/\s+/g, " ").trim();
  const all = (s) => { try { return [...document.querySelectorAll(s)]; } catch (e) { return []; } };

  /* 접힌 상세·리뷰를 편다 — **우리가 연 탭에서만** 부른다(사장님 탭은 건드리지 않는다). */
  if (expand) {
    const want = /^(리뷰|상품평|후기|구매평|상세정보|상세|더보기|펼치기|전체보기|상품정보|리뷰 전체보기|상품정보 더보기|상세정보 더보기)$/;
    /* ⚠️ 쿠팡은 «리뷰 (1,234)» 처럼 숫자를 붙여 둔다 — 글자만 보고 놓치면 리뷰를 못 편다. */
    const wantNum = /^(리뷰|상품평|후기|구매평|상품정보|상세정보)\s*[\(\[]?\s*\d/;
    all("button,[role=tab],a")
      .filter((b) => {
        const t = T(b);
        if (!t || t.length > 20 || (!want.test(t) && !wantNum.test(t))) return false;
        /* ⚠️ «다른 쪽으로 가는 링크» 는 누르지 않는다 — 탭이 엉뚱한 페이지로 넘어간다. */
        if (b.tagName === "A") {
          const h = b.getAttribute("href") || "";
          return !h || h.charAt(0) === "#" || /^javascript:/i.test(h);
        }
        return true;
      })
      .slice(0, 10)
      .forEach((b) => { try { b.click(); } catch (e) {} });
  }

  /* 상세설명 — 표·불릿·이미지 대체글자까지. */
  const detail = all(
    "#INTRODUCE, #detailContents, .product-description, .product-detail-content, .se-main-container, " +
    "#productDetail, .prod-description, .detail_view, ._2h0yF, .dvWHV, #productDetailInfo, .product-detail"
  ).map(T).filter((t) => t.length > 10).join("\n");

  /* 리뷰 — 네이버(브랜드커넥트·스마트스토어)와 쿠팡의 실제 선택자. */
  const reviewList = all(
    ".sdp-review__article__list__review__content, .review_content, li.V5XROudBPi, ._23R-1e-Q7s, " +
    ".common-evaluation-item--buyerFeedback--Ft_4S8E, .list--itemReview--xQUhO78, ._2L3vDiadT9, " +
    ".vhlVUsCtw3, #reviewList li, .review_list li, .product-review li"
  ).map(T).filter((t) => t.length > 8);

  /* 🛍 **상세설명을 못 읽었으면 리뷰는 10개만 쓴다** (사장님 지시 2026-11-28).
       상세를 못 건졌다는 건 화면 구조가 낯설다는 뜻이다 — 그때 40개를 밀어 넣으면
       잡음만 늘고 프롬프트가 산으로 간다. 10개면 «무엇이 좋다는 상품인지» 는 충분하다. */
  const rmax = detail ? 40 : 10;

  return {
    url: location.href,
    title: document.title,
    heading: T(document.querySelector("h1,h2.prod-buy-header__title,h3._copyable,.pdp-title")),
    price: T(document.querySelector(".final-price .price-amount,.price_num,.price-container .twc-text-red-700,.e1DMQNBPJ_")),
    detail,
    reviews: reviewList.slice(0, rmax).join("\n"),
    reviewCount: reviewList.length,
    text: String((document.body && document.body.innerText) || "").slice(0, 60000),
  };
}

/** «같은 상품 링크» 인가 — 추적용 쿼리스트링은 무시하고 host+path 로 본다.
 *  ⚠️ 이 판정이 느슨하면 **엉뚱한 상품 탭**을 읽고, 상품 탭도 안 열린다(2026-11-28). */
function vhSameShop(a, b) {
  const cut = (u) => String(u || "").replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase();
  const x = cut(a);
  const y = cut(b);
  if (!x || !y) return false;
  /* 짧은 단축 링크(coupa.ng/abc)는 통째로, 긴 주소는 앞 40자로 비교한다. */
  return x === y || x.startsWith(y.slice(0, 40)) || y.startsWith(x.slice(0, 40));
}

/** 탭 하나에서 글자를 읽는다. */
async function vhTabText(tabId, expand) {
  const [out] = await chrome.scripting.executeScript({ target: { tabId }, func: vhReadShop, args: [!!expand] });
  return out && out.result ? out.result : null;
}

/** 탭이 «다 열릴 때» 까지 기다린다(끝까지 안 되면 그때 상태로 답한다). */
async function vhWaitTab(tabId, ms) {
  const t0 = Date.now();
  for (;;) {
    let t = null;
    try { t = await chrome.tabs.get(tabId); } catch (e) { return null; }
    if (t.status === "complete") return t;
    if (Date.now() - t0 > ms) return t;
    await SHOP_SLEEP(400);
  }
}

/* ─────────────── ② 사장님이 열어 둔 상품 탭의 «화면 글자» ─────────────── */
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== "vh-shop-tab") return;
  (async () => {
    try {
      const want = String(msg.url || "").slice(0, 300);
      const tabs = (await chrome.tabs.query({ url: SHOP_TAB_PATTERNS })).filter((t) => t.id != null);
      if (!tabs.length) { sendResponse({ ok: false, error: "열린 상품 탭 없음" }); return; }

      /* ⚠️ **링크와 «같은» 탭만 쓴다** — 예전엔 «아무 상품 탭» 이나 집었다.
           사장님이 다른 쿠팡·네이버 탭을 하나라도 열어 두면 **엉뚱한 상품**을 읽고,
           정작 그 링크의 탭은 열리지 않았다(2026-11-28 사장님 지적).
           여기서 못 찾으면 부르는 쪽이 「링크 그대로」 탭을 뒤쪽에 새로 연다. */
      const tab = want ? tabs.find((t) => vhSameShop(t.url || "", want)) : null;
      if (!tab) { sendResponse({ ok: false, error: "이 링크로 열린 상품 탭 없음" }); return; }

      const v = await vhTabText(tab.id, false);
      if (!v || (!v.text && !v.detail && !v.reviews)) {
        sendResponse({ ok: false, error: "탭에서 글을 못 읽었습니다" });
        return;
      }
      sendResponse({ ok: true, ...v });
    } catch (e) {
      sendResponse({ ok: false, error: e?.message || String(e) });
    }
  })();
  return true;   // ⚠️ 비동기 응답
});

/* ─────────────── ③ 상품 탭을 직접 열어 상세·리뷰를 읽는다 ─────────────── */
/* ⚠️ 한 번 연 탭은 **기억했다가 다시 쓴다** — 누를 때마다 탭이 쌓이면 성가시다.
     다른 링크를 넣으면 그 탭의 주소만 바꾼다. */
let shopTabId = null;
let shopTabFor = "";

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== "vh-shop-open") return;
  (async () => {
    const url = String(msg.url || "");
    if (!/^https?:\/\//i.test(url)) { sendResponse({ ok: false, error: "상품 링크가 아닙니다" }); return; }
    try {
      let tab = null;
      if (shopTabId != null) { try { tab = await chrome.tabs.get(shopTabId); } catch (e) { tab = null; } }
      if (tab && !SHOP_HOST.test(tab.url || "")) tab = null;   // 다른 곳으로 갔으면 버린다

      if (!tab) {
        tab = await chrome.tabs.create({ url, active: false });
        shopTabId = tab.id; shopTabFor = url;
      } else if (shopTabFor !== url) {
        await chrome.tabs.update(tab.id, { url });
        shopTabFor = url;
      }
      if (tab && tab.id == null) { sendResponse({ ok: false, error: "탭을 열지 못했습니다" }); return; }

      /* 재사용한 탭은 «옛 페이지가 complete» 일 수 있다 — 새 주소로 넘어갈 때까지 기다린다. */
      const t0 = Date.now();
      const head = url.slice(0, 40).toLowerCase();
      for (;;) {
        let cur = null;
        try { cur = await chrome.tabs.get(tab.id); } catch (e) { cur = null; }
        if (!cur) { sendResponse({ ok: false, error: "탭이 사라졌습니다" }); return; }
        if ((cur.url || "").toLowerCase().startsWith(head) || Date.now() - t0 > 15000) break;
        await SHOP_SLEEP(400);
      }

      const done = await vhWaitTab(tab.id, 25000);
      if (!done) { sendResponse({ ok: false, error: "25초 안에 탭이 안 열렸습니다" }); return; }

      /* 상세·리뷰는 자바스크립트로 그려진다 — 한 번 읽고 끝내면 «빈손» 이다.
         → 빈손이면 «리뷰·상세 더보기» 를 펴고, 다시 읽기를 몇 번 더 한다.
         ⚠️ 우리가 연 탭에서만 누른다(사장님 탭은 건드리지 않는다). */
      let v = null;
      let expanded = false;
      for (let i = 0; i < 8; i++) {
        try { v = (await vhTabText(tab.id, false)) || v; } catch (e) { /* 아직 안 그려졌다 */ }
        if (v && (v.detail || v.reviews)) break;
        if (i >= 1 && !expanded) { try { await vhTabText(tab.id, true); expanded = true; } catch (e) {} }
        await SHOP_SLEEP(i < 3 ? 900 : 1400);
      }
      if (!v) { sendResponse({ ok: false, error: "연 탭을 읽지 못했습니다" }); return; }
      sendResponse({ ok: true, ...v });
    } catch (e) {
      sendResponse({ ok: false, error: e?.message || String(e) });
    }
  })();
  return true;   // ⚠️ 비동기 응답
});
