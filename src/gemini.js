// src/gemini.js — 🤖 **사용자 «본인» 제미나이 키로 글을 바꾼다.**
//
// 왜 이렇게 하나 (사장님 지시 2026-09-03: "확장만으로 제미나이 키 api연결해서
//   글바꿔서 간단하게 글올려보는 구조")
//   앱(클로드 CLI)을 깔아야만 글이 만들어지던 구조가 **설치 관문**이었다.
//   그 관문에서 «누구는 안 되고» 가 나온다. 확장만으로 완결되면 그 관문이 사라진다.
//
// 🔑 **키는 사용자 것이고, 이 컴퓨터를 안 떠난다.**
//   chrome.storage.local 에만 둔다(sync 아님 — sync 는 구글 계정으로 올라간다).
//   경쟁사(하입덕)는 쿠팡 키를 «암호화해서 자기 서버에 저장» 한다. 우리는 서버가 없다.
//
// ⚠️ **앱이 켜져 있으면 앱이 먼저다.** 앱은 클로드 구독으로 돌아 추가 요금이 0원이다
//   (threads-shopping-auto/CLAUDE.md 의 «글 쓰는 AI 는 구독 하나뿐» 규칙).
//   제미나이는 **앱이 없는 사람을 위한 길**이지, 그 규칙을 뒤집는 게 아니다.
//
// ⚠️ **무료 등급 모델만 기본값으로 둔다.** 넘치면 사용자에게 돈이 나간다 —
//   그건 위 규칙이 막으려던 바로 그 사고다. 비싼 모델을 기본값으로 두지 마라.
(function () {
  "use strict";
  const HDK = (window.HDK = window.HDK || {});

  const KEY_STORE = "vhGeminiKey";
  const MODEL_STORE = "vhGeminiModel";

  /* 🔑 **키만 넣으면 그걸로 돈다** (사장님 지시 2026-09-04: "api키 연결하면 그걸로 하는거야").
       그래서 이 목록은 **사람이 고르는 칸이 아니라 «차례로 시도할 순서»** 다.
       팝업의 고르는 칸은 없앴다 — 쓰는 사람이 모델 이름을 알 이유가 없다.

     ⚠️ **하나로 못 박지 않는다.** 모델 이름은 구글이 바꾸고, 바뀌면 그날로 전부 멈춘다.
       쓰는 사람은 «안 돼요» 밖에 말할 수 없다 — 그래서 404 가 오면 ask() 가
       **말없이 다음 것으로 넘어가고 그 선택을 저장한다.**
     (2026-09-03 확인: Flash-Lite 계열이 무료 등급에 있다. 경쟁사도 이 계열을 쓴다) */
  const MODELS = [
    { id: "gemini-3.5-flash-lite", label: "제미나이 3.5 Flash-Lite (빠름 · 무료)" },
    { id: "gemini-3.1-flash-lite", label: "제미나이 3.1 Flash-Lite (무료)" },
    /* 🛟 **마지막 보험.** 화면에는 안 나온다(고르는 칸을 없앴으니까).
         왜 남기나 — 3.x 가 무료 등급에서 되는지 **문서로 확인이 안 된다**(2026-09-04 확인 시도).
         만약 무료 키로 3.x 가 막히면 구글은 403 을 주고, 우리 화면에는
         「키가 올바르지 않습니다」 로 나온다 — **키는 멀쩡한데 키 탓으로 보인다.**
         2.5-flash 는 무료 등급에서 오래 검증된 이름이라 그 자리를 받쳐 준다. */
    { id: "gemini-2.5-flash", label: "제미나이 2.5 Flash (무료)" },
  ];
const DEFAULT_MODEL = MODELS[0].id;

  const get = (k, dflt) =>
    new Promise((r) => {
      try { chrome.storage.local.get({ [k]: dflt }, (v) => r(v[k])); }
      catch { r(dflt); }
    });
  const set = (k, v) =>
    new Promise((r) => {
      try { chrome.storage.local.set({ [k]: v }, () => r(true)); }
      catch { r(false); }
    });

  /** 키가 등록돼 있나 — 화면이 «키를 넣어 주세요» 를 그릴지 정하는 데 쓴다. */
  async function hasKey() { return !!(await get(KEY_STORE, "")); }

  /** 키를 저장한다. 앞뒤 공백은 붙여넣기에서 흔히 딸려 온다 — 잘라 낸다. */
  async function saveKey(raw) {
    const k = String(raw || "").trim();
    if (!k) return { ok: false, error: "키가 비어 있습니다" };
    /* 형식만 가볍게 본다. 진짜 유효한지는 **한 번 불러 봐야** 안다 —
       그래서 부르는 쪽에서 test() 로 확인하고 저장한다. */
    if (k.length < 20) return { ok: false, error: "키가 너무 짧습니다 — 다시 확인해 주세요" };
    await set(KEY_STORE, k);
    return { ok: true };
  }

  async function clearKey() { await set(KEY_STORE, ""); return { ok: true }; }

  /** 지금 쓸 모델.
   *  ⚠️ **저장된 값이 목록에 없으면 기본으로 되돌린다.** 예전에 고를 수 있던 모델을
   *    저장해 둔 사람이 있다 — 그대로 쓰면 그 사람만 영영 안 되고, 이유도 안 보인다. */
  async function getModel() {
    const saved = await get(MODEL_STORE, "");
    return MODELS.some((m) => m.id === saved) ? saved : DEFAULT_MODEL;
  }
  async function setModel(id) { await set(MODEL_STORE, id || DEFAULT_MODEL); return { ok: true }; }

  /**
   * 제미나이를 부른다.
   *
   * ⚠️ **여기서 fetch 하지 않는다.** 콘텐트 스크립트는 페이지(threads.com)의 CSP 를 타서
   *   외부 호출이 조용히 막힌다 — 에러도 안 나고 아무 일도 안 일어난다.
   *   background(서비스 워커)가 대신 부른다. 거기는 CSP 를 안 탄다.
   *
   * @returns {Promise<{ok:boolean, text?:string, error?:string}>}
   */
  /* 한 모델로 한 번 부른다. 폴백은 ask() 가 맡는다 — 여기서는 부르기만 한다. */
  function callOnce(key, model, prompt, timeoutMs) {
    return new Promise((resolve) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        resolve({ ok: false, error: "응답이 너무 늦습니다 — 잠시 뒤 다시 시도해 주세요" });
      }, timeoutMs);
      try {
        chrome.runtime.sendMessage({ type: "vh-gemini", key, model, prompt }, (r) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          /* 확장이 새로 켜졌거나 서비스 워커가 죽으면 응답이 없다.
             그때 lastError 를 안 읽으면 콘솔에 빨간 줄이 남는다. */
          const le = chrome.runtime.lastError;
          if (le || !r) return resolve({ ok: false, error: le?.message || "확장이 응답하지 않았습니다" });
          resolve(r);
        });
      } catch (e) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve({ ok: false, error: String(e?.message || e) });
      }
    });
  }

  /**
   * 제미나이를 부른다.
   *
   * ⚠️ **여기서 fetch 하지 않는다.** 콘텐트 스크립트는 페이지(threads.com)의 CSP 를 타서
   *   외부 호출이 조용히 막힌다 — 에러도 안 나고 아무 일도 안 일어난다.
   *   background(서비스 워커)가 대신 부른다. 거기는 CSP 를 안 탄다.
   *
   * 🔁 **모델이 죽었으면 말없이 다음 것으로 넘어간다** (2026-09-04).
   *   고르는 칸을 없앴으니(사장님 지시) 죽은 모델을 사람이 바꿔 줄 길이 없다.
   *   404(gone)는 «이 모델이 사라졌다» 는 뜻이므로 다음 것을 시도하고,
   *   되면 **그 선택을 저장한다** — 다음부터는 한 번에 된다.
   * ⚠️ 404 만 넘어간다. 키가 틀렸거나(400/403) 한도를 넘은 것(429)은
   *   모델을 바꿔도 똑같다 — 그때 넘어가면 무료 한도만 두 배로 태운다.
   *
   * @returns {Promise<{ok:boolean, text?:string, error?:string}>}
   */
  async function ask(prompt, { timeoutMs = 45000 } = {}) {
    const key = await get(KEY_STORE, "");
    if (!key) return { ok: false, noKey: true, error: "제미나이 키가 없습니다" };

    const 지금 = await getModel();
    /* 지금 쓰는 것을 맨 앞에 두고, 나머지를 뒤에 세운다. */
    const 차례 = [지금, ...MODELS.map((m) => m.id).filter((id) => id !== 지금)];
    let 마지막 = null;
    for (const model of 차례) {
      const r = await callOnce(key, model, prompt, timeoutMs);
      if (r?.ok) {
        if (model !== 지금) await set(MODEL_STORE, model);   // 되는 것을 기억해 둔다
        return r;
      }
      마지막 = r;
      /* 🔁 **한도 초과가 아니면 다음 것을 시도한다** (2026-09-04 넓힘).
           처음엔 404 일 때만 넘어갔다. 그런데 «이 키로 이 모델을 못 쓴다» 는
           404 가 아니라 **403** 으로 온다 — 그러면 화면에 「키가 올바르지 않습니다」 가 뜨고,
           키는 멀쩡한데 키를 다시 넣어 보게 된다. 그게 «갑자기 키 문제가 생겼다» 의 정체다.
         ⚠️ 429(한도 초과)만은 넘어가지 않는다 — 모델을 바꿔도 같고,
           넘어가면 아껴야 할 무료 한도를 모델 수만큼 태운다.
         ⚠️ 다 실패하면 **마지막 이유**를 그대로 전한다. 전부 키 오류였다면
           그때는 진짜 키 문제가 맞다. */
      if (r?.quota) break;
    }
    return 마지막 || { ok: false, error: "제미나이를 부르지 못했습니다" };
  }

  /** 키가 진짜 되는지 한 번 불러 본다(저장 전 확인용). 짧게 묻는다 — 무료 한도를 아낀다.
   *
   *  🚨 **여기도 모델을 차례로 시도해야 한다** (2026-09-04).
   *    예전엔 이 함수만 한 모델로 한 번 부르고 끝냈다. 그런데 «이 키로 이 모델을 못 쓴다» 는
   *    403 으로 오고, 화면에는 「키가 올바르지 않습니다」 가 뜬다 —
   *    **키는 멀쩡한데 키를 다시 넣어 보게 된다.** 키를 넣는 그 자리에서 막히니
   *    쓰는 사람은 시작조차 못 한다.
   *  ⚠️ ask() 와 **같은 순서·같은 규칙**을 쓴다. 여기만 따로 두면 «저장은 됐는데 글은 안 된다»
   *    (또는 그 반대)가 생긴다.
   */
  async function test(rawKey) {
    const k = String(rawKey || "").trim();
    if (!k) return { ok: false, error: "키가 비어 있습니다" };
    const 지금 = await getModel();
    const 차례 = [지금, ...MODELS.map((m) => m.id).filter((id) => id !== 지금)];
    let 마지막 = null;
    for (const model of 차례) {
      const r = await callOnce(k, model, "OK 라고만 답해.", 20000);
      if (r?.ok) {
        /* 되는 모델을 기억해 둔다 — 저장 직후 첫 글쓰기가 곧바로 된다. */
        if (model !== 지금) await set(MODEL_STORE, model);
        return r;
      }
      마지막 = r;
      if (r?.quota) break;   // 한도 초과는 모델을 바꿔도 같다 — 무료 한도를 태우지 않는다
    }
    return 마지막 || { ok: false, error: "제미나이를 부르지 못했습니다" };
  }

  /* 🛍 **글 + 사진을 같이 보낸다** (사장님 지시 2026-11-28).
       ask() 는 글만 보낸다 — 사진별 프롬프트는 «그 사진이 무엇인지» 를 봐야 매칭되므로
       parts(글 + inlineData) 를 그대로 넘기는 길이 따로 필요하다.
     ⚠️ 모델 차례·폴백·저장 규칙은 ask() 와 **똑같이** 둔다. 여기만 다르면
       «글은 되는데 사진은 안 된다» 가 되고, 그 차이는 사용자가 알 길이 없다. */
  function callParts(key, model, parts, timeoutMs, maxOutputTokens) {
    return new Promise((resolve) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        resolve({ ok: false, error: "응답이 너무 늦습니다 — 잠시 뒤 다시 시도해 주세요" });
      }, timeoutMs);
      try {
        chrome.runtime.sendMessage({ type: "vh-gemini", key, model, parts, maxOutputTokens }, (r) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          const le = chrome.runtime.lastError;
          if (le || !r) return resolve({ ok: false, error: le?.message || "확장이 응답하지 않았습니다" });
          resolve(r);
        });
      } catch (e) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve({ ok: false, error: String(e?.message || e) });
      }
    });
  }

  async function askParts(parts, { timeoutMs = 90000, maxOutputTokens = 4096 } = {}) {
    const key = await get(KEY_STORE, "");
    if (!key) return { ok: false, noKey: true, error: "제미나이 키가 없습니다" };
    if (!Array.isArray(parts) || !parts.length) return { ok: false, error: "보낼 내용이 없습니다" };

    const 지금 = await getModel();
    const 차례 = [지금, ...MODELS.map((m) => m.id).filter((id) => id !== 지금)];
    let 마지막 = null;
    for (const model of 차례) {
      const r = await callParts(key, model, parts, timeoutMs, maxOutputTokens);
      if (r?.ok) {
        if (model !== 지금) await set(MODEL_STORE, model);
        return r;
      }
      마지막 = r;
      if (r?.quota) break;          // 한도 초과는 모델을 바꿔도 같다
    }
    return 마지막 || { ok: false, error: "제미나이를 부르지 못했습니다" };
  }

  HDK.gemini = { MODELS, DEFAULT_MODEL, hasKey, saveKey, clearKey, getModel, setModel, ask, askParts, test };
})();
