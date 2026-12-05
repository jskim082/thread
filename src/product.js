// src/product.js — 🛍 **상품 상세설명·리뷰를 읽어 «사진마다» 프롬프트를 만든다.**
//
// 왜 필요한가 (사장님 지시 2026-11-28)
//   지금은 사진 밑 [🔄] 가 **모든 사진에 같은 프롬프트**를 쓴다. 그래서 다시 만든 컷이
//   «무슨 상품인지» 를 말해 주지 못한다 — 링크로 거는 상품과 사진이 따로 논다.
//   → 쿠팡 파트너스 / 네이버 쇼핑 커넥트 **링크의 상품 페이지**(상세설명·리뷰)를 읽어,
//     사진 한 장마다 **그 사진과 매칭되는** 프롬프트를 만들어 사진 아래에 붙여 둔다.
//     [🔄] 는 그 사진의 프롬프트를 쓴다(없으면 예전처럼 기본 프롬프트).
//
// 📚 **파싱 규칙은 test-0726/tmp/kwmaster/offscreen.js 에서 가져왔다**
//   (네이버 브랜드커넥트·스마트스토어, 쿠팡 2025 구조 선택자). 새 선택자를 지어내지 말고
//   그쪽이 깨지면 같이 고칠 것.
//
// ⚠️ **콘텐트 스크립트에서 상품 페이지를 직접 fetch 하지 않는다.** threads.com 오리진으로는
//   CORS 에 막히고, 막히면 «아무 일도 안 일어난» 것처럼 보인다. 서비스 워커(background)가
//   대신 받아 오고(vh-shop), 안 되면 **열려 있는 상품 탭의 화면 글자**를 쓴다(vh-shop-tab).
//   탭 쪽이 더 정확하다 — 상세설명 펼치기·리뷰는 자바스크립트로 그려지기 때문이다.
(function () {
  "use strict";
  const HDK = (window.HDK = window.HDK || {});

  /** 워커에 말을 건다. 응답이 없으면 «응답 없음» 으로 끝낸다(멈추지 않는다). */
  const send = (m) =>
    new Promise((res) => {
      try {
        chrome.runtime.sendMessage(m, (x) =>
          res(x || { ok: false, error: chrome.runtime.lastError?.message || "응답 없음" }));
      } catch (e) { res({ ok: false, error: String(e?.message || e) }); }
    });

  const cleanText = (t) =>
    String(t || "")
      .replace(/\r/g, "")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

  /* ────────────────────────── 상품 페이지 → 자료 ────────────────────────── */

  /** 쿠팡·네이버 상품 페이지의 HTML 에서 «상품명·가격·평점·상세·리뷰» 를 뽑는다. */
  function parseHtml(html, url) {
    const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
    /* 글이 아닌 것(스크립트·스타일)은 먼저 버린다 — innerText 에 섞이면 자료가 오염된다. */
    doc.querySelectorAll("script,style,noscript,svg,iframe,template").forEach((n) => n.remove());

    const meta = (p) =>
      doc.querySelector(`meta[property="${p}"],meta[name="${p}"]`)?.content || "";
    const pick = (sels) => {
      for (const s of sels) {
        const t = doc.querySelector(s)?.innerText?.trim();
        if (t) return t;
      }
      return "";
    };

    const title =
      pick(["h1.product-title", "h3._copyable", ".DCVBehA8ZB", ".prod-buy-header__title", "h2.prod-buy-header__title", ".pdp-title", "._22kNQuEXmb"]) ||
      meta("og:title") || doc.title;

    const price = pick([
      ".final-price .price-amount", ".sales-price .price-amount",
      ".price-container .twc-text-red-700", ".e1DMQNBPJ_", "strong.wEPQoEcMgw .odm2nQMro3",
      ".price_num",
    ]);

    const rating = pick([".rating-count-txt", ".nI8wdMPKHV strong.rIXQgoa8Xl", "#averageCustomerReviewRating", ".review-score"]);

    /* 상세설명 — 고전환 상세 페이지는 «표» 와 «불릿» 로 온다. 둘 다 긁는다. */
    const features = [...doc.querySelectorAll(
      ".product-description ul li, .product-description p, #itemBrief table tr, " +
      ".se-component-content p, #INTRODUCE p, #INTRODUCE img[alt], .uOXg8u0yzs p, .product-detail-content p"
    )].map((e) => cleanText(e.innerText || e.getAttribute("alt")))
      .filter((t) => t && t.length > 3)
      .slice(0, 40)
      .join("\n");

    /* 리뷰 — 네이버(브랜드커넥트·스마트스토어)와 쿠팡의 실제 선택자. */
    const reviews = [...doc.querySelectorAll(
      ".sdp-review__article__list__review__content, li.V5XROudBPi, ._23R-1e-Q7s, " +
      ".common-evaluation-item--buyerFeedback--Ft_4S8E, .list--itemReview--xQUhO78, " +
      ".review_content, ._2L3vDiadT9, .vhlVUsCtw3"
    )].map((e) => cleanText(e.innerText).replace(/\s+/g, " ").slice(0, 240))
      .filter((t) => t.length > 4)
      /* 상세설명을 못 건졌으면 리뷰는 10개만 — 잡음만 늘고 프롬프트가 산으로 간다. */
      .slice(0, features ? 16 : 10)
      .join("\n");

    /* 🛟 **마지막 그물** — 위 선택자가 다 틀려도 페이지 글자는 남는다.
         다만 «메뉴·배송·교환» 까지 들어오므로 **위에서 아무것도 못 건졌을 때만** 쓴다. */
    const body = cleanText(doc.body?.innerText);

    return { url: url || "", title: cleanText(title), price: cleanText(price), rating: cleanText(rating), features, reviews, body };
  }

  /** 탭에서 읽어 온 «화면 글자» 를 자료로 바꾼다(HTML 이 없는 경우).
   *  상세·리뷰 칸이 따로 오면 그걸 먼저 쓴다 — 본문 전체는 잡음이 많다. */
  function parseTab(v) {
    const body = cleanText(v?.text);
    return {
      url: v?.url || "",
      title: cleanText(v?.heading || v?.title || ""),
      price: cleanText(v?.price || ""),
      rating: "",
      features: cleanText(v?.detail),
      reviews: cleanText(v?.reviews),
      body,
      plain: true,
    };
  }

  /** 링크 칸에 설명이 섞여 있어도 첫 주소만 쓴다. */
  function pickUrl(s) {
    const t = String(s || "");
    const m = t.match(/https?:\/\/[^\s"'<>]+/i);
    return (m ? m[0] : t).trim();
  }

  /* 차단·점검 화면을 «상품 자료» 로 착각하면 엉뚱한 프롬프트가 나온다. */
  const BLOCKED = /access denied|비정상적인 접근|로봇|자동화|captcha|잠시 후 다시|서비스 접속이|이용이 제한|존재하지 않는 상품|삭제된 상품|판매가 종료|판매 종료된 상품|페이지를 찾을 수 없습니다/i;
  const looksBlocked = (p) => BLOCKED.test(`${p.title}\n${p.body}`.slice(0, 4000));
  const isGood = (p) => brief(p).length > 40 && !looksBlocked(p);

  /** 프롬프트에 넣을 «상품 자료» — 이제 **상품명(과 가격)** 만 쓴다.
   *  ⚠️ 상세설명·리뷰를 읽는 길은 탭 열기·더보기 클릭 때문에 5~15초씩 걸렸다(사장님 지적
   *    2026-11-28). «무슨 상품인지» 는 이름 하나로 충분하고, 나머지는 사진이 말해 준다. */
  function brief(p) {
    const parts = [];
    if (p.title) parts.push(`[상품명] ${p.title}`);
    if (p.price) parts.push(`[가격] ${p.price}`);
    return parts.join("\n").slice(0, 600);
  }

  /** 상품 페이지를 읽는다 — ① 같은 링크로 열린 탭 → ② **상품 탭을 뒤쪽에 열어 읽기**
   *  → ③ 워커가 직접 받아 오기.
   *  ⚠️ ③은 상품 사이트가 확장 요청을 막으면 «Failed to fetch» 로 죽는다. 그래서 ②가 먼저다 —
   *    진짜 탭으로 열면 사람이 여는 것과 같은 요청이 되고, 렌더된 상세·리뷰까지 그대로 있다. */
  /* 🛍 **상품명만 빨리 가져온다** (사장님 지시 2026-11-28).
     상세설명·리뷰를 읽는 길(탭 열기 → 더보기 클릭 → 다시 읽기)은 5~15초씩 걸렸다.
     프롬프트는 «사진 + 상품명» 만으로 충분히 맞출 수 있다 — 이름 하나만 얻고 바로 쓴다.
     ⚠️ **여기서 실패로 끝내지 않는다.** 이름을 못 얻어도 사진만으로 프롬프트를 쓴다. */
  const NAME_WAIT = 6000;   // 이름을 얻는 데 쓰는 상한(ms)

  async function collect(url) {
    const u = pickUrl(url);
    const note = [];

    /* ① 그 링크로 «이미 열려 있는» 탭 — 제목만 훑는다. 기다리지 않고 클릭도 안 한다. */
    const tab = await send({ type: "vh-shop-tab", url: u });
    if (tab?.ok) {
      const p = parseTab(tab);
      const t = p.title || "";
      if (t && !BLOCKED.test(t)) return { ok: true, from: "tab", page: { title: t, price: p.price } };
    } else if (tab?.error) note.push(tab.error);

    /* ② 워커가 직접 받아 «제목» 만 뽑는다 — NAME_WAIT 을 넘으면 그냥 포기한다. */
    const r = await send({ type: "vh-shop", url: u, timeoutMs: NAME_WAIT });
    if (r?.ok) {
      const p = parseHtml(String(r.html || "").slice(0, 300000), r.finalUrl || u);
      const t = p.title || "";
      if (t && !BLOCKED.test(t)) return { ok: true, from: "fetch", page: { title: t, price: p.price } };
    } else if (r?.error) note.push(r.error);

    /* ③ 이름을 못 얻었다 — 그래도 «된다». 사진만 보고 쓰라고 넘긴다. */
    return { ok: true, from: "none", page: { title: "", price: "" }, note: note.join(" · ") };
  }

  /* ────────────────────────── 사진 → 제미나이에 보낼 조각 ────────────────────────── */

  /**
   * 사진을 **512px 이하 JPEG** 로 줄여 base64 로 만든다.
   * ⚠️ 원본을 그대로 보내면 토큰이 몇 배로 늘고, 무료 한도가 그만큼 빨리 준다.
   *   프롬프트를 쓰는 데는 512px 이면 충분하다(무엇이 어떻게 놓였는지만 보면 된다).
   * ⚠️ 동영상·못 읽는 파일은 `null` — 그 번호는 «첨부 못 함» 으로 알린다.
   */
  async function imgPart(f) {
    if (!String(f?.type || "").startsWith("image")) return null;
    let url = "";
    try {
      url = URL.createObjectURL(f);
      const img = await new Promise((res, rej) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = rej;
        i.src = url;
      });
      const s = Math.min(1, 512 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round((img.naturalWidth || 1) * s));
      c.height = Math.max(1, Math.round((img.naturalHeight || 1) * s));
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      const data = String(c.toDataURL("image/jpeg", 0.72).split(",")[1] || "");
      return data ? { inlineData: { mimeType: "image/jpeg", data } } : null;
    } catch {
      return null;
    } finally {
      try { if (url) URL.revokeObjectURL(url); } catch {}
    }
  }

  /* ────────────────────────── 프롬프트 글 ────────────────────────── */

  function buildPrompt(b, n, shots) {
    const att = shots.length
      ? `첨부한 사진은 ${shots.join("·")}번 사진이다(붙인 순서 그대로). 나머지 번호는 동영상이라 첨부하지 못했다.`
      : `사진은 첨부하지 못했다. ${n}장의 후기 사진을 위한 프롬프트를 만들어라.`;
    const name = String(b || "").trim();
    return `너는 «쿠팡·네이버 쇼핑 후기 사진»을 다시 만드는 프롬프트 작가다.
[상품 자료]
${name || "상품명을 못 가져왔다 — 사진에 보이는 것만으로 판단해라."}

[할 일]
원본 글에 붙어 있던 사진 ${n}장을 «같은 상품, 다른 사람이 찍은 후기 컷» 으로 다시 만들려고 한다.
사진마다 이미지 생성 프롬프트를 하나씩 써라. ${att}

[규칙]
1) 그 사진에 실제로 보이는 것을 먼저 적는다 — 무엇이 어떻게 놓여 있는지, 컷의 종류(손에 든 컷·진열대 컷·테이블 컷·사용 장면 등), 각도와 거리, 상품 상태(미개봉/사용 중).
2) 상품명에서 확인되는 특징(색·형태·용량·재질·구성·사용법)을 넣는다. 확인되지 않는 특징은 지어내지 마라.
3) **사진과 매칭하되 «상황» 은 프롬프트마다 다르게** — 같은 상품이라도 배경·시간대·조명·소품을 바꾼다.
   보기: 아침 창가 자연광 / 저녁 실내 조명 / 주방 조리대 / 거실 소파 옆 / 여행 가방 속 / 손에 들고 쓰는 순간 / 개봉 직후 구성품을 펼친 컷 / 실제 사용 중인 모습.
4) 컷의 종류와 상품 상태는 그 사진 그대로 두고, 배경·소품·조명·표면만 바꾼다.
5) 한국어 3~5문장. 광고 문구 금지. «고급스러운» 같은 추상어 대신 눈에 보이는 말로.
6) 프롬프트끼리 서로 달라야 한다(같은 장면을 두 번 쓰지 마라).

[출력]
설명 없이 JSON 배열만. 형식: [{"n":1,"prompt":"..."},{"n":2,"prompt":"..."}]`;
  }

  /** 모델이 ```json 울타리를 두르거나 앞뒤에 말을 붙여도 배열만 건진다. */
  function parseJsonArray(t) {
    const s = String(t || "");
    const a = s.indexOf("[");
    const b = s.lastIndexOf("]");
    if (a < 0 || b <= a) return [];
    try {
      const v = JSON.parse(s.slice(a, b + 1));
      return Array.isArray(v) ? v : [];
    } catch { return []; }
  }

  /**
   * 사진마다 프롬프트를 만든다.
   *
   * @param {{url:string, images:File[]}} o
   * @returns {Promise<{ok:boolean, prompts?:string[], from?:string, title?:string, error?:string}>}
   */
  async function prompts({ url, images }) {
    const list = [...(images || [])];
    if (!list.length) return { ok: false, error: "사진을 먼저 담아 주세요" };

    const got = await collect(url);
    if (!got.ok) return got;

    const b = brief(got.page);   // 비어 있어도 된다 — 그때는 «사진만» 으로 쓴다

    /* ⚠️ 사진은 **번째 수를 함께** 넘긴다. 동영상이 섞이면 첨부 순서와 사진 번호가 어긋난다. */
    const shots = [];
    const parts = [];
    for (let i = 0; i < list.length; i++) {
      const p = await imgPart(list[i]);
      if (p) { shots.push(i + 1); parts.push(p); }
    }
    parts.unshift({ text: buildPrompt(b, list.length, shots) });

    const r = await HDK.gemini.askParts(parts, { maxOutputTokens: 4096, timeoutMs: 90000 });
    if (!r?.ok) return { ok: false, error: r?.error || "프롬프트를 못 만들었습니다" };

    const arr = parseJsonArray(r.text);
    if (!arr.length) return { ok: false, error: "제미나이가 프롬프트를 JSON 으로 주지 않았습니다 — 한 번 더 눌러 주세요" };

    const out = new Array(list.length).fill("");
    for (const it of arr) {
      const n = Number(it?.n ?? it?.no ?? it?.index);
      const t = String(it?.prompt ?? it?.text ?? "").trim();
      if (n >= 1 && n <= list.length && t) out[n - 1] = t;
    }
    /* 번호를 안 붙여 왔으면 준 순서대로 채운다 — 빈칸으로 두는 것보다 낫다. */
    if (!out.some(Boolean)) {
      arr.slice(0, list.length).forEach((it, i) => {
        out[i] = String(it?.prompt ?? it?.text ?? "").trim();
      });
    }
    return { ok: true, from: got.from, title: got.page.title, prompts: out };
  }

  HDK.product = { prompts, parseHtml, brief, parseJsonArray };
})();
