(async function () {
  const $ = (id) => document.getElementById(id);
  let data;
  try {
    data = await (await fetch("data/videos.json?t=" + Date.now())).json();
  } catch (e) {
    $("list").innerHTML = '<p class="empty">影片資料讀取失敗，請稍後再試。</p>';
    return;
  }
  const subjects = data.subjects;
  const state = { subject: subjects[0], term: "全部", q: "" };
  const fromHash = decodeURIComponent(location.hash.slice(1));
  if (subjects.includes(fromHash)) state.subject = fromHash;

  function termsFor(list) {
    const seen = new Map();
    for (const v of list) seen.set(v.term, v.year * 10 + v.order);
    return [...seen.entries()].sort((a, b) => b[1] - a[1]).map((x) => x[0]);
  }

  function button(label, pressed, onClick) {
    const b = document.createElement("button");
    b.textContent = label;
    b.setAttribute("aria-pressed", pressed);
    b.onclick = onClick;
    return b;
  }

  function render() {
    $("subjects").replaceChildren(...subjects.map((s) =>
      button(s, s === state.subject, () => { state.subject = s; state.term = "全部"; location.hash = s; render(); })));

    const q = state.q.trim().toLowerCase();
    const bySubject = data.videos.filter((v) => v.subject === state.subject && (!q || v.title.toLowerCase().includes(q)));
    const terms = termsFor(bySubject);
    if (state.term !== "全部" && !terms.includes(state.term)) state.term = "全部";
    $("terms").replaceChildren(...["全部", ...terms].map((t) =>
      button(t, t === state.term, () => { state.term = t; render(); })));

    const shown = state.term === "全部" ? terms : [state.term];
    if (!shown.length) {
      $("list").innerHTML = '<p class="empty">目前沒有影片</p>';
      return;
    }
    $("list").replaceChildren(...shown.map((t) => {
      const vids = bySubject.filter((v) => v.term === t);
      const sec = document.createElement("section");
      sec.innerHTML = `<h2>${t}<small>${vids.length} 部</small></h2>`;
      const grid = document.createElement("div");
      grid.className = "grid";
      for (const v of vids) {
        const c = document.createElement("button");
        c.className = "card";
        c.innerHTML = `<div class="thumb"><img loading="lazy" alt="" src="https://i.ytimg.com/vi/${v.id}/mqdefault.jpg"></div><span></span>`;
        c.querySelector("span").textContent = v.title;
        c.onclick = () => play(v);
        grid.append(c);
      }
      sec.append(grid);
      return sec;
    }));
  }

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

  $("foot").textContent = "每天 00:00 自動更新｜最後更新 " + data.updated.slice(0, 10);
  render();
})();
