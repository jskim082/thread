// popup.js — 제미나이 키를 받는 화면.
//
// ⚠️ **저장하기 전에 실제로 한 번 불러 본다.** 형식만 보고 저장하면,
//   나중에 글을 만들려다가 그때서야 «키가 올바르지 않습니다» 를 만난다.
//   그 시점엔 사용자가 이미 «이 확장 고장났네» 로 판단한 뒤다.
//
// ⚠️ 키를 화면에 다시 뿌리지 않는다(password 칸으로 두고, 저장돼 있으면 «저장됨» 만 표시).
//   팝업을 열어 둔 채 화면을 공유·녹화하는 일이 실제로 있다(사장님이 영상을 찍는다).

const $ = (id) => document.getElementById(id);
const KEY_STORE = "vhGeminiKey";
const MODEL_STORE = "vhGeminiModel";

/* 🔑 **모델은 고르지 않는다** (사장님 지시 2026-09-04: "api키 연결하면 그걸로 하는거야").
     이 화면은 «키가 진짜 되는지» 한 번 불러 보는 데만 모델이 필요하다.
   ⚠️ 여기에 목록을 두지 않는다 — 목록은 src/gemini.js 한 곳에만 있다.
     예전엔 두 곳에 베껴 두어서, 한쪽만 고치면 화면에는 있는데 안 도는 모델이 생겼다.
   ⚠️ 실제로 글을 쓸 때는 gemini.js 의 ask() 가 알아서 고르고, 죽었으면 다음 것으로 넘어간다. */
const MODEL = "gemini-3.5-flash-lite";

const say = (t, kind = "") => { $("msg").className = "msg " + kind; $("msg").textContent = t; };

function ask(key, model, prompt) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "vh-gemini", key, model, prompt }, (r) => {
      const le = chrome.runtime.lastError;
      resolve(le || !r ? { ok: false, error: le?.message || "확장이 응답하지 않았습니다" } : r);
    });
  });
}

async function init() {
  chrome.storage.local.get({ [KEY_STORE]: "" }, (v) => {
    if (v[KEY_STORE]) {
      /* 저장된 키를 되뿌리지 않는다 — 자리표시만 바꿔 «있다» 를 알린다. */
      $("key").placeholder = "저장돼 있습니다 — 바꾸려면 새 키를 붙여넣으세요";
      say("키가 저장돼 있습니다. 바로 쓰실 수 있어요.", "ok");
    }
  });


  /* 🔑 **넣으면 저장한다** (사장님 지시 2026-09-04: "그냥 api를 넣으면 키저장되고 그거면 되").
       확인은 하되 **저장을 막지 않는다** — 자세한 이유는 src/panel.js 의 saveKey 주석 참고.
     ⚠️ 패널(스레드 안 화면)과 **같은 규칙**이어야 한다. 한쪽만 막으면
       «어디서 넣었느냐» 에 따라 되고 안 되고가 갈린다. */
  $("save").addEventListener("click", async () => {
    const key = $("key").value.trim();
    if (!key) return say("키를 붙여넣어 주세요", "bad");
    if (key.length < 20) return say("키가 너무 짧습니다 — 전체를 복사했는지 확인해 주세요", "bad");

    $("save").disabled = true;
    /* 저장이 먼저다. 확인은 그다음. */
    await new Promise((r) => chrome.storage.local.set({ [KEY_STORE]: key }, r));
    $("key").value = "";
    $("key").placeholder = "저장돼 있습니다 — 바꾸려면 새 키를 붙여넣으세요";
    say("키를 저장했습니다. 확인하는 중…");

    /* 짧게 묻는다 — 확인 한 번에 무료 한도를 많이 쓰면 안 된다. */
    const r = await ask(key, MODEL, "OK 라고만 답해.");
    $("save").disabled = false;
    if (r.ok) return say("확인했습니다. 이제 스레드에서 글을 만들 수 있어요.", "ok");
    if (r.quota) return say("키를 저장했습니다. 지금은 무료 한도를 넘었으니 잠시 뒤에 써 주세요.", "ok");
    say("키를 저장했습니다. 다만 확인이 안 됐습니다 — " + (r.error || "이유를 모릅니다")
      + " (그대로 한번 만들어 보셔도 됩니다)", "bad");
  });

  $("clear").addEventListener("click", () => {
    chrome.storage.local.set({ [KEY_STORE]: "" }, () => {
      $("key").value = "";
      $("key").placeholder = "AIza... 로 시작하는 키를 붙여넣으세요";
      say("지웠습니다.");
    });
  });
}

init();
