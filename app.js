(async function () {
  const $ = (id) => document.getElementById(id);
  let data;
  // 先用上次記住的標題／副標，避免畫面先閃出舊文字
  function applyHeader(st) {
    if (!st) return;
    if (st.title) { $("title").textContent = st.title; document.title = st.title; }
    if (typeof st.subtitle === "string") { $("subtitle").textContent = st.subtitle; $("subtitle").hidden = !st.subtitle; }
  }
  try { applyHeader(JSON.parse(localStorage.getItem("siteHeader") || "null")); } catch (e) {}
  const settingsP = window.loadSiteSettings().then((st) => {
    if (st) {
      applyHeader(st);
      try { localStorage.setItem("siteHeader", JSON.stringify({ title: st.title || "", subtitle: typeof st.subtitle === "string" ? st.subtitle : null })); } catch (e) {}
    }
    return st;
  });
  try {
    data = await (await fetch("data/videos.json?t=" + Date.now())).json();
  } catch (e) {
    $("list").innerHTML = '<p class="empty">影片資料讀取失敗，請稍後再試。</p>';
    return;
  }
  let newDays = 7; // 幾天內上傳的影片標 NEW
  // 後台設定（標題、聯絡連結、隱藏影片、隱藏科目）會立刻套用
  const settings = await settingsP;
  if (settings) applySettings(settings);
  const subjects = data.subjects;
  const state = { subject: subjects[0], term: "全部", q: "" };
  const fromHash = decodeURIComponent(location.hash.slice(1));
  if (subjects.includes(fromHash)) state.subject = fromHash;

  // 依學年、階段由新到舊排列
  function termsFor(list) {
    const seen = new Map();
    for (const v of list) seen.set(v.term, { year: v.year, key: v.year * 10 + v.order });
    return [...seen.entries()].sort((a, b) => b[1].key - a[1].key).map(([t, o]) => ({ term: t, year: o.year }));
  }

  function button(label, pressed, onClick, cls) {
    const b = document.createElement("button");
    b.textContent = label;
    b.setAttribute("aria-pressed", pressed);
    if (cls) b.className = cls;
    b.onclick = onClick;
    return b;
  }

  function closeMore() {
    $("morePanel").hidden = true;
    $("moreBtn").setAttribute("aria-expanded", "false");
  }
  function pick(t) { state.term = t; closeMore(); render(); }

  function render() {
    $("subjects").replaceChildren(...subjects.map((s) =>
      button(s, s === state.subject, () => { state.subject = s; state.term = "全部"; location.hash = s; render(); })));

    const q = state.q.trim().toLowerCase();
    const bySubject = data.videos.filter((v) => v.subject === state.subject && (!q || v.title.toLowerCase().includes(q)));
    const terms = termsFor(bySubject);
    const names = terms.map((t) => t.term);
    if (state.term !== "全部" && !names.includes(state.term)) state.term = "全部";

    // 最近一個學年的學期直接顯示，其餘收進「更早學期」選單
    const latestYear = terms.length ? terms[0].year : null;
    const recent = terms.filter((t) => t.year === latestYear).map((t) => t.term);
    const older = terms.filter((t) => t.year !== latestYear);
    $("terms").replaceChildren(...["全部", ...recent].map((t) => button(t, t === state.term, () => pick(t))));

    const more = $("moreBtn").parentElement;
    more.hidden = !older.length;
    const olderActive = older.some((t) => t.term === state.term);
    $("moreBtn").classList.toggle("on", olderActive);
    $("moreLabel").textContent = olderActive ? state.term : "更早學期";
    const byYear = new Map();
    for (const t of older) (byYear.get(t.year) || byYear.set(t.year, []).get(t.year)).push(t.term);
    $("morePanel").replaceChildren(...[...byYear.entries()].map(([y, list]) => {
      const row = document.createElement("div");
      row.className = "more-row";
      const lab = document.createElement("span");
      lab.textContent = y + "學年";
      row.append(lab, ...list.map((t) => button(t.replace(String(y), ""), t === state.term, () => pick(t))));
      return row;
    }));

    if (!names.length) {
      $("list").innerHTML = '<p class="empty">目前沒有影片</p>';
      return;
    }

    function termSection(t, open) {
      const vids = bySubject.filter((v) => v.term === t);
      const sec = document.createElement("details");
      sec.className = "term";
      sec.open = open;
      const sum = document.createElement("summary");
      sum.innerHTML = `<span class="dot"></span><span class="name">${t}</span><small>${vids.length} 部</small><span class="line"></span><span class="arrow" aria-hidden="true"></span>`;
      const grid = document.createElement("div");
      grid.className = "grid";
      for (const v of vids) grid.append(card(v));
      sec.append(sum, grid);
      return sec;
    }

    if (state.term !== "全部") {
      $("list").replaceChildren(termSection(state.term, true));
    } else if (q) {
      $("list").replaceChildren(...names.map((t) => termSection(t, true)));
    } else {
      // 最近一個學年直接列出；更早的學年各自收成一個可展開的區塊
      const out = recent.map((t, i) => termSection(t, i === 0));
      const byY = new Map();
      for (const t of older) (byY.get(t.year) || byY.set(t.year, []).get(t.year)).push(t.term);
      for (const [y, list] of byY) {
        const box = document.createElement("details");
        box.className = "year";
        const n = bySubject.filter((v) => v.year === y).length;
        const sum = document.createElement("summary");
        sum.innerHTML = `<span class="burger" aria-hidden="true"></span><span class="name">${y}學年</span><small>${list.length} 個學期・${n} 部</small><span class="line"></span><span class="arrow" aria-hidden="true"></span>`;
        box.append(sum, ...list.map((t) => termSection(t, false)));
        out.push(box);
      }
      $("list").replaceChildren(...out);
    }
  }

  function card(v) {
    const c = document.createElement("button");
    c.className = "card";
    c.innerHTML = `<div class="thumb"><img loading="lazy" alt="" src="https://i.ytimg.com/vi/${v.id}/mqdefault.jpg"></div><span></span>`;
    if (newDays > 0 && Date.now() - Date.parse(v.published) < newDays * 864e5) {
      c.querySelector(".thumb").insertAdjacentHTML("beforeend", '<b class="badge-new">NEW</b>');
    }
    const g = gradeOf(v.title);
    if (g) {
      const b = document.createElement("b");
      b.className = "badge-grade"; b.textContent = g;
      c.querySelector(".thumb").append(b);
    }
    c.querySelector("span").textContent = v.title;
    c.onclick = () => play(v);
    return c;
  }

  $("moreBtn").onclick = (e) => {
    e.stopPropagation();
    const open = $("morePanel").hidden;
    $("morePanel").hidden = !open;
    $("moreBtn").setAttribute("aria-expanded", String(open));
  };
  function closeContact() { $("contactPanel").hidden = true; $("contactBtn").setAttribute("aria-expanded", "false"); }
  $("contactBtn").onclick = (e) => {
    e.stopPropagation();
    const open = $("contactPanel").hidden;
    $("contactPanel").hidden = !open;
    $("contactBtn").setAttribute("aria-expanded", String(open));
  };
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".more")) closeMore();
    if (!e.target.closest(".contact")) closeContact();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeMore(); closeContact(); } });

  function play(v) {
    $("ptitle").textContent = v.title;
    $("frame").src = `https://www.youtube-nocookie.com/embed/${v.id}?autoplay=1&rel=0`;
    $("player").showModal();
  }
  function stop() { $("frame").src = "about:blank"; }
  $("close").onclick = () => $("player").close();
  $("player").addEventListener("close", stop);
  $("player").addEventListener("click", (e) => { if (e.target === $("player")) $("player").close(); });
  $("q").addEventListener("input", (e) => { state.q = e.target.value; render(); });

  // 從標題判斷年段：低（1–2）、中（3–4）、高（5–6）年段；判斷不出就不標
  function gradeOf(title) {
    const N = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, "1": 1, "2": 2, "3": 3, "4": 4, "5": 5, "6": 6 };
    const seg = new Set();
    const addG = (n) => seg.add(n <= 2 ? "低" : n <= 4 ? "中" : "高");
    let m;
    const r1 = /([低中高]{1,3})年[級段]/g;
    while ((m = r1.exec(title))) for (const ch of m[1]) seg.add(ch);
    const r2 = /([一二三四五六1-6])\s*年級/g;
    while ((m = r2.exec(title))) addG(N[m[1]]);
    const r3 = /([一二三四五六])升([一二三四五六])/g;
    while ((m = r3.exec(title))) { addG(N[m[1]]); addG(N[m[2]]); }
    const r5 = /([一二三四五六])[、，,和與及]([一二三四五六])年級/g;
    while ((m = r5.exec(title))) { addG(N[m[1]]); addG(N[m[2]]); }
    // 「六下」「4上」這類冊次；排除「115上」的學年和「試一下」這類口語
    const r4 = /(?<![試看等想聊說玩查問動停休坐比算摸練一])([一二三四五六])[上下](?![子來去面])|(?<!\d)([1-6])[上下]/g;
    while ((m = r4.exec(title))) addG(N[m[1] || m[2]]);
    if (!seg.size) return "";
    if (seg.size === 3) return "全年段";
    return ["低", "中", "高"].filter((x) => seg.has(x)).join("") + "年段";
  }

  function applySettings(st) {
    applyHeader(st);
    if (Array.isArray(st.playlists)) {
      const off = new Set(st.playlists.filter((p) => p && p.hidden).map((p) => p.subject));
      if (off.size) {
        data.subjects = data.subjects.filter((s) => !off.has(s));
        data.videos = data.videos.filter((v) => !off.has(v.subject));
      }
    }
    if (st.terms && typeof st.terms === "object") {
      const offY = new Set(Object.entries(st.terms).filter(([, v]) => v && v.hidden).map(([y]) => Number(y)));
      if (offY.size) data.videos = data.videos.filter((v) => !offY.has(v.year));
    }
    if (Number(st.newDays) >= 0) newDays = Number(st.newDays);
    if (Array.isArray(st.hidden) && st.hidden.length) {
      const hide = new Set(st.hidden);
      data.videos = data.videos.filter((v) => !hide.has(v.id));
    }
    if (Array.isArray(st.contacts)) {
      const icon = { fb: ["fb", "f"], line: ["line", "L"], ig: ["ig", "IG"], yt: ["yt", "▶"], mail: ["mail", "✉"] };
      $("contactLinks").replaceChildren(...st.contacts.filter((c) => c && c.url && /^(https?:\/\/|mailto:)/.test(c.url)).map((c) => {
        const a = document.createElement("a");
        a.href = c.url; a.target = "_blank"; a.rel = "noopener";
        const [cls, ch] = icon[c.type] || ["link", "↗"];
        const i = document.createElement("span");
        i.className = "ic " + cls; i.setAttribute("aria-hidden", "true"); i.textContent = ch;
        a.append(i, document.createTextNode(c.label || c.url));
        return a;
      }));
      document.querySelector(".contact").hidden = !st.contacts.length;
    }
  }

  $("foot").replaceChildren("每天自動更新｜最後更新 " + data.updated.slice(0, 10) + "｜");
  const adm = document.createElement("a");
  adm.href = "admin.html"; adm.textContent = "管理後台"; adm.className = "admin-link";
  $("foot").append(adm);
  render();
})();
