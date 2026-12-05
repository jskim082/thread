// src/panel.js — 🖥 오른쪽 작업 패널. 수집 → 만들기 → 올리기가 **한 화면**에서 끝난다.
//
// 사장님 지시 2026-09-03:
//   "앱안쓰고도 웹에서 바로 확장통해서 글써지게 / 계정에 올라가게"
//   "영상에서도 바이럴훅을 이용해서 글이 올라가는 장면을 촬영할거라"
//
// 🎬 **촬영을 전제로 만든다.** 그래서 지켜야 할 것:
//   · 단계에 **번호**를 붙인다. 화면만 봐도 «지금 몇 번째인지» 가 보인다.
//   · 한 단계가 끝나면 다음 단계가 **밝아진다.** 말로 설명 안 해도 따라온다.
//   · 기다리는 구간에는 **무슨 일이 일어나는지** 적는다. 빈 화면이 길면 영상이 죽는다.
//   · 결과 글은 크게. 작게 나오면 화면 녹화에서 안 읽힌다.
(function () {
  "use strict";
  const HDK = (window.HDK = window.HDK || {});

  let el = null, src = null, made = "", busy = false;
  /* 🔑 키 넣는 자리를 **패널 안에** 둔다 (사장님 지시 2026-09-03).
       확장 아이콘을 눌러 들어가는 팝업에만 두면, 처음 쓰는 사람은 그 아이콘을 못 찾는다.
       «만들기» 를 누르려다 막히는 자리 바로 옆에 두는 게 맞다. */
  let keyOpen = false, keySaved = false, arrow = null;
  /* 📢 패널 **밖**에 뜨는 알림 띠 (2026-11-26). 패널 안 메시지는 다시 그리면 지워지고,
       스레드 작성창이 화면을 덮으면 가려진다. «눌렀는데 아무 말도 없다» 를 없애려면
       화면에 고정된 것이 하나 있어야 한다. */
  let toastEl = null, toastTimer = null;
  const esc = (s = "") =>
    String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  const state = { kind: "daily", preset: "real", extra: "", link: "", depth: "same", linkHook: "", prog: "coupang" };

  /* 🗂 **어느 단계를 접어 뒀나** (사장님 지시 2026-09-08: "각 단계별로 접기 펼치기 버튼이
       있었으면 좋겠어" — 쇼핑쇼츠 라이트에 먼저 넣고 여기로 옮겼다).

     네 단계가 세로로 쌓여 있으니, 3단계에서 글을 고치려면 매번 굴려 내려가야 한다.
     사진까지 붙는 쇼핑글이면 더 길어진다.
   👉 끝난 단계는 저절로 접는다. 접혀도 «머리» 는 남아 어디까지 왔는지 늘 보인다.

   🎬 **촬영을 전제로 만든 화면이라 더 그렇다**(이 파일 머리말 참고) —
     화면 녹화에서 굴러다니면 보는 사람이 따라오지 못한다. 한 단계씩 열려 있어야 읽힌다.
   ⚠️ 접힌 칸의 «입력» 은 화면에서 사라진다. 이 판의 입력값(고른 결·깊이·고친 글)은
     모두 state / made 에 들어 있어서 괜찮다 — 화면에서만 읽는 값을 새로 만들지 말 것. */
  const folded = {};

  /** manifest 의 판 번호. 확장 밖(웹페이지)에서 불릴 일은 없지만 안전하게 감싼다. */
  const VERSION = (() => {
    try { return chrome.runtime.getManifest().version; } catch { return "?"; }
  })();

  function build() {
    if (el && document.body.contains(el)) return;
    el = document.createElement("div");
    el.id = "vhl-panel";
    document.body.appendChild(el);

    /* ⬇ **스크롤이 필요할 때만 뜨는 안내** (사장님 지시 2026-09-03:
         "처음 사용자는 모르니까 스크롤 해야하는 상황이면 반짝이는 아래방향 화살표로").
       ⚠️ 패널 안에 넣으면 같이 스크롤돼서 소용이 없다 — **화면에 고정**해 둔다.
       ⚠️ 끝까지 내리면 사라진다. 안 사라지면 «다 봤는데 왜 계속 있지» 가 된다. */
    arrow = document.createElement("button");
    arrow.id = "vhl-down";
    arrow.innerHTML = "▾<span>더 있어요</span>";
    arrow.title = "아래로";
    arrow.addEventListener("click", () => el.scrollBy({ top: el.clientHeight * 0.8, behavior: "smooth" }));
    document.body.appendChild(arrow);

    toastEl = document.createElement("div");
    toastEl.id = "vhl-toast";
    document.body.appendChild(toastEl);
    el.addEventListener("scroll", updateArrow, { passive: true });
    window.addEventListener("resize", updateArrow);
    el.addEventListener("click", onClick);
    /* 🔑 **키가 없으면 넣는 칸을 열어 둔다** (사장님 지시 2026-09-04:
         "확장프로그램 설치하면 이 장면부터 나왔으면 좋겠는데 여기서 api 비어있는상태로").
         예전엔 접혀 있어서, 처음 까는 사람은 「키를 먼저 넣어 주세요」 줄을 **눌러야** 칸이 나왔다.
         한 번 더 누르게 하는 만큼 그 자리에서 멈추는 사람이 생긴다.
       ⚠️ 키가 이미 있으면 열지 않는다 — 늘 열려 있으면 1~4단계가 아래로 밀린다. */
    HDK.gemini.hasKey().then((v) => { keySaved = v; if (!v) keyOpen = true; paint(); });
    el.addEventListener("input", (e) => {
      const k = e.target?.dataset?.field;
      if (!k) return;
      /* 🛍 **사진마다 붙는 프롬프트**는 state 가 아니라 그 사진(media[i])에 담는다.
           ⚠️ 여기서 paint() 하지 마라 — 글자를 칠 때마다 다시 그려져 커서가 날아간다. */
      if (k === "imgprompt") {
        const i = Number(e.target.dataset.i);
        if (media[i]) media[i].__prompt = e.target.value;
        return;
      }
      state[k] = e.target.value;
      /* 링크는 **치는 즉시** 경고를 갱신한다 — 다 올리고 나서 알면 늦다.
         ⚠️ 다시 그리면 포커스가 날아가므로 경고 줄만 갈아 끼운다. */
      if (k === "link") {
        /* 🐛 **2026-09-03 — «재생성해서 쓰세요» 경고가 사라졌다.**
             여기서 `.vhl-warn` 중 **맨 앞엣것**을 집어 지웠는데, 그 자리에 있던 것은
             링크 경고가 아니라 **사진 재생성 경고**였다. 쿠팡 링크를 제대로 넣는 순간
             («링크 경고는 없앤다» 가 되는 순간) 엉뚱한 경고가 지워졌다.
           → 링크 경고에만 붙는 표시(`.link`)로 **정확히 그것만** 집는다. */
        const box = el.querySelector(".vhl-warn.link");
        const w = linkWarn(e.target.value);
        if (w && box) box.innerHTML = w;
        else if (w && !box) paint();
        else if (!w && box) box.remove();
      }
    });
    paint();
  }

  const isFold = (n) => !!folded[n];

  function stepHead(n, title, done) {
    return `<button class="vhl-step ${done ? "done" : ""} ${isFold(n) ? "fold" : ""}"
       data-act="fold" data-n="${n}" title="${isFold(n) ? "펼치기" : "접기"}"
      ><b>${n}</b><span>${title}</span><i>${isFold(n) ? "▸" : "▾"}</i></button>`;
  }

  /** 접혀 있으면 그 칸은 아예 안 그린다. */
  const stepBox = (n, html) => (isFold(n) ? "" : html);

  /** 끝난 단계를 접고 다음을 편다 — 화면이 저절로 짧아진다. */
  const stepGo = (close, open) => {
    for (const n of close) folded[n] = true;
    for (const n of open) folded[n] = false;
  };

  function paint() {
    if (!el) return;
    /* 📌 **다시 그려도 보던 자리에 그대로 있게 한다** (사장님 지시 2026-09-03:
         "화살표로 사진 위치바뀌어도 창그대로 있게해줘 지금은 살짝 스크롤이 올라가").
       innerHTML 을 통째로 갈아 끼우면 스크롤이 0으로 튄다. 사진 순서를 몇 번 바꾸다 보면
       그때마다 화면이 위로 뛰어서 «내가 뭘 눌렀지» 가 된다. */
    const keepScroll = el.scrollTop;
    const hasSrc = !!(src && src.text);
    const kinds = HDK.styles.KINDS.map(
      (k) => `<button class="vhl-chip ${state.kind === k.key ? "on" : ""}" data-act="kind" data-v="${k.key}">${k.label}</button>`
    ).join("");
    const depths = HDK.styles.DEPTHS.map(
      (d) => `<button class="vhl-chip ${state.depth === d.key ? "on" : ""}" data-act="depth" data-v="${d.key}" title="${esc(d.desc)}">${esc(d.label)}</button>`
    ).join("");
    const presets = HDK.styles.PRESETS.map(
      (p) => `<button class="vhl-chip ${state.preset === p.key ? "on" : ""}" data-act="preset" data-v="${p.key}" title="${esc(p.desc)}">${esc(p.label)}</button>`
    ).join("");

    el.innerHTML = `
      <div class="vhl-head">
        <span class="vhl-logo">🪝 바이럴훅 <em>라이트</em></span>
        ${/* 🔢 **판 번호를 화면에 박아 둔다.** 고쳐 놓고도 «수정사항이 안 보인다» 로
              몇 번을 헤맸다(2026-09-03). 여기 숫자가 안 바뀌면 **확장을 새로고침 안 한 것**이다. */""}
        <span class="vhl-ver">v${esc(VERSION)}</span>
      </div>

      ${/* 📣 **패키지 홍보 한 줄.** 사장님 지시 2026-09-03: "혹시 전환될 수도 있으니까".
            ⚠️ 여기는 «키 넣어 주세요» 바로 위다 — 이 줄이 길어지면 첫 화면에서 키 버튼이 밀려
            내려가 «뭘 먼저 해야 하는지» 가 흐려진다. **한 줄을 넘기지 말 것.**
            영상 촬영용 UI라 스크롤을 최소화한 화면이다(이 파일 위쪽 주석 참고). */""}
      <a class="vhl-promo" href="https://latpeed.com/products/t8oYE" target="_blank" rel="noreferrer">
        <span class="vhl-promo-t">쓰레드만으로 부족하다면 — <b>유튜브·블로그·인스타까지 AI 반자동화</b></span>
        <span class="vhl-promo-go">보기 ↗</span>
      </a>

      ${keySaved
        ? `<button class="vhl-keybar ok" data-act="keytoggle">
             🔑 제미나이 키 <b>연결됨</b><span>바꾸기</span></button>`
        : `<button class="vhl-keybar" data-act="keytoggle">
             🔑 <b>제미나이 키를 먼저 넣어 주세요</b><span>무료 · 1분</span></button>`}

      ${keyOpen ? `
      <div class="vhl-box vhl-keybox">
        <div class="vhl-lbl" style="margin-top:0">제미나이 키 — <b>무료</b>입니다</div>
        <a class="vhl-link" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
          구글 AI 스튜디오에서 키 받기 ↗</a>
        <div class="vhl-note">로그인 → <b>[Create API key]</b> → 만들어진 키를 복사하세요. 카드 안 넣습니다.</div>
        <input class="vhl-in" type="password" data-field="apikey"
               placeholder="${keySaved ? "저장돼 있습니다 — 바꾸려면 새 키를 붙여넣으세요" : "AIza... 로 시작하는 키"}">
        <div class="vhl-row2">
          <button class="vhl-go" data-act="keysave">확인하고 저장</button>
          <button class="vhl-go ghost" data-act="keyclear" style="flex:0 0 96px">지우기</button>
        </div>
        <div class="vhl-note">🔒 키는 <b>이 컴퓨터에만</b> 저장됩니다. 저희 서버로 안 갑니다 — 서버가 없습니다.</div>
      </div>` : ""}

      ${stepHead(1, "원본 고르기", hasSrc)}
      ${stepBox(1, `<div class="vhl-box">
        ${hasSrc
          ? `<div class="vhl-src">
               <div class="vhl-src-au">@${esc(src.author || "?")}</div>
               <div class="vhl-src-tx">${esc((src.text || "").slice(0, 110))}</div>
               <button class="vhl-mini" data-act="clearsrc">다른 글 고르기</button>
             </div>`
          : `<div class="vhl-hint">피드에서 글 왼쪽 <b>[📥 수집]</b> 을 누르거나, 글 주소를 붙여넣으세요.</div>
             <div class="vhl-row">
               <input class="vhl-in" data-field="url" placeholder="https://www.threads.com/@.../post/...">
               <button class="vhl-mini go" data-act="byurl">가져오기</button>
             </div>`}
      </div>`)}

      ${stepHead(2, "어떤 글로 쓸까", hasSrc)}
      ${stepBox(2, `<div class="vhl-box ${hasSrc ? "" : "off"}">
        <div class="vhl-chips">${kinds}</div>
        <div class="vhl-lbl">결</div>
        <div class="vhl-chips">${presets}</div>
        <div class="vhl-lbl">얼마나 바꿀까</div>
        <div class="vhl-chips">${depths}</div>
      </div>`)}

      ${stepHead(3, "만들기", !!made)}
      ${stepBox(3, `<div class="vhl-box ${hasSrc ? "" : "off"}">
        <button class="vhl-go" data-act="make" ${busy || !hasSrc ? "disabled" : ""}>
          ${busy ? "만드는 중…" : "✨ 내 글로 만들기"}
        </button>
        ${busy ? `<div class="vhl-wait">제미나이가 쓰고 있습니다 — 보통 <b>5~15초</b></div>` : ""}
        ${made ? `<div class="vhl-outhead">
                    <span>여기서 <b>바로 고쳐 쓰셔도</b> 됩니다</span>
                    <button class="vhl-mini" data-act="rehook" ${busy ? "disabled" : ""}
                            title="본문은 그대로 두고 첫 줄만 새로 뽑습니다">🪝 훅만 다시</button>
                  </div>
                  <textarea class="vhl-out" data-field="made"
                            placeholder="여기 글을 직접 고치셔도 됩니다">${esc(made)}</textarea>
                  <div class="vhl-cnt">${made.length}자</div>` : ""}
      </div>`)}

      ${stepHead(4, "내 계정에 올리기", false)}
      ${stepBox(4, `<div class="vhl-box">
        ${/* 🐛 **2026-11-26 — 여기서 «까만 화면» 이 나왔다.**
              글이 없을 때 이 칸에 `off` 를 걸었는데, 그 클래스는 투명도 38% 다.
              검은 패널 위에서 38% 글자는 **거의 안 보인다** — 열어도 아무것도 안 나온 것처럼 보였다.
              ⚠️ «아직 못 눌러도 읽힌다» 가 이 화면의 규칙이다. 흐리게 하지 말고 이유를 적는다. */""}
        ${made ? "" : `<div class="vhl-hint" style="margin-bottom:2px">3단계에서 <b>[✨ 내 글로 만들기]</b> 를 먼저 눌러 주세요 — 만든 글이 여기로 옵니다.</div>`}
        ${/* 🐛 **2026-11-26 — «링크·공정위 문구·사진이 안 보인다» 의 원인은 종류였다.**
              그 칸들은 쇼핑글일 때만 나오는데, 2단계는 글을 만들면 저절로 접힌다.
              그래서 4단계에 와서는 «일상글인지» 를 알 길도, 바꿀 길도 없었다.
              페이지를 새로 열면 기본값이 일상글이라 더 자주 겪는다.
            → **여기서 직접 고르게** 한다. 고르는 즉시 아래 칸들이 나타난다. */""}
        <div class="vhl-lbl" style="margin-top:0">올릴 글 종류</div>
        <div class="vhl-chips">${kinds}</div>
        ${state.kind === "shopping"
          ? shoppingLink()
          : `<div class="vhl-note">지금은 <b>📷 일상글</b>입니다 — 링크·공정위 문구·사진은 <b>🛒 쇼핑글</b>에서만 붙습니다.
               위에서 <b>쇼핑글</b>을 고르면 바로 여기에 나옵니다.</div>`}
        ${/* 🛑 **게시는 사람이 누른다** (사장님 지시 2026-09-03:
              "바로 올리기 눌러서 바로 게시 하지말고 게시 직전까지만 가줘 /
               게시버튼은 사용자가 누르게 해줘 / 일상글 쇼핑글 둘다 / **검수는 해야지**").
             게시를 빼고 나니 [작성창에 넣기]와 [바로 올리기]가 하는 일이 완전히 같아졌다.
             같은 일을 하는 버튼 두 개는 «뭐가 다르지» 만 남기므로 **하나로 합쳤다.** */""}
        <button class="vhl-go" data-act="fill" ${made ? "" : "disabled"}>🚀 바로 게시</button>
        <div class="vhl-note">누르면 <b>글과 사진까지 다 넣어</b> 드립니다.
          <b>마지막 [게시] 만 직접</b> 눌러 주세요 — 눈으로 한 번 보시라고 일부러 남겨 둔 단계입니다.</div>
        ${/* 🖼 사진은 **쇼핑글에만** 있다.
              사장님 지시 2026-09-03: "일상글은 사진이 필요없어".
              일상글의 목적은 «사람이 굴리는 계정»을 보여 주는 것이라 글만으로 충분하고,
              여기에 사진 안내를 두면 «사진을 꼭 넣어야 하나» 하고 멈추게 된다. */""}
        ${state.kind === "shopping" ? mediaBox() : ""}
      </div>`)}

      <div class="vhl-msg" id="vhl-msg"></div>`;

    const fi = el.querySelector("#vhl-file");
    if (fi) fi.addEventListener("change", (e) => { addFiles(e.target.files); });

    /* 🖱 **끌어다 놓기.** dragover 에서 preventDefault 를 안 하면 브라우저가
         파일을 «열어» 버려서 페이지가 통째로 바뀐다 — 반드시 막는다. */
    const drop = el.querySelector(".vhl-drop");
    if (drop) {
      ["dragenter", "dragover"].forEach((ev) =>
        drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
      ["dragleave", "drop"].forEach((ev) =>
        drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
      drop.addEventListener("drop", (e) => addFiles(e.dataTransfer?.files));
    }

    const m = el.querySelector("textarea.vhl-out");
    if (m) {
      /* 📏 내용에 맞춰 칸을 늘린다 — 만든 글이 잘려 보이면 «이게 다인가?» 싶어진다.
           CSS 의 max-height 를 넘으면 그때만 이 칸 안에서 스크롤된다(패널은 안 밀린다). */
      const grow = () => {
        m.style.height = "auto";
        m.style.height = Math.min(m.scrollHeight + 2, 190) + "px";
      };
      m.addEventListener("input", (e) => { made = e.target.value; grow(); });
      grow();
    }
    /* ⚠️ 되돌리는 것은 **다 그린 뒤**여야 한다 — 높이가 정해지기 전에 넣으면 잘린다. */
    if (keepScroll) el.scrollTop = keepScroll;
    /* 그리고 난 뒤에 재야 정확하다 — 내용이 바뀌면 스크롤 여부도 바뀐다. */
    setTimeout(updateArrow, 30);
  }

  /* 🔗 **쿠팡 파트너스 링크 칸.**
       ⚠️ 여기서 잡아야 하는 실수가 하나 있다 — 사장님이 몇 달 헛수고한 자리다:
         쿠팡 **상품 페이지 주소**(coupang.com/vp/products/...)를 그대로 붙이면
         **수익이 한 푼도 안 잡힌다.** 파트너스에서 새로 만든 link.coupang.com 링크여야 한다.
         올리고 나서는 되돌릴 수 없으니 **넣는 순간** 알려 준다. */
  function linkWarn(u) {
    const s = String(u || "").trim();
    if (!s) return "";
    if (!/^https?:\/\//i.test(s)) return "⚠️ 주소가 아닙니다 — https:// 로 시작해야 합니다.";
    /* ⚠️ **상품 페이지 주소 경고는 쿠팡 파트너스일 때만** 뜻이 있다.
         네이버 쇼핑 커넥트를 골라 놓고 «link.coupang.com 을 넣으라» 고 하면
         맞는 링크를 넣고도 틀렸다고 말하게 된다. */
    if (state.prog === "coupang") {
      if (/link\.coupang\.com/i.test(s)) return "";                     // 파트너스 링크 — 정상
      if (/coupang\.com\/(vp|np)\//i.test(s))
        return "⚠️ 이건 <b>상품 페이지 주소</b>입니다. 이대로 올리면 <b>수익이 안 잡힙니다.</b> 파트너스에서 만든 <b>link.coupang.com</b> 링크를 넣어 주세요.";
    }
    return "";   // 다른 제휴 링크일 수도 있다 — 막지 않는다
  }

  /* 📜 **공정위 문구를 고르는 두 프로그램** (사장님 지시 2026-11-26).
       링크를 거는 곳이 쿠팡이냐 네이버냐에 따라 **표시 문구가 다르다.**
     ⚠️ 두 문구 모두 각 사가 요구하는 표준 문구다. **줄이거나 바꿔 쓰지 마라** —
       표현이 달라지면 표시를 안 한 것으로 볼 수 있다. */
  const PROGS = [
    { key: "coupang", label: "쿠팡 파트너스", ph: "https://link.coupang.com/a/...",
      disc: "이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다." },
    { key: "naver", label: "네이버 쇼핑 커넥트", ph: "https://naver.me/...",
      disc: "이 포스팅은 네이버 쇼핑 커넥트 활동의 일환으로, 판매 발생 시 수수료를 제공받습니다." },
  ];
  const prog = () => PROGS.find((p) => p.key === state.prog) || PROGS[0];

  function shoppingLink() {
    const w = linkWarn(state.link);
    const p = prog();
    return `
      <div class="vhl-lbl" style="margin-top:0">🔗 ${esc(p.label)} 링크</div>
      <input class="vhl-in" data-field="link" value="${esc(state.link)}"
             placeholder="${esc(p.ph)}">
      ${w ? `<div class="vhl-warn link">${w}</div>` : ""}
      <div class="vhl-lbl">공정위 문구 — 어느 프로그램으로 올리시나요</div>
      <div class="vhl-chips">
        ${PROGS.map((x) => `<button class="vhl-chip ${state.prog === x.key ? "on" : ""}"
          data-act="prog" data-v="${x.key}">${esc(x.label)}</button>`).join("")}
      </div>
      <div class="vhl-thread">
        <div class="vhl-th"><b>타래 1</b><span>본문만</span></div>
        <div class="vhl-th"><b>타래 2</b>
          <span>공정위 문구 <em>(맨 위 고정)</em>${state.linkHook.trim() ? "<br>그 밑에 한 줄" : ""}<br>그 밑에 링크${state.link.trim() ? "" : " — 비우면 안 만듭니다"}</span></div>
      </div>
      <div class="vhl-lbl">🪝 링크 앞에 붙일 한 줄
        <span style="font-weight:400;color:#8a93a6">(글 만들 때 같이 만들어집니다 · 고쳐도 됩니다)</span></div>
      <input class="vhl-in" data-field="linkHook" value="${esc(state.linkHook)}"
             placeholder="예: 궁금하다는 사람 많아서 밑에 걸어둘게">
      <div class="vhl-note">본문에는 링크를 안 넣습니다 — 저품질을 피하기 위해서입니다.</div>`;
  }

  /* 🖼 **사진·영상 담는 자리** (사장님 지시 2026-09-03: "이미지랑 동영상 올리는 버튼도
       있어야해 드래그로도 될수있게").
     ⚠️ 파일은 **메모리에만** 둔다. 저장소에 넣지 않는다 — 용량도 크고 남길 이유도 없다.
     ⚠️ 여기서 고른 것은 [작성창에 넣기] 때 타래1 에 붙는다. */
  let media = [];
  /** 원본을 받아 오는 중일 때의 진행 상황. 없으면 null. */
  let pulling = null;
  /** 🔄 제미나이로 다시 만드는 중인 사진 번호. 안 돌고 있으면 null. */
  let regenBusy = null;
  /** 🛍 상품 페이지를 읽어 «사진별 프롬프트» 를 만드는 중인가. */
  let promptBusy = false;

  /** 고른 파일을 담는다. 사진·영상만 받는다 — 다른 게 섞이면 작성창이 거부한다. */
  function addFiles(list) {
    const ok = [...(list || [])].filter((f) => /^(image|video)\//.test(f.type));
    const bad = [...(list || [])].length - ok.length;
    if (ok.length) {
      /* 🖼 **미리보기 주소를 만들어 붙여 둔다.** 파일 이름만 보여 주면
           «맞게 넣었나» 를 확인할 수가 없다(사장님 지적 2026-09-03).
         ⚠️ createObjectURL 은 쓰고 나서 **반드시 풀어야** 한다 — 안 풀면 메모리에 쌓인다.
           비우기·다시 담기 때 revoke 한다. */
      for (const f of ok) { try { f.__u = URL.createObjectURL(f); } catch { f.__u = ""; } }
      media = [...media, ...ok].slice(0, 10);   // 스레드 상한을 넘지 않게
    }
    paint();
    fillThumbs();
    if (bad) say(bad + "개는 사진·영상이 아니라 뺐습니다", "warn");
  }

  /** 담아 둔 것을 비운다 — 미리보기 주소도 같이 푼다. */
  function clearMedia() {
    for (const f of media) { try { if (f.__u) URL.revokeObjectURL(f.__u); } catch {} }
    media = [];
  }

  /**
   * 🎞 **동영상 파일에서 첫 프레임을 뽑아 그림으로 만든다.**
   *
   * 🐛 **2026-09-03 — 썸네일이 계속 안 나왔다.**
   *   처음엔 «원본 글의 포스터 주소»를 배경으로 깔았다. 그런데 그 주소가 늘 있는 게 아니고
   *   (재생 중이면 포스터 img 가 사라진다), 있어도 CDN 이 막으면 안 그려진다.
   *   → **주소에 기대지 않는다.** 파일은 이미 손에 있으니 거기서 직접 뽑는다.
   *     blob 이라 CORS 도 없고, 원본이든 사람이 넣은 것이든 똑같이 된다.
   *
   * ⚠️ `loadeddata` 만으로는 프레임이 안 그려지는 판이 있다 — **살짝 seek** 해야 나온다.
   * ⚠️ 못 뽑아도 **절대 던지지 않는다.** 썸네일은 편의지, 이것 때문에 담기가 실패하면 안 된다.
   */
  function videoThumb(file) {
    return new Promise((done) => {
      const url = URL.createObjectURL(file);
      const v = document.createElement("video");
      let finished = false;
      const finish = (data) => {
        if (finished) return;
        finished = true;
        try { URL.revokeObjectURL(url); } catch {}
        done(data || "");
      };

      const draw = () => {
        try {
          const w = v.videoWidth, h = v.videoHeight;
          if (!w || !h) return finish("");
          /* 미리보기는 100px 로 보인다 — 원본 크기로 저장하면 메모리만 먹는다. */
          const scale = Math.min(1, 240 / Math.max(w, h));
          const c = document.createElement("canvas");
          c.width = Math.round(w * scale); c.height = Math.round(h * scale);
          c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
          finish(c.toDataURL("image/jpeg", 0.72));
        } catch { finish(""); }
      };

      v.muted = true; v.playsInline = true; v.preload = "auto";
      v.addEventListener("loadeddata", () => {
        try { v.currentTime = Math.min(0.1, (v.duration || 1) / 2); } catch { draw(); }
      });
      v.addEventListener("seeked", draw);
      v.addEventListener("error", () => finish(""));
      setTimeout(() => finish(""), 6000);        // 안 열리는 파일에 매달리지 않는다
      v.src = url;
    });
  }

  /** 담긴 동영상들의 썸네일을 채운다. 하나씩 끝날 때마다 화면을 고친다. */
  async function fillThumbs() {
    for (const f of media) {
      if (!f.type.startsWith("video") || f.__thumb !== undefined) continue;
      f.__thumb = "";                            // 두 번 돌지 않게 먼저 표시
      const t = await videoThumb(f);
      if (t) { f.__thumb = t; paint(); }
    }
  }

  /**
   * 🖼 담긴 파일 하나의 미리보기.
   *
   * 사장님 지시 2026-09-03: "동영상 썸네일은 못보나 / **아예 본글처럼 똑같이**".
   *   동영상을 ▶ 한 글자로 보여 주면 «무엇이 담겼는지» 를 확인할 수가 없다 —
   *   이 자리의 유일한 목적이 그 확인이다.
   *
   * 어느 그림을 쓰나:
   *   ① 원본에서 받아 온 동영상 → **원본 글에 보이던 포스터** (제일 정확하다)
   *   ② 사람이 직접 넣은 동영상 → `<video>` 로 **첫 프레임**을 그린다
   *   ③ 사진 → 그 사진
   * ⚠️ ②는 소리가 나면 안 된다 — muted 를 빼지 마라.
   */
  function thumb(f) {
    const isVid = f.type.startsWith("video");
    if (!isVid) {
      return `<span class="vhl-orig-i" title="${esc(f.name)}"
                style="background-image:url('${esc(f.__u || "")}')"></span>`;
    }
    /* ① 파일에서 뽑은 첫 프레임(가장 확실) → ② 원본 글의 포스터 → ③ 아직 뽑는 중 */
    const pic = f.__thumb || f.__poster || "";
    return `<span class="vhl-orig-i has-poster ${pic ? "" : "loading"}" title="${esc(f.name)}"
              ${pic ? `style="background-image:url('${esc(pic)}')"` : ""}><i>▶</i></span>`;
  }

  /**
   * 💾 **담긴 사진·영상을 내 컴퓨터에 저장한다** (사장님 지시 2026-09-03).
   *
   * 왜 필요한가 — 원본을 «재생성해서» 쓰려면 그 원본을 손에 쥐고 있어야 한다.
   *   화면에서 보기만 해서는 다른 도구에 넣을 수가 없다.
   *
   * ⚠️ 미리보기용 주소(`__u`)를 여기서 쓰고 풀어 버리면 **썸네일이 깨진다.**
   *   저장용 주소를 따로 만들고 그것만 푼다.
   * ⚠️ 여러 개를 한꺼번에 쏘면 크롬이 뒤엣것을 «중복 다운로드» 로 막는다 — 사이를 띄운다.
   */
  async function download(list) {
    const files = (list || []).filter(Boolean);
    if (!files.length) return;
    for (const f of files) {
      const url = URL.createObjectURL(f);
      try {
        const a = document.createElement("a");
        a.href = url; a.download = f.name || "원본";
        document.body.appendChild(a);
        a.click();
        a.remove();
      } catch { /* 한 개가 실패해도 나머지는 간다 */ }
      /* 크롬이 실제로 읽어 갈 때까지 남겨 둔다 — 바로 풀면 빈 파일이 떨어진다. */
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch {} }, 20000);
      if (files.length > 1) await new Promise((r) => setTimeout(r, 350));
    }
    say(files.length + "개를 다운로드 폴더에 저장했습니다", "ok");
  }

  /* ───────────────── 🔄 제미나이로 사진 다시 만들기 (사장님 지시 2026-11-26) ─────────────────

     왜 필요한가 — 원본을 그대로 올리면 남의 사진이고, 직접 다시 찍을 수도 없다.
     그래서 **내가 넣은 사진 한 장**을 제미나이로 «같은 제품, 다른 후기 컷» 으로 다시 만들어
     그 자리에 바로 끼워 넣는다. 마지막 [게시] 는 여전히 사람이 누른다(검수).

     길: 패널 → (서비스 워커) → 제미나이 탭 → (서비스 워커) → 패널
       ⚠️ 콘텐트 스크립트끼리는 직접 말을 못 건다. 사진도 blob 은 못 넘기니 base64 로 간다. */

  /** 파일 → dataURL. 읽지 못하면 빈 글자. */
  const readAsDataUrl = (f) =>
    new Promise((res) => {
      try {
        const fr = new FileReader();
        fr.onload = () => res(String(fr.result || ""));
        fr.onerror = () => res("");
        fr.readAsDataURL(f);
      } catch { res(""); }
    });

  /** dataURL → File. 제미나이가 만든 그림을 «사진 자리» 에 다시 끼울 때 쓴다. */
  function dataUrlToFile(dataUrl, name) {
    try {
      const m = /^data:([^;]+);base64,([\s\S]*)$/.exec(String(dataUrl || ""));
      if (!m) return null;
      const bin = atob(m[2]);
      const buf = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      const type = m[1] || "image/png";
      const ext = (type.split("/")[1] || "png").replace("jpeg", "jpg");
      const base = String(name || "사진").replace(/\.[^.]+$/, "");
      return new File([buf], `${base}-다시만듬.${ext}`, { type });
    } catch { return null; }
  }

  async function regenPhoto(i) {
    const f = media[i];
    if (!f) return;
    if (!String(f.type || "").startsWith("image")) return say("사진만 다시 만들 수 있습니다", "warn");
    if (regenBusy !== null) return say("이미 한 장을 만들고 있습니다 — 끝난 뒤에 눌러 주세요", "warn");
    regenBusy = i;

    /* ⚠️ `window.open` 은 **클릭 처리 안에서, 기다리기 전에** 불러야 팝업 차단에 안 걸린다.
         그래서 «사진 읽기 → 맡기기» 보다 **먼저** 연다. 제미나이 쪽은 일감을 몇 초 동안 다시 물어본다. */
    /* ⚠️ 연 탭에만 표식을 붙인다 (#vhl=...). 전에 열어 둔 제미나이 탭이 남아 있으면
       그 탭이 일감을 먼저 채가서 엉뚱한 곳에서 돌다 실패하고, 새 탭은 «할 일 없음» 으로 끝난다
       — 화면에는 «창만 열린다» 로 보인다 (2026-11-26 사고). */
    const nonce = Math.random().toString(36).slice(2, 10);
    const url = HDK.regen.url + "#vhl=" + nonce;
    let opened = null;
    try { opened = window.open(url, "_blank"); } catch { opened = null; }
    if (!opened) {
      try { chrome.runtime.sendMessage({ type: "vh-regen-open", url }); } catch {}
    }

    say((i + 1) + "번 사진을 제미나이로 보내는 중…");
    const dataUrl = await readAsDataUrl(f);
    if (!dataUrl) { regenBusy = null; return say("사진을 읽지 못했습니다", "bad"); }

    const r = await new Promise((res) => {
      try {
        chrome.runtime.sendMessage(
          /* 🛍 이 사진에 프롬프트가 있으면 **그것을** 쓴다 — 상품과 사진이 매칭되게 (2026-11-28). */
          { type: "vh-regen-start", index: i, nonce, name: f.name, mime: f.type, dataUrl, prompt: (f.__prompt || "").trim() || HDK.regen.prompt },
          (x) => res(x || { ok: false, error: chrome.runtime.lastError?.message || "응답 없음" }));
      } catch (e) { res({ ok: false, error: e?.message || String(e) }); }
    });
    if (!r?.ok) { regenBusy = null; return say(r?.error || "제미나이로 보내지 못했습니다", "bad"); }
    say("제미나이 탭에서 사진을 넣고 보내는 중… 끝나면 이 사진이 바뀝니다 (창을 닫지 마세요)", "warn");
  }

  /** 제미나이가 만든 그림을 받아 그 자리 번호를 바꿔 치운다. */
  async function applyRegen(m) {
    const i = Number(m.index) || 0;
    regenBusy = null;
    const old = media[i];
    if (!old) return say("바꿀 자리를 찾지 못했습니다 — 사진을 다시 넣고 시도해 주세요", "bad");
    const file = dataUrlToFile(m.dataUrl, old.name);
    if (!file) return say("받은 그림을 열지 못했습니다", "bad");
    /* ⚠️ 예전 미리보기 주소는 반드시 풀어야 한다 — 안 풀면 누를 때마다 메모리에 쌓인다. */
    try { if (old.__u) URL.revokeObjectURL(old.__u); } catch {}
    file.__u = URL.createObjectURL(file);
    file.__regen = true;                       // 「다시 만든 것」 표시
    file.__prompt = old.__prompt || "";        // 프롬프트는 그 자리에 그대로 남긴다(다시 눌러도 같은 결)
    media[i] = file;
    paint(); fillThumbs();
    say((i + 1) + "번 사진을 다시 만든 것으로 바꿨습니다", "ok");
  }

  /* 제미나이 탭의 결과는 서비스 워커를 거쳐 여기로 온다. */
  try {
    chrome.runtime.onMessage.addListener((m) => {
      if (m?.type === "vh-regen-result") { applyRegen(m); return; }
      if (m?.type === "vh-regen-fail") { regenBusy = null; say(m.error || "제미나이에서 실패했습니다", "bad"); }
    });
  } catch { /* 확장 밖에서 열면 리스너가 없다 — 패널은 그래도 뜬다 */ }

  /* 🛍 **사진마다 프롬프트를 채운다** (사장님 지시 2026-11-28).
       링크로 거는 상품(쿠팡 파트너스 / 네이버 쇼핑 커넥트)의 상세설명·리뷰를 읽어,
       사진 한 장마다 «그 사진과 매칭되는» 프롬프트를 만들어 사진 아래에 적는다.
     ⚠️ 프롬프트는 **media[i].__prompt** 에 담는다(state 아님) — 순서를 바꿔도 그 사진을 따라간다.
     ⚠️ 사진이 없으면 부르지 않는다. 매칭할 사진이 없으면 «사진별» 이라는 말이 성립하지 않는다. */
  async function makeImagePrompts() {
    if (promptBusy) return;
    if (!state.link.trim())
      return say("4단계의 🔗 링크를 먼저 넣어 주세요 — 그 상품의 설명·리뷰를 읽어 프롬프트를 만듭니다", "bad");
    if (!media.length) return say("사진을 먼저 담아 주세요", "bad");
    if (!(await HDK.gemini.hasKey())) { keyOpen = true; paint(); return say("먼저 제미나이 키를 넣어 주세요 (무료입니다)", "bad"); }

    promptBusy = true; paint();
    say("상품명을 확인하는 중… (몇 초면 됩니다 — 이름을 못 얻어도 사진만으로 씁니다)");
    let r;
    try {
      r = await HDK.product.prompts({ url: state.link.trim(), images: media });
    } catch (err) {
      r = { ok: false, error: "상품 분석 중 문제가 생겼습니다: " + (err?.message || err) };
    }
    promptBusy = false;
    if (!r?.ok) { paint(); return say(r?.error || "프롬프트를 못 만들었습니다", "bad"); }

    r.prompts.forEach((p, i) => { if (media[i] && p) media[i].__prompt = p; });
    paint();
    const how =
      r.from === "tab" ? "열린 탭의 상품명" :
      r.from === "fetch" ? "상품 페이지의 상품명" : "상품명 없이 사진만으로";
    say(r.prompts.filter(Boolean).length + "장 프롬프트를 채웠습니다 (" + how + ") — 사진 아래에서 고쳐도 됩니다", "ok");
  }

  function mediaBox() {
    const n = media.length;
    const orig = (src && src.media) || [];

    /* 📥 **원본 사진·영상을 그대로 담아 온다** (사장님 지시 2026-09-03:
         "원본에 있는소스가 그대로 옮겨오게").
       ⚠️ 담아 준다고 «그대로 올려도 된다» 는 뜻이 아니다. 남의 사진·영상이다.
         받아 놓되 **재생성해서 쓰라**는 말은 계속 붙여 둔다 —
         이 둘을 헷갈리면 계정이 위험해진다. */
    const head = pulling
      ? `<div class="vhl-orig-h">📥 원본 <b>${pulling.total}개</b> 받아 오는 중…
           <b>${pulling.done}/${pulling.total}</b></div>`
      : orig.length
        ? `<div class="vhl-orig-h">원본에 붙어 있던 사진·영상 <b>${orig.length}개</b> — 그대로 담았습니다</div>`
        : "";

    const warn = orig.length ? `
      <div class="vhl-warn" style="margin:6px 0">
        ⚠️ <b>그대로 올리면 남의 사진입니다.</b> 확인용으로만 두시고,
        올릴 때는 <b>재생성한 것</b>으로 바꿔 주세요.
      </div>` : "";

    return head + warn + `
      <div class="vhl-drop ${n ? "has" : ""}" data-act="pick">
        ${n
          ? `<b>🖼 ${n}개 담김</b>
             <div class="vhl-mine">
               ${media.map((f, i) => `
                 <div class="vhl-mi ${f.__fromSource ? "src" : ""}">
                   ${thumb(f)}
                   <span class="vhl-no">${i + 1}</span>
                   ${f.__fromSource ? `<span class="vhl-tag" title="원본에서 그대로 가져온 것입니다">원본</span>` : ""}
                   <span class="vhl-mv">
                     <button data-act="mvup" data-i="${i}" ${i === 0 ? "disabled" : ""} title="앞으로">◀</button>
                     <button data-act="mvdn" data-i="${i}" ${i === n - 1 ? "disabled" : ""} title="뒤로">▶</button>
                     <button data-act="dl" data-i="${i}" title="내 컴퓨터에 저장">⬇</button>
                     <button data-act="regen" data-i="${i}" title="제미나이로 다시 만들기">🔄</button>
                     <button data-act="mvx" data-i="${i}" title="빼기">✕</button>
                   </span>
                   ${/* 🛍 **사진 한 장마다 자기 프롬프트.** 🔄 는 이 글을 쓴다.
                         상품 링크의 상세설명·리뷰에서 만들어 채운다 — 사진과 상품이 따로 놀지 않게. */""}
                   <textarea class="vhl-imgp" data-field="imgprompt" data-i="${i}" rows="3"
                     title="이 사진을 다시 만들 때 쓸 프롬프트 — [🛍 사진별 프롬프트] 로 채웁니다"
                     placeholder="🛍 사진별 프롬프트를 누르면 이 사진에 맞게 채워집니다">${esc(f.__prompt || "")}</textarea>
                 </div>`).join("")}
             </div>
             <div class="vhl-note">번호 순서대로 올라갑니다 · <b>1번이 대표 사진</b> · 🔄 는 <b>그 사진의 프롬프트</b>로 다시 만들기</div>
             <div class="vhl-row2">
               <button class="vhl-mini" data-act="imgprompts" ${promptBusy ? "disabled" : ""}
                       title="링크의 상품명만 빠르게 확인해 사진마다 프롬프트를 채웁니다 (상품명을 못 얻어도 사진만으로 씁니다)">🛍 ${promptBusy ? "상품 분석 중…" : "사진별 프롬프트"}</button>
             </div>
             <div class="vhl-row2">
               <button class="vhl-mini" data-act="dlall">⬇ 전부 저장</button>
               <button class="vhl-mini" data-act="mediaclear">전부 비우기</button>
             </div>`
          : pulling
            ? `<b>📥 받아 오는 중…</b>`
            : `<b>🖼 사진·영상 넣기</b>
               <div class="vhl-note">눌러서 고르거나 여기로 <b>끌어다 놓으세요</b></div>`}
      </div>
      <input type="file" id="vhl-file" accept="image/*,video/*" multiple hidden>`;
  }


  /** 아직 아래에 볼 게 남았을 때만 화살표를 보인다. */
  function updateArrow() {
    if (!el || !arrow) return;
    const left = el.scrollHeight - el.clientHeight - el.scrollTop;
    arrow.classList.toggle("show", left > 24);
  }

  const say = (t, kind = "") => {
    const box = el?.querySelector("#vhl-msg");
    if (box) {
      box.className = "vhl-msg " + kind;
      box.textContent = t;
      /* ⚠️ 이 줄은 패널 **맨 아래**에 있다. 경고·실패를 그냥 두면 스크롤 밖이라
           «아무 일도 안 일어났다» 로 읽힌다 — 그럴 때만 보이는 자리로 끈다. */
      if (kind === "bad" || kind === "warn") {
        try { box.scrollIntoView({ block: "nearest" }); } catch { /* 화면 이동이 막혀도 글은 남는다 */ }
      }
    }
    /* 화면에 고정된 띠에도 같이 띄운다 — 작성창이 화면을 덮어도 여기는 보인다. */
    if (!toastEl) return;
    toastEl.textContent = t || "";
    toastEl.className = t ? "show " + kind : "";
    clearTimeout(toastTimer);
    if (t) toastTimer = setTimeout(() => { toastEl.className = ""; }, kind === "bad" || kind === "warn" ? 15000 : 5000);
  };

  async function onClick(e) {
    /* 🛍 사진 아래 **프롬프트 칸**은 입력칸이다 — 그 안을 누를 때 파일 고르기가 열리면
         글자를 못 고친다(칸이 [사진 넣기] 영역 안에 있다). 맨 먼저 막는다. */
    if (e.target.closest("textarea.vhl-imgp")) return;
    const t = e.target.closest("[data-act]");
    if (!t) return;
    const act = t.dataset.act;

    if (act === "fold") { const n = Number(t.dataset.n); folded[n] = !folded[n]; paint(); return; }
    if (act === "keytoggle") { keyOpen = !keyOpen; paint(); return; }
    if (act === "keysave") return saveKey();
    if (act === "keyclear") {
      await HDK.gemini.clearKey(); keySaved = false; paint();
      return say("키를 지웠습니다");
    }
    if (act === "kind") {
      state.kind = t.dataset.v;
      /* ⚠️ 여기서 **비우지 않는다.** 원본을 받아 오는 데 시간이 걸리는데,
           일상글을 눌렀다가 쇼핑글로 돌아오면 받아 둔 것이 통째로 날아간다.
         대신 일상글일 때는 «붙이지 않는다»(putIntoComposer 참고). */
      paint();
      return;
    }
    if (act === "preset") { state.preset = t.dataset.v; paint(); return; }
    /* 📜 프로그램을 바꾸면 **링크 경고와 표준 문구가 같이** 바뀐다 — 다시 그리면 된다. */
    if (act === "prog") { state.prog = t.dataset.v; paint(); return; }
    if (act === "depth") { state.depth = t.dataset.v; paint(); return; }
    if (act === "clearsrc") {
      src = null; made = "";
      /* ⬅️ 원본을 버렸으면 접은 것도 되돌린다 — 다시 골라야 하는데 1단계가 접혀 있으면
           무엇부터 할지 안 보인다. */
      for (const k of Object.keys(folded)) delete folded[k];
      paint(); return;
    }
    if (act === "pick") { el.querySelector("#vhl-file")?.click(); return; }
    if (act === "mediaclear") { e.stopPropagation(); clearMedia(); paint(); return; }
    if (act === "dl") { e.stopPropagation(); return download([media[Number(t.dataset.i)]]); }
    if (act === "dlall") { e.stopPropagation(); return download(media); }
    /* 🔄 제미나이로 다시 만들기 — 이 자리에서 바로 시킨다 (사장님 지시 2026-11-26). */
    if (act === "regen") { e.stopPropagation(); return regenPhoto(Number(t.dataset.i)); }
    /* 🛍 상품 링크의 상세설명·리뷰 → 사진마다 프롬프트 (2026-11-28). */
    if (act === "imgprompts") { e.stopPropagation(); return makeImagePrompts(); }
    /* ⚠️ 이 버튼들은 [사진 고르기] 영역 안에 있다 — 전파를 막지 않으면
         누를 때마다 파일 고르기 창이 같이 열린다(2026-09-03). */
    if (act === "mvup" || act === "mvdn" || act === "mvx") {
      e.stopPropagation();
      const i = Number(t.dataset.i);
      if (act === "mvx") {
        const [gone] = media.splice(i, 1);
        try { if (gone?.__u) URL.revokeObjectURL(gone.__u); } catch {}
      } else {
        const j = act === "mvup" ? i - 1 : i + 1;
        if (j >= 0 && j < media.length) {
          const tmp = media[i]; media[i] = media[j]; media[j] = tmp;
        }
      }
      paint();
      return;
    }

    if (act === "byurl") {
      const url = el.querySelector('[data-field="url"]')?.value?.trim();
      if (!url) return say("주소를 넣어 주세요");
      say("가져오는 중…");
      const r = await HDK.scraperLite?.byUrl?.(url);
      if (!r?.ok) return say(r?.error || "그 주소에서 글을 못 읽었습니다", "bad");
      src = { ...r.item, text: cleanSource(r.item.text, r.item.author) };
      made = ""; paint(); say("");
      return;
    }

    if (act === "make") return make();
    if (act === "rehook") return rehook();
    /* 🐛 **2026-11-26 — 예상 못한 예외가 나면 아무 말도 없이 끝났다.**
         화면에는 그래서 «한 것이 없다» 로 보인다. 반드시 말하게 감싼다. */
    if (act === "fill") {
      try { return await putIntoComposer(); }
      catch (err) { return say("올리기 준비 중 문제가 생겼습니다: " + (err?.message || err), "bad"); }
    }
  }

  /** ⚠️ **저장 전에 실제로 한 번 불러 본다.** 형식만 보고 저장하면, 나중에 글을 만들려다
       그때서야 «키가 올바르지 않습니다» 를 만난다 — 그땐 이미 «고장났네» 로 판단한 뒤다. */
  /* 🔑 **키를 넣으면 저장한다 — 확인 때문에 막지 않는다** (사장님 지시 2026-09-04:
       "그냥 api를 넣으면 키저장되고 그거면 되").

     예전에는 «불러 보고 되면 저장» 이었다. 뜻은 좋았다 — 나중에 글을 만들다 실패하는 것보다
     그 자리에서 아는 게 나으니까. 그런데 **확인이 실패하면 저장 자체를 안 했다.**
     구글은 「이 키로 이 모델을 못 쓴다」 를 403 으로 주고 우리는 그걸
     「키가 올바르지 않습니다」 로 보여 준다 — 키는 멀쩡한데 **키 넣는 자리에서 막혀
     시작조차 못 하게 된다.**

   → **저장을 먼저 한다.** 확인은 그대로 하되 «알려 주는 일» 만 한다.
     되면 «이제 글을 만들 수 있어요», 안 되면 «저장은 했고, 확인은 못 했다» 고 말한다.
   ⚠️ 확인 결과를 **숨기지 않는다.** 키가 진짜 틀렸으면 그것도 말해 줘야
     나중에 «왜 글이 안 만들어지지» 로 헤매지 않는다. */
  async function saveKey() {
    const box = el.querySelector('[data-field="apikey"]');
    const k = (box?.value || "").trim();
    if (!k) return say("키를 붙여넣어 주세요", "bad");

    await HDK.gemini.saveKey(k);      // ← 무엇보다 먼저. 넣었으면 저장된다.
    keySaved = true; keyOpen = false; paint();
    say("키를 저장했습니다. 확인하는 중…");

    const r = await HDK.gemini.test(k);
    if (r?.ok) return say("키를 저장했습니다. 이제 글을 만들 수 있어요.", "ok");
    if (r?.quota) return say("키를 저장했습니다. 지금은 무료 한도를 넘었으니 잠시 뒤에 써 주세요.", "ok");
    /* 확인에 실패해도 **키는 저장돼 있다.** 그 사실을 먼저 말하고, 이유를 덧붙인다. */
    say("키를 저장했습니다. 다만 확인이 안 됐습니다 — " + (r?.error || "이유를 모릅니다")
      + " (그대로 한번 만들어 보셔도 됩니다)", "bad");
  }

  /* 🧹 **화면에 보이는 글과 올라가는 글을 «똑같이» 만든다** (사장님 지시 2026-09-03).
       모델이 내주는 글에는 눈에 안 보이는 차이가 섞인다 — 윈도우 줄바꿈(\r\n),
       줄 끝 공백, 빈 줄 세 개. 여기서 한 번 다듬어 두면
       패널의 글 = 작성창의 글 = 올라간 글 이 된다.
     ⚠️ 여기서 «줄을 합치지» 마라. 줄바꿈은 스레드에서 가독성 그 자체다. */
  function tidy(s) {
    return String(s || "")
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map((l) => l.replace(/[ \t]+$/, ""))
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")     // 빈 줄은 하나까지
      .trim();
  }

  async function make() {
    if (busy || !src?.text) return;
    /* 🔑 키가 없으면 **여기서 멈추고 어디서 받는지 알려 준다.**
         「키가 없습니다」만 띄우면 사용자는 무엇을 해야 할지 모른다. */
    if (!(await HDK.gemini.hasKey())) {
      /* 말만 하고 끝내지 않는다 — **넣는 자리를 바로 열어 준다.** */
      keyOpen = true; paint();
      say("먼저 제미나이 키를 넣어 주세요 (무료입니다)", "bad");
      return;
    }
    busy = true; paint();
    const prompt = HDK.styles.build({
      source: src.text, kind: state.kind, preset: state.preset,
      extra: state.extra, depth: state.depth,
    });
    const r = await HDK.gemini.ask(prompt);
    busy = false;
    if (!r?.ok) { paint(); return say(r?.error || "못 만들었습니다", "bad"); }
    /* 모델이 따옴표로 감싸 주는 일이 잦다 — 그대로 올리면 이상해 보인다. */
    const raw = String(r.text || "").replace(/^["'`\s]+|["'`\s]+$/g, "");
    /* 🔗 쇼핑글이면 «링크 앞 한 줄» 이 같이 온다. 갈라서 둘 다 채운다.
         ⚠️ 구분줄이 없으면 **전부 본문**으로 본다 — 글을 잃는 것이 최악이다. */
    const cut = HDK.styles.splitLinkLine(raw);
    made = tidy(cut.body);
    /* ➡️ 글이 나왔으면 1·2단계는 접고 4단계(올리기)를 편다 — 다 고른 칸이 화면을 차지할
         이유가 없다. 3단계는 펼쳐 둔다: 여기서 글을 눈으로 보고 손보는 자리다. */
    stepGo([1, 2], [3, 4]);
    if (state.kind === "shopping" && cut.line) state.linkHook = cut.line;
    paint(); say("");
  }

  /* 🪝 **첫 줄만 새로 뽑는다.** 본문은 건드리지 않는다.
       (수강생 요청 2026-09-03: "외국글 벤치마킹하면 본문글이 후킹없이 나와서요")
     ⚠️ 실패하면 **원래 글을 그대로 둔다.** 훅 하나 바꾸려다 본문을 잃으면 최악이다. */
  async function rehook() {
    if (busy || !made) return;
    if (!(await HDK.gemini.hasKey())) { keyOpen = true; paint(); return say("먼저 제미나이 키를 넣어 주세요 (무료입니다)", "bad"); }
    busy = true; paint(); say("첫 줄을 새로 뽑는 중…");
    const r = await HDK.gemini.ask(HDK.styles.rehook({ made, source: src?.text || "" }));
    busy = false;
    if (!r?.ok) { paint(); return say(r?.error || "훅을 못 만들었습니다 — 글은 그대로입니다", "bad"); }
    const line = tidy(String(r.text || "")).split("\n").map((x) => x.trim()).filter(Boolean)[0] || "";
    if (!line) { paint(); return say("훅을 못 만들었습니다 — 글은 그대로입니다", "bad"); }
    /* 첫 줄만 갈아 끼운다. 본문의 줄바꿈·빈 줄은 한 글자도 안 건드린다. */
    const lines = made.split("\n");
    lines[0] = line.replace(/^["'`\s]+|["'`\s]+$/g, "");
    made = lines.join("\n");
    paint(); say("");
  }

  /* 📜 **공정위 문구는 «타래2 맨 위» 고정**.
       링크가 들어가는 글에 표시가 있어야 한다 — 빼먹으면 법을 어기는 것이고 되돌릴 수 없다.
     ⚠️ **타래2 첫 줄**이고 그 밑이 링크다(사장님 정정 2026-09-03).
       두 곳에 넣지 않는다 — 같은 문구가 두 번 나오면 지저분하고,
       본문(타래1)은 파는 말 없이 깨끗해야 도달이 산다. */
  /* ⚠️ 고른 프로그램의 표준 문구를 그대로 쓴다 (PROGS). **줄이거나 바꿔 쓰지 마라** —
     표현이 달라지면 표시를 안 한 것으로 볼 수 있다. */
  const disclosure = () => prog().disc;

  /**
   * 만든 글을 스레드 작성창에 넣는다. **게시 직전까지만 간다.**
   *
   * ⚠️ 여기에 자동 게시를 되살리지 마라(사장님 지시 2026-09-03, 일상글·쇼핑글 둘 다).
   *   마지막 [게시] 를 사람이 누르는 것이 **검수** 다 —
   *   글이 이상하든 사진이 덜 붙었든 링크가 틀렸든, 눌리기 전이면 고칠 수 있다.
   */
  async function putIntoComposer() {
    if (!made.trim()) return;
    say("작성창을 여는 중…");
    const o = await HDK.composer.openComposer();
    if (!o.ok) return say(o.error, "bad");
    /* ⚠️ 작성창이 겹쳐 떠 있으면 **어느 창에 넣었는지** 사람이 헷갈린다. 미리 알린다. */
    if (o.many) say("⚠️ 작성창이 여러 개 떠 있습니다 — [취소] 로 하나만 남기는 게 좋습니다", "warn");

    const boxes = HDK.composer.editables();
    /* ⚠️ **칸을 못 찾았으면 아무 데도 쓰지 않는다.** 화면 전체에서 찾은 칸이
         남의 글 «답글칸» 일 수 있다 — 빈 작성창보다 엉뚱한 곳에 쓴 글이 훨씬 나쁘다.
         (2026-11-26: 여기서 조용히 끝나 검은 작성창만 남던 증상) */
    /* 🔎 어디까지 갔는지 콘솔에 남긴다 — 화면에 안 보이는 고장을 찾을 때 이 줄이 답이 된다.
         (글 내용은 안 남긴다. 길이만 센다) */
    console.log("[바이럴훅] 작성창", o.already ? "이미 열려 있음" : "열림", "· 보이는 글칸", boxes.length, "· 글자수", made.length);
    if (!boxes.length)
      return say("작성창은 열렸는데 글 넣는 칸을 못 찾았습니다 — 스레드 화면에서 직접 확인해 주세요", "bad");
    /* 타래1 = **본문만.** 파는 말도 링크도 안 들어간다 — 그래야 도달이 산다. */
    const isShop = state.kind === "shopping" && !!state.link.trim();
    /* 사람이 칸에서 손댄 뒤일 수도 있다 — **넣기 직전에 한 번 더** 다듬어
         화면에 보이는 모양 그대로 박히게 한다. */
    const t1 = await HDK.composer.typeInto(boxes[0], tidy(made));
    console.log("[바이럴훅] 글 넣기 결과", t1);
    if (!t1.ok) return say(t1.error, "bad");
    /* ⚠️ 줄바꿈이 죽으면 **한 덩어리 글**이 올라간다 — 스레드에서 제일 안 읽히는 모양이다.
         글은 이미 들어갔으니 막지는 않되, 게시 전에 알려서 손볼 기회를 준다. */
    if (t1.flatten) say("⚠️ 줄바꿈이 안 들어갔습니다 — 게시 전에 작성창에서 줄을 나눠 주세요", "warn");

    /* 🖼 담아 둔 사진·영상을 **타래1** 에 붙인다(체인을 만들기 전에 — 나중에 하면
         마지막 칸에 붙는다). 실패해도 글은 살린다. */
    /* ⚠️ **일상글에는 안 붙인다** (사장님 지시: "일상글은 사진이 필요없어").
         담아 둔 것이 남아 있어도 여기서 막는다 — 화면에 안 보이는 것이 올라가면 안 된다. */
    if (state.kind === "shopping" && media.length) {
      say("사진을 올리는 중…");
      const mm = await HDK.composer.addMedia(media);
      if (!mm.ok) say("사진을 못 붙였습니다 — 직접 넣어 주세요: " + mm.error, "warn");
    }

    /* 타래2 = **공정위 문구(맨 위) + 그 밑에 링크.**
       ⚠️ 순서를 바꾸지 마라 — 표시가 링크 아래로 내려가면 «표시를 안 했다» 로 볼 수 있다. */
    if (isShop) {
      /* ⚠️ **공정위 문구가 맨 위**, 그 아래 한 줄, 그 아래 링크.
           순서를 바꾸지 마라 — 표시가 링크 아래로 내려가면 «표시를 안 했다» 로 볼 수 있다. */
      /* ⚠️ 한 줄을 **비웠을 때는 예전과 한 글자도 달라지면 안 된다.**
           빈 문자열을 그냥 끼우면 빈 줄이 하나 더 생긴다(2026-09-03 시험에서 잡음). */
      const hook = state.linkHook.trim();
      const parts = [disclosure(), ""];
      if (hook) parts.push(hook, "");
      parts.push(state.link.trim());
      const second = parts.join("\n");
      const c = await HDK.composer.addChain(second);
      if (!c.ok) say("타래2(문구+링크)를 못 넣었습니다 — 직접 넣어 주세요: " + c.error, "warn");
    }

    /* ✅ **누르지는 않고, 누를 수 있는 상태인지만** 봐 준다.
         사진 업로드가 안 끝났으면 스레드가 [게시] 를 잠가 두는데,
         그걸 모르고 «다 됐구나» 하면 사람이 잠긴 버튼 앞에서 헤맨다. */
    const ready = await HDK.composer.readyToPost();
    if (!ready.ok) return say("넣었습니다. 다만 " + ready.error, "warn");

    /* ⚠️ 사진 이야기는 **이 순간**에 다시 해야 한다 — 패널 위쪽 안내는
         이 시점에 이미 눈에서 벗어나 있다(2026-09-03). */
    say(state.kind === "shopping"
      ? "준비됐습니다. 사진은 원본 그대로 쓰지 마시고, 글·사진·링크를 확인한 뒤 [게시] 를 눌러 주세요."
      : "준비됐습니다. 글을 확인하신 뒤 [게시] 를 눌러 주세요.", "ok");
  }

  /* 🧹 **원문에서 화면 부속을 한 번 더 털어낸다** (2026-09-03).
       content.js 가 줄 단위로 거르는데, 스레드는 «아이디 16시간 본문…» 처럼
       **한 줄에 붙여** 내보내는 경우가 있어 거기서 안 걸린다.
       그리고 주소로 가져온 글(og:description)에도 아이디가 앞에 붙는다.
     → 들어오는 입구 한 곳에서 다시 턴다. 여기서 못 털면 그게 그대로 소재가 된다. */
  /* ⚠️ 정규식을 **아이디로 만들어 쓰지 않는다.** 아이디에 `.` `_` 같은 글자가 섞이면
       패턴이 깨진다(2026-09-03 실제로 깨졌다). 낱말 단위로 잘라 내는 편이 안전하다. */
  const TIME_TOKEN = /^\d+\s*(초|분|시간|일|주|개월|년)$/;

  function cleanSource(text, author) {
    const au = String(author || "").trim().toLowerCase();
    const isHandle = (w) => au && w.toLowerCase().replace(/^@/, "") === au;

    const lines = String(text || "").split("\n").map((line) => {
      const w = line.trim().split(/\s+/).filter(Boolean);
      if (!w.length) return "";

      /* ⚠️ **시각 표시를 함부로 지우면 본문이 다친다.**
           «3일 동안 써봤는데» 의 «3일» 은 본문이다(2026-09-03 검사에서 잡혔다).
         → 지우는 경우를 둘로 좁힌다:
             ① 아이디 바로 뒤에 붙은 시각  (예: «아이디 16시간 본문…»)
             ② 줄 전체가 시각뿐일 때        (예: «16시간» 만 있는 줄) */
      if (w.every((x) => TIME_TOKEN.test(x))) return "";      // ②

      let i = 0, droppedHandle = false;
      while (i < w.length) {
        if (isHandle(w[i])) { i++; droppedHandle = true; continue; }
        if (droppedHandle && TIME_TOKEN.test(w[i])) { i++; continue; }   // ①
        break;
      }
      return w.slice(i).join(" ");
    });

    return lines.filter((l) => l.trim()).join("\n").trim();
  }

  /** 피드 배지가 «수집» 을 눌렀을 때 부른다. */
  function useSource(item) {
    build();
    src = { ...item, text: cleanSource(item.text, item.author) };
    made = ""; clearMedia(); paint(); say("");
    /* 📥 **원본에 붙어 있던 사진·영상을 그대로 담아 온다** (사장님 지시 2026-09-03:
         "원본에 있는소스가 그대로 옮겨오게").
       ⚠️ 기다리게 하지 않는다 — 글을 만드는 동안 뒤에서 받아 온다. */
    pullOriginals(item.media || []);
  }

  /**
   * 원본 미디어를 내려받아 «내가 넣은 사진» 자리에 채운다.
   *
   * ⚠️ 여기서 담는 것은 **남의 사진·영상**이다. 그대로 올리면 저작권 문제가 될 수 있어서
   *   화면에서는 계속 «재생성해서 쓰라» 고 말한다. 담아 주는 것과 그래도 된다는 말은 다르다.
   * ⚠️ 하나가 실패해도 나머지는 담는다 — 전부 아니면 전무가 되면 쓸모가 없다.
   */
  async function pullOriginals(list) {
    const want = list.slice(0, 10);
    if (!want.length) return;
    pulling = { done: 0, total: want.length, failed: 0 };
    paint();

    for (const m of want) {
      const r = await new Promise((res) => {
        try {
          chrome.runtime.sendMessage({ type: "vh-media", url: m.url, kind: m.type }, (x) =>
            res(x || { ok: false, error: chrome.runtime.lastError?.message || "응답 없음" }));
        } catch (e) { res({ ok: false, error: e?.message || String(e) }); }
      });
      pulling.done += 1;
      if (r?.ok) {
        try {
          const bin = atob(r.b64);
          const buf = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
          const ext = (r.mime.split("/")[1] || "bin").split(";")[0];
          const f = new File([buf], `원본${pulling.done}.${ext}`, { type: r.mime });
          f.__u = URL.createObjectURL(f);
          f.__fromSource = true;                 // 원본에서 온 것 — 화면에서 표시해 준다
          /* 🖼 동영상은 «원본 글에 보이던 그 그림»(포스터)을 미리보기로 쓴다.
               ▶ 한 글자만 보여 주면 무엇이 담겼는지 알 수가 없다. */
          f.__poster = m.poster || "";
          media = [...media, f].slice(0, 10);
          fillThumbs();
        } catch { pulling.failed += 1; }
      } else {
        pulling.failed += 1;
      }
      paint();
    }

    const n = pulling.failed;
    pulling = null;
    paint();
    if (n) say(n + "개는 못 받았습니다 — 직접 넣어 주세요", "warn");
  }

  HDK.panel = { build, useSource };
})();
