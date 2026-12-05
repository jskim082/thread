// src/composer.js — ✍️ **확장이 스레드 작성창에 글을 넣고 올린다.**
//
// 사장님 지시 2026-09-03: "앱안쓰고도 웹에서 바로 확장통해서 글써지게 / 계정에 올라가게"
//   경쟁사(하입덕)도 앱 없이 확장에서 바로 올린다. 같은 자리에서 겨룬다.
//
// ⚠️ **여기는 되돌릴 수 없는 동작을 다룬다.** 잘못 올라간 글은 지워도 이미 나간 것이다.
//   그래서 이 파일의 규칙은 하나다 — **확인하지 못하면 누르지 않는다.**
//
// ⚠️ 스레드 작성창은 리액트 기반이라 `el.textContent = "..."` 로는 **안 들어간다.**
//   화면에는 글자가 보이는데 리액트 상태는 비어 있어서, [게시] 를 누르면 **빈 글**이 올라간다.
//   → 반드시 포커스한 뒤 `execCommand("insertText")` 로 «사람이 친 것처럼» 넣는다.
//
// ⚠️ 셀렉터는 스레드가 바꾼다. 한 곳(SEL)에 모아 두고, **글자(라벨)로 찾는 것을 우선**한다 —
//   클래스 이름보다 오래 간다.
(function () {
  "use strict";
  const HDK = (window.HDK = window.HDK || {});

  const SEL = {
    /* ⚠️ 2026-11-26 — 스레드가 편집칸을 `plaintext-only` 로 내주는 판이 있다.
         `contenteditable="true"` 만 찾으면 **작성창은 열렸는데(검은 화면) 칸을 못 찾아**
         아무 일도 안 일어난 것처럼 보인다.
       ⚠️ 여기를 좁히지 마라. 후보를 넓게 두고 «보이는가» 로 거르는 편이 안전하다. */
    editable: '[contenteditable="true"], [contenteditable="plaintext-only"], div[contenteditable=""]',
    // 피드 맨 위의 «새로운 소식이 있나요?» 줄 — 누르면 작성창이 열린다
    inlineTrigger: '[role="button"], [role="textbox"]',
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /** 화면에 실제로 보이는 것만 — 숨은 요소를 잡으면 «넣었는데 아무 일도 없다» 가 된다. */
  /** 칸 안의 내용을 전부 고른다 — 비우기 전에 반드시 거쳐야 하는 단계. */
  function selectAll(box) {
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(box);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function visible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const s = getComputedStyle(el);
    return s.visibility !== "hidden" && s.display !== "none" && s.opacity !== "0";
  }

  /** 라벨 글자로 버튼을 찾는다. 클래스는 자주 바뀌지만 «게시» 는 잘 안 바뀐다. */
  function findByText(words, root = document) {
    const want = Array.isArray(words) ? words : [words];
    const nodes = root.querySelectorAll('div[role="button"], button, [role="menuitem"]');
    for (const el of nodes) {
      if (!visible(el)) continue;
      const t = (el.innerText || el.textContent || "").trim();
      if (!t || t.length > 20) continue;          // 긴 것은 버튼이 아니다
      if (want.some((w) => t === w || t.startsWith(w))) return el;
    }
    return null;
  }

  /**
   * 아이콘 버튼을 찾는다 — **`svg` 안의 `title`** 로.
   *
   * 🔬 2026-09-03 실측: 스레드 왼쪽 사이드바의 «새로운 스레드» 버튼은
   *   글자도 `aria-label` 도 없고 `<svg><title>새로운 스레드</title></svg>` 뿐이다.
   *   그래서 글자로 찾는 `findByText` 로는 절대 안 잡힌다.
   */
  function findBySvgTitle(words, root = document) {
    const want = Array.isArray(words) ? words : [words];
    for (const el of root.querySelectorAll('div[role="button"], button')) {
      const t = (el.querySelector("svg title")?.textContent || "").trim();
      if (t && want.some((w) => t === w || t.startsWith(w))) return el;
    }
    return null;
  }

  /** 조건이 참이 될 때까지 기다린다(최대 ms). 못 기다리면 null 을 준다 — 예외를 던지지 않는다. */
  async function waitFor(fn, ms = 8000, step = 120) {
    const t0 = Date.now();
    for (;;) {
      try { const v = fn(); if (v) return v; } catch { /* 아직 없다 */ }
      if (Date.now() - t0 > ms) return null;
      await sleep(step);
    }
  }

  /**
   * 지금 열려 있는 작성칸들(체인이면 여러 개). 보이는 것만.
   *
   * 🐛 **2026-09-03 — 여기가 «작성창은 열렸는데 글이 안 들어간» 원인이었다.**
   *   화면에는 편집칸이 여러 개 있다: 피드 맨 위의 «새로운 소식이 있나요?» 줄,
   *   글마다 붙은 답글 칸, 그리고 방금 연 **모달**. 그냥 첫 번째를 잡으면
   *   **뒤에 있는 엉뚱한 칸**에 글을 넣고, 모달은 빈 채로 남는다.
   * → 모달(dialog)이 떠 있으면 **그 안의 칸만** 본다.
   */
  /** 지금 화면에 떠 있는 모달들. 열림 판정과 «두 개 떴나» 판정을 **같은 잣대**로 쓴다. */
  /** [게시] 버튼 — 글자가 **딱** «게시»/«Post» 인 것만.
   *  🐛 2026-10-24: 새 작성창엔 «게시물 옵션» 버튼이 [게시] 보다 앞에 있다. findByText 는 «로 시작» 도 받으므로
   *  그대로 쓰면 [게시] 대신 옵션 메뉴를 집는다. */
  function findPostButton(root = document) {
    for (const el of root.querySelectorAll('div[role="button"], button')) {
      if (!visible(el)) continue;
      const t = (el.innerText || el.textContent || "").trim();
      if (t === "게시" || t === "Post") return el;
    }
    return null;
  }

  /* 🐛 **2026-10-24 — 작성창이 «팝업» 이 아니라 «오른쪽 아래에 붙는 창» 으로 바뀌었다** (로그인한 홈에서 실측).
       [만들기] 를 누르면 화면 오른쪽 아래에 «새로운 스레드» 창이 붙는데, 여기엔 role="dialog" 가 **없다.**
       그래서 창은 열렸는데도 «작성창이 안 열렸습니다» 가 떴다.
     → 편집칸의 이름표가 «새 게시물» 인 것만 작성창으로 친다. 거기서 위로 올라가 [게시] 버튼까지 품은
       가장 가까운 상자를 작성창으로 쓴다(사진 넣는 칸·[게시]·[스레드에 추가] 가 다 그 안에 있다).
     ⛔ «아무 편집칸» 으로 넓히지 마라 — 글 상세 페이지의 답글 칸을 잡으면 남의 글에 답글이 달린다.
        답글 칸의 이름표는 «새 게시물» 이 아니다. */
  const NEW_POST_LABEL = /새 게시물|new post|start a thread/i;
  function dockedComposer() {
    for (const ed of document.querySelectorAll(SEL.editable)) {
      if (!visible(ed) || !NEW_POST_LABEL.test(ed.getAttribute("aria-label") || "")) continue;
      let box = ed.parentElement;
      for (let i = 0; i < 16 && box; i++, box = box.parentElement) {
        if (findPostButton(box)) return box;
      }
    }
    return null;
  }

  function openDialogs() {
    const ds = [...document.querySelectorAll('[role="dialog"]')].filter(visible);
    if (ds.length) return ds;
    const docked = dockedComposer();
    return docked ? [docked] : [];
  }

  /* 🧠 **지금 쓰는 작성창을 기억한다** (2026-11-26).
       스레드는 판마다 role="dialog" 를 붙였다 뗐다 하고, 아래에 붙는 창(docked)의
       이름표도 바꾼다. «그때그때 다시 찾기» 만 하면 열린 창을 놓쳐서
       검은 작성창만 뜨고 아무 일도 안 일어난 것처럼 보인다.
     → 한 번 찾은 상자를 기억해 두고, 그 뒤 [스레드에 추가]·사진·[게시] 확인이
       **같은 창**을 보게 한다. 창이 닫히면 노드가 사라져 저절로 잊는다. */
  let composerRoot = null;

  /** 지금 포커스가 들어 있는 편집칸 — 작성창을 열면 포커스가 여기로 온다. */
  function activeEditor() {
    const a = document.activeElement;
    const ed = a && a.closest ? a.closest(SEL.editable) : null;
    return ed && visible(ed) ? ed : null;
  }

  /** 편집칸을 품은 «작성창 상자» — [게시] 버튼을 품은 가장 가까운 상자. */
  function rootOf(ed) {
    let box = ed.parentElement;
    for (let i = 0; i < 16 && box; i++, box = box.parentElement) {
      if (findPostButton(box)) return box;
    }
    return ed.parentElement || document.body;
  }

  function dialogTop() {
    /* 기억해 둔 창이 아직 화면에 살아 있고 편집칸을 품고 있으면 그것이 답이다. */
    if (composerRoot && composerRoot.isConnected) {
      const eds = [...composerRoot.querySelectorAll(SEL.editable)].filter(visible);
      if (eds.length) return composerRoot;
      composerRoot = null;
    }
    const ds = openDialogs();
    return ds.length ? ds[ds.length - 1] : null;   // 여러 겹이면 맨 위
  }

  function editables() {
    const dlg = dialogTop();
    const root = dlg || document;
    const found = [...root.querySelectorAll(SEL.editable)].filter(visible);
    if (found.length) return found;
    /* 모달 안에서 못 찾았으면 화면 전체에서 한 번 더 — 스레드가 dialog 역할을
       안 붙이는 판도 있다. 다만 이때는 **마지막 것**을 쓴다(나중에 열린 것이 위에 있다). */
    return [...document.querySelectorAll(SEL.editable)].filter(visible);
  }

  /**
   * 작성창을 연다.
   *
   * 🐛 **2026-09-03 — 작성창이 두 개 열렸다.**
   *   («작성창에 넣기» 로 하나 열어 둔 뒤 «바로 올리기» 를 누르면 그 위에 또 하나가 떴다.
   *    뒤 창에는 글이 들어 있고 앞 창은 비어 있어서, 어느 쪽이 올라갈지 알 수가 없다.)
   *
   *   원인: 「이미 열려 있나」 를 **`editables()` 개수**로 봤다. 그런데 `editables()` 는
   *   모달이 없으면 **화면 전체**를 뒤진다 — 즉 이 판정은 «모달이 떠 있나» 와 다른 질문이다.
   *   모달은 떠 있는데 그 안에서 편집칸을 못 찾은 순간 «안 열렸네» 로 읽고 또 열었다.
   *
   * → 열림 판정은 **모달이 떠 있나** 하나로만 한다. 질문과 잣대를 같게 맞춘다.
   */
  async function openComposer() {
    if (dialogTop()) return { ok: true, already: true, many: openDialogs().length > 1 };

    /* 🐛 **2026-09-03 — 글 상세 페이지에서 «작성창이 안 열렸습니다» 가 떴다.**
         상세 페이지에는 «새로운 소식이 있나요?» 줄이 **없다**(실측).
         그래서 폴백인 `[role="textbox"]` 로 넘어갔는데 —
         ⛔ **그 자리에 있는 textbox 는 «남의 글 답글 칸» 이다.**
            거기에 글을 넣으면 내 계정 글이 아니라 **남의 글에 달리는 답글**이 된다.
            게시를 사람이 누르게 해 뒀기에 사고가 안 났을 뿐, 설계가 위험했다.
       → 그 폴백을 **없앤다.** 대신 **어느 페이지에나 있는** 사이드바의
         «새로운 스레드» 버튼을 쓴다(글자도 aria-label 도 없고 svg title 뿐이라
         글자로 찾는 방법으로는 안 잡혔다).
       ⚠️ 여기에 «아무 textbox나» 를 되살리지 마라. 남의 글에 답글이 달린다. */
    /* 🐛 **2026-09-03 — 프로필 페이지에서 또 «작성창을 여는 곳을 못 찾았습니다» 가 났다.**
         사이드바의 «새로운 스레드» 버튼이 DOM 에는 있는데 **크기가 0** 이라
         «보이는 것만» 거르는 조건에 걸려 탈락했다.
       → 실측해 보니 **숨어 있어도 누르면 정상으로 열린다.**
         그래서 이 버튼만은 «보이는가» 를 따지지 않는다.
       ⚠️ 아무 버튼에나 이 예외를 주면 안 된다. 이건 svg title 이
         «새로운 스레드» 하나로 딱 떨어지는 아이콘 버튼이라 헷갈릴 여지가 없다. */
    /* 🐛 **2026-10-24 — 수강생 제보: 마지막 게시에서 «작성창을 여는 곳을 못 찾았습니다».**
         스레드가 이름표를 바꿨다(로그인한 홈에서 실측):
           사이드바 아이콘 svg title  «새로운 스레드» → **«만들기»**
           피드 맨 위 줄            «새로운 소식이 있나요?» → **«새로운 소식을 공유해보세요.»**
           왼쪽 아래 검은 알약 버튼   **«새로운 스레드»** (글자 버튼으로 새로 생김)
         셋 다 div[role="button"] 이다. 옛 이름도 지우지 않는다 — 계정·지역마다 늦게 바뀐다. */
    const trigger =
      findBySvgTitle(["만들기", "새로운 스레드", "New thread", "Create"]) ||
      findByText(["새로운 스레드", "새로운 소식을 공유", "새로운 소식이 있나요?", "무슨 생각을 하고 계신가요?", "What's new?", "Start a thread"]);
    if (!trigger) return { ok: false, error: "작성창을 여는 곳을 못 찾았습니다 — 홈 피드에서 시도해 주세요" };

    /* 클릭 «전» 에 보이던 칸을 적어 둔다 — 새로 생긴 칸이 작성창이다.
         (배경의 답글 칸을 작성창으로 착각하지 않게 하는 잣대) */
    const before = editables();
    trigger.click();
    /* 세 가지 중 하나면 «열렸다» 로 본다 — 이름표·role 이 바뀌어도 여기서 걸린다.
         ① 클릭 뒤 **새로 생긴** 편집칸
         ② 모달/도킹된 작성창 안의 편집칸
         ③ **포커스가 옮겨 간** 편집칸 (작성창은 열리면서 포커스를 가져간다) */
    const ed = await waitFor(() => {
      const fresh = editables().find((x) => !before.includes(x));
      if (fresh) return fresh;
      const dlg = dialogTop();
      const inDlg = dlg ? [...dlg.querySelectorAll(SEL.editable)].filter(visible) : [];
      if (inDlg.length) return inDlg[0];
      const act = activeEditor();
      return act && !before.includes(act) ? act : null;
    }, 6000);
    if (!ed) {
      /* 🔎 화면에 안 보이는 고장은 여기 숫자가 답한다 — 편집칸 몇 개, 모달 몇 개. */
      const seen = document.querySelectorAll(SEL.editable).length;
      console.log("[바이럴훅] 작성창 탐지 실패 — 편집칸", seen, "/ 모달", openDialogs().length);
      return { ok: false, error: "작성창은 열렸는데 글 넣는 칸을 못 찾았습니다 — 스레드 화면이 바뀐 것 같습니다(한 번 더 눌러 보세요)" };
    }
    composerRoot = rootOf(ed);
    return { ok: true, many: openDialogs().length > 1 };
  }

  /**
   * 작성칸 하나에 글을 넣는다.
   *
   * ⚠️ **넣고 나서 반드시 읽어 확인한다.** 리액트가 안 받아들이면 화면에만 보이고
   *   실제로는 비어 있다. 그 상태로 [게시] 를 누르면 빈 글이 나간다.
   */
  async function typeInto(box, text) {
    const t = String(text || "");
    if (!t.trim()) return { ok: false, error: "넣을 글이 비어 있습니다" };
    /* 🐛 **2026-11-26 — 칸을 못 찾아 box 가 비어 있으면 여기서 «조용히» 죽었다.**
         (`box.focus` 에서 난 예외가 위로 튀어 나가 아무 안내도 없이 끝났다)
         그래서 화면에는 빈 검은 작성창만 남고 «아무것도 안 나타난다» 가 됐다.
       ⚠️ 예외를 던지지 말고 **이유를 돌려준다** — 부르는 쪽이 화면에 띄운다. */
    if (!box) return { ok: false, error: "작성창의 글 칸을 찾지 못했습니다 — 스레드 화면에서 직접 확인해 주세요" };

    /* ⚠️ focus() 만으로는 부족한 편집기가 있다 — **한 번 눌러 준다.**
         리액트 편집기는 «사용자가 여기를 클릭했다» 를 받아야 입력을 받아들이는 경우가 있다.
         (2026-09-03: 작성창은 열렸는데 글이 안 들어가던 증상) */
    try { box.click(); } catch { /* 클릭이 막혀도 아래 focus 로 간다 */ }
    try { box.focus(); } catch { /* 포커스가 막혀도 아래에서 확인한다 */ }
    await sleep(120);

    /* 기존 내용을 비운다(다시 넣기를 눌렀을 때 앞 글이 남으면 **뒤에 이어 붙는다**).
       🐛 **2026-09-03 실측 — `execCommand("delete")` 는 스레드에서 안 지워진다.**
         두 번 넣으면 글이 두 배로 늘어나 있었다.
         전체를 고른 뒤 `beforeinput`(deleteContentBackward)을 쏘면 지워진다. */
    try {
      selectAll(box);
      box.dispatchEvent(new InputEvent("beforeinput", { inputType: "deleteContentBackward", bubbles: true, cancelable: true }));
      box.dispatchEvent(new InputEvent("input", { inputType: "deleteContentBackward", bubbles: true }));
    } catch { /* 비우기에 실패해도 아래에서 확인한다 */ }
    await sleep(120);

    /* 🐛 **2026-09-03 — 줄바꿈이 통째로 사라졌다.**
         `insertText` 에 여러 줄을 한 번에 넣으면 스레드 편집기가 `\n` 을 삼켜서
         **한 덩어리 글**이 됐다. 패널에는 줄이 나뉘어 있는데 올라간 글은 붙어 버렸다.
       → **한 줄씩 넣고, 줄 사이에 줄바꿈을 따로** 넣는다.
       ⚠️ 엔터 키를 쏘면 안 된다 — 스레드는 엔터로 **게시**될 수 있다.
         `insertLineBreak` 는 «줄만» 바꾼다. */
    const lines = t.split("\n");

    /* 🔬 **2026-09-03 스레드 실측 결과** (추측 아님 — 실제 작성창에서 재 봤다):
         · `execCommand("insertLineBreak")`  → 안 먹는다 (줄이 안 늘어남)
         · `execCommand("insertParagraph")`  → 안 먹는다
         · `beforeinput` 이벤트 직접 발사     → **먹는다**  ← 그래서 이걸 먼저 쓴다
       그래도 순서만 정해 두고 «정말 줄이 늘었나» 로 판정한다 —
       스레드가 또 바뀌면 다음 방법이 받아 준다.
       한 번 통한 방법은 **기억**해서 나머지 줄에 그대로 쓴다(매번 다 시도하면 줄이 겹친다). */
    let brWay = "";
    const linesIn = () => (box.innerText || "").split("\n").length;

    /* ⚠️ **재기 전에 반드시 기다려야 한다.** 리액트는 곧바로 화면을 안 고친다.
         쏘자마자 재면 «안 먹었네» 로 잘못 읽고 **다음 방법까지 쏴 버린다** —
         그러면 줄이 두 번 바뀌어 빈 줄이 두 배가 된다(2026-09-03에 실제로 그랬다). */
    async function tryBreak(way) {
      const before = linesIn();
      try {
        if (way === "cmd") document.execCommand("insertLineBreak");
        else if (way === "para") document.execCommand("insertParagraph");
        else {
          const type = way === "evtPara" ? "insertParagraph" : "insertLineBreak";
          box.dispatchEvent(new InputEvent("beforeinput", { inputType: type, bubbles: true, cancelable: true }));
          box.dispatchEvent(new InputEvent("input", { inputType: type, bubbles: true }));
        }
      } catch { return false; }
      await sleep(60);
      return linesIn() > before;                  // «정말 줄이 늘었나» 로만 판정한다
    }

    async function lineBreak() {
      if (brWay) return tryBreak(brWay);
      for (const way of ["evt", "evtPara", "cmd", "para"]) {
        if (await tryBreak(way)) { brWay = way; return true; }
      }
      return false;
    }

    function putText(s) {
      let ok = false;
      try { ok = document.execCommand("insertText", false, s); } catch { ok = false; }
      if (ok) return;
      try {
        box.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: s, bubbles: true, cancelable: true }));
        box.dispatchEvent(new InputEvent("input", { inputType: "insertText", data: s, bubbles: true }));
      } catch { /* 아래 확인에서 잡힌다 */ }
    }

    for (let i = 0; i < lines.length; i++) {
      if (i > 0) await lineBreak();
      if (lines[i]) putText(lines[i]);            // 빈 줄은 줄바꿈만으로 충분
    }

    /* ✅ 확인은 **첫 줄**로 한다. 편집기가 줄을 어떻게 담는지는 판마다 다르지만,
         첫 줄 글자는 반드시 들어가 있어야 한다.

       🐛 **2026-09-03 — 글은 멀쩡히 들어갔는데 «안 들어갔습니다» 가 떴다.**
         리액트가 다시 그리면서 `box` 가 **화면에서 떨어진 옛 노드**가 되면
         `box.innerText` 는 비어 보인다. 그래서 지금 화면에 있는 칸도 같이 본다.
       ⚠️ 한 번만 재고 판정하지 마라 — 편집기 반영이 한 박자 늦는다. */
    const firstLine = (lines.find((l) => l.trim()) || "").trim();
    const want = firstLine.replace(/\s+/g, " ").slice(0, 15);
    const readAll = () =>
      [box, ...editables()].map((n) => (n?.innerText || "").replace(/\s+/g, " ").trim());

    let landed = false;
    for (let i = 0; i < 8 && !landed; i++) {
      await sleep(120);
      landed = !!want && readAll().some((s) => s.includes(want));
    }
    if (!landed) {
      return { ok: false, error: "작성창에 글이 안 들어갔습니다 — 스레드 화면이 바뀐 것 같습니다" };
    }
    /* 줄바꿈이 살았는지도 본다 — 살아 있지 않으면 «붙은 글» 이 올라간다.
       막지는 않는다(글은 살려야 한다). 대신 사람에게 알린다. */
    const wantLines = lines.filter((l) => l.trim()).length;
    const gotLines = Math.max(
      ...[box, ...editables()].map(
        (n) => (n?.innerText || "").split("\n").filter((l) => l.trim()).length
      )
    );
    return { ok: true, flatten: wantLines > 2 && gotLines < 2 };
  }

  /**
   * 체인 두 번째 글(2/2)을 만든다 — 쇼핑글 링크가 여기 들어간다.
   *
   * 왜 첫 댓글이 아니라 체인인가: 본문과 **함께** 올라가서 링크가 빠질 여지가 적다.
   * (앱에서도 같은 판단을 했다 — threads-shopping-auto/src/post.js)
   */
  async function addChain(text) {
    const before = editables().length;
    /* ⚠️ 여기도 **모달 안에서만.** 배경에 남은 다른 창의 버튼을 누르면
         엉뚱한 글에 타래가 붙는다. */
    const dlg = dialogTop();
    const btn = findByText(["스레드에 추가", "Add to thread"], dlg || document);
    if (!btn) return { ok: false, error: "「스레드에 추가」 를 못 찾았습니다" };
    btn.click();
    const grown = await waitFor(() => (editables().length > before ? editables() : null), 5000);
    if (!grown) return { ok: false, error: "두 번째 칸이 안 생겼습니다" };
    return typeInto(grown[grown.length - 1], text);
  }

  /**
   * 🖼 **사진·영상을 작성창에 붙인다.**
   *
   * 어떻게 되나: 작성창 안의 `input[type=file]` 에 **DataTransfer 로 파일을 주입**하고
   *   change 를 쏜다. 사람이 파일 고르기로 넣은 것과 같은 길이 된다.
   *   (Google Flow 확장에서 같은 방식으로 이미 검증한 방법이다)
   *
   * ⚠️ **input 을 못 찾으면 아무것도 안 한다.** 근처에 다른 file input 이 있을 수 있어
   *   아무거나 잡으면 엉뚱한 곳에 파일이 들어간다 — 모달 안의 것만 쓴다.
   * ⚠️ 붙인 뒤 **올라갈 때까지 기다려야 한다.** 업로드 중에 [게시] 를 누르면
   *   쓰레드가 사진을 버린다(앱에서 겪은 문제 — post.js 의 waitUploadDone 주석 참고).
   */
  async function addMedia(files) {
    const list = [...(files || [])];
    if (!list.length) return { ok: true, added: 0 };

    const dlg = dialogTop() || document;
    const input = [...dlg.querySelectorAll('input[type="file"]')][0];
    if (!input) return { ok: false, error: "작성창에서 사진 넣는 자리를 못 찾았습니다 — 직접 넣어 주세요" };

    try {
      const dt = new DataTransfer();
      for (const f of list) dt.items.add(f);
      input.files = dt.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    } catch (e) {
      return { ok: false, error: "사진을 못 붙였습니다 — " + (e?.message || e) };
    }

    /* 미리보기가 뜰 때까지 잠깐 기다린다 — 바로 게시하면 사진이 빠진다. */
    await waitFor(() => (dlg.querySelector('img[src^="blob:"], video[src^="blob:"]') ? true : null), 8000);
    return { ok: true, added: list.length };
  }

  /**
   * 지금 작성창에 있는 것을 **올린다.**
   *
   * ⚠️ 이 함수는 **사람이 버튼을 눌렀을 때만** 불려야 한다. 자동으로 부르지 마라.
   * ⚠️ [게시] 를 찾지 못하면 **아무것도 하지 않고 알린다.** 비슷한 버튼을 눌러 보지 않는다 —
   *   작성창 근처에는 [취소]·[삭제] 도 있다.
   */
  /**
   * ✅ **게시 직전까지 왔는지 확인만 한다. 누르지는 않는다.**
   *
   * 사장님 지시 2026-09-03: "바로 올리기 눌러서 바로 게시 하지말고 게시 직전까지만 가줘 /
   * 게시버튼은 사용자가 누르게 해줘 / 일상글 쇼핑글 둘다 / **검수는 해야지**"
   *
   * 왜 이렇게 두는가 — 자동 게시는 **되돌릴 수 없는 단 하나의 동작**이다.
   *   글이 이상하게 나왔든, 사진이 덜 올라갔든, 링크를 잘못 넣었든
   *   눌리고 나면 끝이다. 사람이 한 번 보고 누르는 것이 안전장치이고,
   *   그 한 번이 «검수» 다. 여기서는 «지금 눌러도 되는 상태인지» 만 봐 준다.
   *
   * ⚠️ 여기에 `btn.click()` 을 되살리지 마라. 일부러 뺀 것이다.
   */
  async function readyToPost() {
    const dlg = dialogTop();
    if (!dlg) return { ok: false, error: "작성창이 안 보입니다" };
    const btn = findPostButton(dlg);
    if (!btn) return { ok: false, error: "[게시] 버튼을 못 찾았습니다 — 화면에서 직접 확인해 주세요" };
    /* 사진을 붙이는 중에는 스레드가 [게시] 를 잠가 둔다. 잠깐 기다려 보고 알려 준다. */
    const live = () => !(btn.getAttribute("aria-disabled") === "true" || btn.disabled);
    if (!live()) await waitFor(() => (live() ? true : null), 15000);
    return live()
      ? { ok: true }
      : { ok: false, error: "아직 [게시] 가 잠겨 있습니다 — 사진이 다 올라갔는지 보세요" };
  }

  HDK.composer = { openComposer, typeInto, addChain, addMedia, readyToPost, editables, findByText, findBySvgTitle };
})();
