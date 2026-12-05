// src/content.js — 피드의 글마다 [이 글로] 를 붙인다. 라이트판은 **고르는 것**만 한다.
//
// 정품 바이럴훅과 다른 점 (일부러 뺐다):
//   · 성과 배수 배지·지표 계산 없음 — 라이트는 «잘 된 글을 내가 고른다» 로 충분하다
//   · 수집함 없음 — 담아 두는 게 아니라 **그 자리에서 만들고 올린다**
//   · 앱 연동 없음 — 그래서 127.0.0.1 권한이 필요 없다(심사도 가벼워진다)
//
// ⚠️ 피드는 스크롤할 때마다 DOM 이 갈린다. 붙인 표시를 남겨 **두 번 붙이지 않는다.**
(function () {
  "use strict";
  const HDK = (window.HDK = window.HDK || {});
  const MARK = "data-vhl";

  /* 🐛 **2026-09-03 — `article` 이 0개였다.** 스레드가 구조를 바꿨다.
       실측: 글 한 덩어리는 `[data-pressable-container]` (= `div[data-interactive-id]`) 다.
       그래서 [📥 수집] 이 하나도 안 붙었고, 화면에는 아무 표시도 안 났다.

     ⚠️ 한 셀렉터만 믿으면 **또 이런 날이 온다.** 후보를 순서대로 보고,
       «글처럼 생겼는지»(글 링크가 있고 글자가 충분한지)로 한 번 더 거른다.
       이렇게 하면 스레드가 태그를 또 바꿔도 다른 후보가 받아 준다. */
  const POST_SELECTORS = [
    "[data-pressable-container]",
    "div[data-interactive-id]",
    "article",                       // 예전 구조 — 되돌아올 수도 있다
  ];

  function posts() {
    for (const sel of POST_SELECTORS) {
      const found = [...document.querySelectorAll(sel)]
        /* 글 상세 페이지의 답글·중첩 카드까지 잡히면 버튼이 여기저기 붙는다.
           «그 글의 링크» 가 있는 것만 글로 본다. */
        .filter((el) => el.querySelector('a[href*="/post/"]'));
      if (found.length) return found;
    }
    return [];
  }

  /**
   * 화면에 보이는 «글 본문»만 긁는다.
   *
   * 🐛 **2026-09-03 — 여기가 «쓸모없는 글이 나오던» 원인이었다.**
   *   작성자 아이디와 «10시간» 같은 시각 표시가 본문에 섞여 들어갔고,
   *   제미나이는 그걸 **글 내용으로 알고** 「아이디가 도저히 읽을 수가 없네」 라고 썼다.
   *   화면 부속을 안 걸러 내면 그게 그대로 소재가 된다.
   *
   * ⚠️ 여기서 거른 것만 제미나이에게 간다. 새 부속이 보이면 **여기에** 추가할 것.
   */
  function textOf(el, author = "") {
    const META = [
      /^\d+(\.\d+)?[천만]?$/,                       // 지표 숫자만 있는 줄
      /^\d+\s*(초|분|시간|일|주|개월|년)$/,          // 10시간 · 3분 · 2일
      /^\d+\/\d+$/,                                  // 1/2 (체인 표시)
      /^(좋아요|댓글|리포스트|공유|번역|번역하기|더\s*보기|답글|답글\s*보기|활동\s*보기|팔로우|팔로잉|작성자|첫\s*스레드|고정됨)$/,
      /^·$/, /^>$/,
    ];
    const au = String(author || "").trim().toLowerCase();

    const t = (el.innerText || "")
      .split("\n")
      .map((s) => s.trim())
      .filter((s) => s && s.length > 1)
      /* 작성자 아이디 줄을 뺀다 — 스레드는 핸들을 본문 위에 두 번 찍기도 한다.
         (@handle 형태와 그냥 handle 형태 둘 다 나온다) */
      .filter((s) => {
        const x = s.toLowerCase().replace(/^@/, "");
        return !(au && x === au);
      })
      .filter((s) => !META.some((re) => re.test(s)))
      .join("\n");
    return t.slice(0, 1200);
  }

  function authorOf(el) {
    const a = el.querySelector('a[href^="/@"]');
    if (!a) return "";
    return (a.getAttribute("href") || "").replace(/^\/@/, "").split("/")[0];
  }

  /* 🖼 **글에 붙은 사진·영상 주소를 같이 담는다** (사장님 지시 2026-09-03:
       "쇼핑글은 수집누르면 그대로 이미지랑 동영상 따라 들어오게").
     ⚠️ 여기서 담는 것은 **주소일 뿐** 이다. 그대로 올리라는 뜻이 아니다 —
       화면에서 «재생성해서 쓰라» 고 계속 경고한다. 참고용으로 보여 주는 것이 목적이다.
     ⚠️ 프로필 사진·아이콘이 섞이면 쓸모없는 그림이 딸려 온다. 작은 것은 뺀다. */
  function mediaOf(el) {
    /* 🐛 **2026-09-03 — 동영상1 + 이미지1 인 글이 «3개» 로 잡혔다.**
         스레드는 동영상을 **포스터 `<img>`** 로 그려 놓고, 재생될 때만 그 자리에
         `<video>` 를 얹는다(실측). 그래서 재생 중인 동영상 하나가
         **img 로 한 번, video 로 또 한 번** 세어졌다.
       → 같은 자리를 차지하는 것은 **하나로 본다.** 겹치면 video 를 남긴다
         (▶ 로 보여야 «이건 동영상이구나» 를 알 수 있다).
       ⚠️ URL 만 비교하면 못 잡는다 — 포스터 주소와 동영상 주소가 다르다.
         **화면에서 차지하는 자리**로 판정해야 한다. */
    const rect = (n) => n.getBoundingClientRect();
    const overlap = (a, b) => {
      const cx = a.x + a.width / 2, cy = a.y + a.height / 2;
      return cx > b.x && cx < b.x + b.width && cy > b.y && cy < b.y + b.height;
    };

    const vids = [];
    for (const v of el.querySelectorAll("video")) {
      const src = v.currentSrc || v.src || v.querySelector("source")?.src || v.poster;
      if (src && /^https?:/.test(src)) {
        vids.push({ node: v, type: "video", url: src, r: rect(v), poster: v.poster || "" });
      }
    }

    const imgs = [];
    for (const img of el.querySelectorAll("img")) {
      const r = rect(img);
      if (r.width < 90 || r.height < 90) continue;          // 프로필 사진·뱃지 제외
      const src = img.currentSrc || img.src;
      if (!src || !/^https?:/.test(src)) continue;

      /* 🖼 **동영상 포스터는 버리지 말고 그 동영상에 붙여 둔다** (사장님 지시 2026-09-03:
           "동영상 썸네일은 못보나 / 아예 본글처럼 똑같이").
         개수에서만 빼면 미리보기가 ▶ 한 글자로 나와서 «뭐가 담겼는지» 를 알 수가 없다.
         원본 글에 보이던 그 그림을 그대로 쓰는 것이 제일 정확하다. */
      const host = vids.find((v) => overlap(r, v.r));
      if (host) { if (!host.poster) host.poster = src; continue; }

      imgs.push({ node: img, type: "image", url: src, r });
    }

    /* 원본에 놓인 **순서 그대로** 보여 준다 — 왼쪽이 동영상인데 목록에서 뒤에 나오면
       «어느 게 어느 건지» 를 못 맞춘다. */
    const all = [...vids, ...imgs].sort((a, b) =>
      a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);

    const seen = new Set();
    return all
      .filter((m) => (seen.has(m.url) ? false : (seen.add(m.url), true)))
      .map((m) => ({ type: m.type, url: m.url, poster: m.poster || "" }))
      .slice(0, 6);
  }

  function permalinkOf(el) {
    const a = el.querySelector('a[href*="/post/"]');
    return a ? new URL(a.getAttribute("href"), location.origin).href : "";
  }

  function attach(el) {
    if (el.getAttribute(MARK)) return;
    /* ⚠️ 작성자를 **먼저** 구해서 넘긴다 — 그래야 본문에서 그 아이디 줄을 지울 수 있다.
         (2026-09-03: 아이디가 본문에 섞여 제미나이가 그걸 소재로 삼았다) */
    const author = authorOf(el);
    const text = textOf(el, author);
    if (!text || text.length < 20) return;      // 너무 짧으면 참고할 게 없다
    el.setAttribute(MARK, "1");

    const b = document.createElement("button");
    b.className = "vhl-pick";
    /* ⚠️ 글자를 짧게 — 스레드 피드 왼쪽 여백이 55px 안팎이라 길면 잘려서 안 보인다
         (2026-09-03 실측: «✍️ 이 글로» 는 화면 밖으로 나갔다). */
    b.textContent = "📥 수집";
    b.title = "이 글을 재료로 담습니다 — 오른쪽 패널에서 내 글로 바꿉니다";
    b.addEventListener("click", (e) => {
      e.preventDefault(); e.stopPropagation();
      HDK.panel?.useSource?.({
        text, author, url: permalinkOf(el), media: mediaOf(el),
      });
      /* 눌렀다는 걸 눈으로 확인시켜 준다 — 안 그러면 «눌렸나?» 하고 또 누른다. */
      b.textContent = "✅ 담김";
      b.classList.add("done");
      setTimeout(() => { b.textContent = "📥 수집"; b.classList.remove("done"); }, 1800);
    });

    /* 글 왼쪽 바깥에 띄운다 — 본문을 가리면 읽을 수가 없다. */
    const s = getComputedStyle(el);
    if (s.position === "static") el.style.position = "relative";
    el.appendChild(b);
  }

  function sweep() { for (const p of posts()) { try { attach(p); } catch { /* 한 글이 실패해도 계속 */ } } }

  /* 스크롤·새 글 로딩을 따라간다. 너무 자주 돌면 피드가 버벅인다 — 묶어서 처리. */
  let timer = null;
  const kick = () => { clearTimeout(timer); timer = setTimeout(sweep, 250); };

  function start() {
    HDK.panel?.build?.();
    sweep();
    new MutationObserver(kick).observe(document.body, { childList: true, subtree: true });
    window.addEventListener("scroll", kick, { passive: true });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
