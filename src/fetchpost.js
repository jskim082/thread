// src/fetchpost.js — 🔗 **글 주소를 붙여넣어 가져온다.**
//
// 왜 필요한가 (경쟁사 분해 2026-09-03)
//   하입덕에는 «주소 붙여넣기 + [수집]» 이 있다. 피드에서 못 찾았어도, 남이 보내 준 링크여도
//   담긴다. 구현이 어렵지 않은데 쓸모가 크다.
//
// 🚨 **2026-09-04 — 수강생 제보로 통째로 다시 썼다.**
//   @Rutenia: "쓰레드 링크 수집할때 계속 오류 떠요 · 정상적인 레퍼런스 글이 발행이 안되고,
//              계속 해당 프로필 메인에 적힌 설명글만 긁어와요"
//
//   정체: 옛 코드는 받은 HTML 에서 **처음 나오는 `"text"` 필드**를 집었다.
//     그런데 스레드는 한 페이지에 **그 글 말고도 많은 것**을 실어 보낸다 —
//     글쓴이 프로필 소개, 추천 계정, 답글… 그중 프로필 소개가 앞에 실려 있으면
//     그걸 «본문» 이라고 믿고 그대로 AI 에 넘겼다.
//     **오류가 아니라 조용히 엉뚱한 글을 재료로 준 것**이라 더 나빴다.
//
//   → 이제 **글 코드(…/post/«이 부분»)를 기준으로** 찾는다. 그 코드가 나온 자리 근처에서만
//     본문을 집는다. 프로필 소개는 그 자리에 있을 수가 없다.
//   → 못 찾으면 «못 읽었다» 고 말한다. 추측해서 주면 그게 그대로 내 계정에 올라간다.
//
// ⚠️ 이 코드는 **threads.com 안에서만** 돈다(콘텐트 스크립트). 그래서 같은 출처라
//   추가 권한 없이 읽을 수 있다. 로그인 쿠키도 그대로 쓰인다.
// ⚠️ 스레드는 화면을 자바스크립트로 그린다. 실제로 받아 보면 `<meta>` 가 **한 개**뿐일 때도 있다
//   (2026-09-04 실측). og:description 하나에 기대면 안 된다.
(function () {
  "use strict";
  const HDK = (window.HDK = window.HDK || {});

  /** 본문으로 인정할 최소 길이. 이보다 짧으면 «못 읽었다» 로 본다. */
  const MIN = 12;
  /** 글 코드 둘레에서 본문을 찾을 범위(글자). 넓히면 남의 글까지 들어온다. */
  const WINDOW = 12000;

  /* 🗒 **한 줄만 남긴다** (사장님 지시 2026-09-04).
       왜 필요한가 — 수강생이 「오류 떠요」 라고만 하면 **무엇을 어떻게 집었는지 알 길이 없다.**
       실제로 2026-09-04 문의(프로필 소개를 긁어온다)를 짚는 데 반나절이 걸렸다.
       F12 콘솔에 찍히니 그대로 캡처해 보내 주시면 그 자리에서 판정된다.
     ⚠️ **본문을 통째로 찍지 않는다.** 남의 글이고, 콘솔이 길어지면 정작 볼 것을 못 본다.
       «어느 길로 · 몇 자» 만 남긴다.
     ⚠️ 콘솔이 막힌 자리에서도 죽지 않게 감싼다 — 로그 때문에 기능이 멈추면 안 된다.
       (실제로 이 함수를 안 넣은 채로 부르는 곳만 만들어 [가져오기] 가 통째로 터졌다.
        검사기가 잡았다 — 그래서 검사기가 있는 것이다) */
  const 남김 = (말) => { try { console.log("[바이럴훅] " + 말); } catch { /* 로그는 없어도 된다 */ } };

  const clean = (s) =>
    String(s || "")
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\\n/g, "\n")
      .replace(/\\"/g, '"')
      .replace(/\\\//g, "/")
      .trim();

  /** 주소에서 글 코드를 뽑는다 — 이게 «이 글» 을 가리키는 유일한 이름표다. */
  function codeOf(u) {
    try {
      const p = new URL(u, location.origin).pathname;
      return (p.match(/\/post\/([A-Za-z0-9_-]+)/) || [])[1] || "";
    } catch { return ""; }
  }

  function isThreadsPost(u) {
    try {
      const url = new URL(u, location.origin);
      return /threads\.(net|com)$/.test(url.hostname.replace(/^www\./, "")) && !!codeOf(u);
    } catch { return false; }
  }

  function authorFrom(u) {
    try { return (new URL(u, location.origin).pathname.match(/\/@([^/?#]+)/) || [])[1] || ""; }
    catch { return ""; }
  }

  /**
   * 🎯 **글 코드 둘레에서만 본문을 찾는다.**
   *
   * 왜 «둘레» 인가
   *   스레드가 심어 보내는 JSON 은 한 덩어리가 아니라 여러 조각으로 흩어져 온다.
   *   제대로 파싱하려면 조각을 다 이어 붙여야 하는데, 그 모양은 수시로 바뀐다.
   *   대신 **그 글의 이름표(코드) 가까이에 그 글의 본문이 있다** 는 성질은 잘 안 바뀐다.
   *
   * ⚠️ 코드가 여러 번 나올 수 있다(링크·og·데이터). **전부** 시도한다 —
   *   첫 번째 자리에 본문이 없다고 포기하면 «못 읽었다» 오진이 난다.
   * ⚠️ caption.text 를 먼저 본다. 인스타 계열은 본문을 늘 caption 에 담는다.
   *   프로필 소개는 caption 이 아니라 biography 라, 이 길로는 절대 안 들어온다.
   */
  function nearCode(html, code) {
    if (!code) return "";
    const 후보 = [];
    let at = -1;
    while ((at = html.indexOf(code, at + 1)) !== -1) {
      const from = Math.max(0, at - WINDOW);
      const 창 = html.slice(from, at + WINDOW);
      /* ① caption 안의 본문 — 가장 믿을 만하다 */
      for (const m of 창.matchAll(/"caption"\s*:\s*\{[^{}]*?"text"\s*:\s*"((?:[^"\\]|\\.)*)"/g)) {
        후보.push({ t: clean(m[1]), 좋음: 2, 거리: Math.abs(from + m.index - at) });
      }
      /* ② 그래도 없으면 그냥 text 필드 — 단, **이 창 안에 있는 것만** */
      for (const m of 창.matchAll(/"text"\s*:\s*"((?:[^"\\]|\\.){12,2000})"/g)) {
        후보.push({ t: clean(m[1]), 좋음: 1, 거리: Math.abs(from + m.index - at) });
      }
      if (후보.length > 40) break;   // 충분히 모았다
    }
    /* caption 을 먼저, 그다음 코드에 가까운 것을 고른다. */
    const 고름 = 후보
      .filter((c) => c.t.length >= MIN)
      .sort((a, b) => b.좋음 - a.좋음 || a.거리 - b.거리)[0];
    /* 어느 길로 찾았는지 같이 돌려준다 — 로그에 적어야 «왜 이 글이 나왔나» 를 알 수 있다. */
    return 고름 ? { t: 고름.t, 길: 고름.좋음 === 2 ? "caption" : "text" } : { t: "", 길: "" };
  }

  /**
   * og:description 은 본문 앞부분을 담고 있을 때가 있다.
   * ⚠️ **문서가 그 글의 것일 때만 믿는다.** 프로필로 튕겼는데 그 페이지의 og 를 읽으면
   *   그게 바로 «프로필 설명글만 긁어온다» 다.
   */
  function fromMeta(doc, code) {
    const ogUrl = doc.querySelector('meta[property="og:url"]')?.getAttribute("content") || "";
    if (ogUrl && code && !ogUrl.includes(code)) return "";   // 다른 페이지의 og 다 — 안 쓴다
    const m = doc.querySelector('meta[property="og:description"], meta[name="description"]');
    const t = clean(m?.getAttribute("content"));
    if (!t) return "";
    /* 「@handle on Threads: "본문"」 같은 모양으로 올 때가 있다 — 따옴표 안을 꺼낸다.
       ⚠️ 곧은 따옴표(")와 둥근 따옴표(“ ”) 둘 다 온다. 한쪽만 보면 통째로 못 꺼낸다. */
    const q = t.match(/["“”"](.+)["“”"]\s*$/s);
    return (q ? q[1] : t).trim();
  }

  /**
   * @returns {Promise<{ok:boolean, item?:{text,author,url}, error?:string}>}
   */
  async function byUrl(raw) {
    const u = String(raw || "").trim();
    if (!u) return { ok: false, error: "주소가 비어 있습니다" };
    if (!isThreadsPost(u)) {
      return { ok: false, error: "스레드 글 주소가 아닙니다 — …/post/… 가 들어간 주소여야 합니다" };
    }
    const code = codeOf(u);

    let html = "", 최종 = u;
    try {
      const r = await fetch(u, { credentials: "include" });
      최종 = r.url || u;
      if (!r.ok) {
        남김(`X HTTP ${r.status} — 그 글을 못 열었습니다`);
        return { ok: false, error: `그 글을 못 열었습니다 (HTTP ${r.status})` };
      }
      html = await r.text();
    } catch (e) {
      return { ok: false, error: "그 글을 못 불러왔습니다 — " + (e?.message || e) };
    }

    /* 🚪 **딴 데로 튕겼는지 먼저 본다** (2026-09-04).
         지운 글·비공개 글·로그인이 풀린 경우, 스레드는 오류를 주지 않고
         **프로필이나 첫 화면으로 조용히 보낸다.** 그걸 모르고 읽으면 그 페이지의 글이
         본문인 줄 안다 — 수강생이 겪은 «프로필 설명글만 긁어와요» 가 이것이다. */
    if (최종 && !최종.includes(code)) {
      남김(`X 딴 데로 튕겼습니다 — ${최종}`);
      return {
        ok: false,
        error: "그 글로 못 갔습니다 — 지워졌거나 비공개이거나, 스레드 로그인이 풀렸습니다",
      };
    }

    const 찾음 = nearCode(html, code);
    let text = 찾음.t;
    let 길 = 찾음.길;

    if (text.length < MIN) {
      try {
        const doc = new DOMParser().parseFromString(html, "text/html");
        text = fromMeta(doc, code);
        길 = "og";
      } catch { /* 아래에서 정직하게 실패를 알린다 */ }
    }

    if (!text || text.length < MIN) {
      남김(`X 본문을 못 읽었습니다 — 글코드 ${code} · 받은 크기 ${html.length}자`);
      return {
        ok: false,
        /* 📌 **되는 길을 같이 알려 준다.** «실패했습니다» 로만 끝내면 할 수 있는 게 없다.
             피드에서 [📥 수집] 을 누르는 길은 화면에 그려진 글을 그대로 읽으므로 늘 된다. */
        error: "본문을 못 읽었습니다 — 그 글을 스레드에서 연 뒤 글 왼쪽 [📥 수집] 을 눌러 주세요",
      };
    }
    남김(`o 가져왔습니다 — ${길} 에서 ${text.length}자 · @${authorFrom(u)}`);
    return { ok: true, item: { text: text.slice(0, 1200), author: authorFrom(u), url: u } };
  }

  HDK.scraperLite = { byUrl, _codeOf: codeOf, _nearCode: nearCode };
})();
