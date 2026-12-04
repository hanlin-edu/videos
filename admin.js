// 管理後台：Google 帳號登入，只有名單內的帳號能修改網站設定。
const V = "10.14.1";
const $app = document.getElementById("app");
const $who = document.getElementById("who");

// 小工具：建立元素
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, "");
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
function show(...nodes) { $app.replaceChildren(...nodes); }
let toastTimer;
function toast(msg, err) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.className = "toast" + (err ? " err" : ""); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3200);
}

const DEFAULTS = {
  title: "翰林國小研習影片",
  subtitle: "六大領域・隨時回看",
  contacts: [
    { label: "翰林國小 FB", url: "https://www.facebook.com/profile.php?id=61550075616425", type: "fb" },
    { label: "翰林研習 LINE@", url: "https://lin.ee/NGAZqCw", type: "line" },
  ],
  playlists: [],
  terms: {},
  hidden: [],
  newDays: 7,
};

if (!window.FIREBASE_CONFIG) {
  show(h("div", { class: "panel center" },
    h("h2", {}, "後台還沒啟用"),
    h("p", {}, "請先照「後台設定說明」建立 Firebase 專案，並把設定貼到 firebase-config.js。")));
} else {
  start().catch((e) => {
    console.error(e);
    show(h("div", { class: "panel center" }, h("h2", {}, "後台載入失敗"), h("p", {}, String(e.message || e))));
  });
}

async function start() {
  const { initializeApp } = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`);
  const A = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`);
  const F = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`);
  const app = initializeApp(window.FIREBASE_CONFIG);
  const auth = A.getAuth(app);
  const db = F.getFirestore(app);

  A.onAuthStateChanged(auth, async (user) => {
    $who.replaceChildren();
    if (!user) return signInScreen();
    const email = (user.email || "").toLowerCase();
    $who.append(h("span", {}, email), h("button", { class: "btn ghost", onclick: () => A.signOut(auth) }, "登出"));
    show(h("p", { class: "note" }, "確認權限中…"));
    let me = null;
    try {
      const snap = await F.getDoc(F.doc(db, "admins", email));
      if (snap.exists()) me = snap.data();
    } catch (e) { /* 不是管理員時，讀取會被拒絕 */ }
    if (me) return adminUI(email, me.role === "owner");

    let hasOwner = true;
    try { hasOwner = (await F.getDoc(F.doc(db, "meta", "owner"))).exists(); } catch (e) { /* 保守處理 */ }
    if (!hasOwner) return claimScreen(email);
    show(h("div", { class: "panel center" },
      h("h2", {}, "這個帳號還沒有權限"),
      h("p", {}, `請管理員在後台的「管理員」頁加入 ${email}，加入後重新整理這一頁即可。`)));
  });

  function signInScreen() {
    show(h("div", { class: "panel center" },
      h("h2", {}, "請用 Google 帳號登入"),
      h("p", {}, "只有被加入管理員名單的帳號可以進入後台。"),
      h("button", {
        class: "gbtn", onclick: async () => {
          try { await A.signInWithPopup(auth, new A.GoogleAuthProvider()); }
          catch (e) { toast("登入失敗：" + (e.code || e.message), true); }
        },
      }, "使用 Google 帳號登入")));
  }

  function claimScreen(email) {
    show(h("div", { class: "panel center" },
      h("h2", {}, "設定最高管理員"),
      h("p", {}, `目前還沒有最高管理員。按下按鈕後，${email} 會成為最高管理員，可以新增或移除其他管理員。這個動作只能做一次。`),
      h("button", {
        class: "btn", onclick: async (e) => {
          e.target.disabled = true;
          try {
            const b = F.writeBatch(db);
            b.set(F.doc(db, "meta", "owner"), { email, at: F.serverTimestamp() });
            b.set(F.doc(db, "admins", email), { role: "owner", addedBy: email, addedAt: F.serverTimestamp() });
            await b.commit();
            toast("已設定為最高管理員");
            adminUI(email, true);
          } catch (err) {
            e.target.disabled = false;
            toast("設定失敗：" + (err.code || err.message), true);
          }
        },
      }, "我是最高管理員")));
  }

  async function adminUI(email, isOwner) {
    show(h("p", { class: "note" }, "載入設定中…"));
    let st;
    try {
      const snap = await F.getDoc(F.doc(db, "settings", "site"));
      st = snap.exists() ? snap.data() : null;
    } catch (e) { st = null; }
    if (!st) {
      // 第一次使用：用目前網站的設定當起點
      st = structuredClone(DEFAULTS);
      try {
        const cfg = await (await fetch("config.json", { cache: "no-store" })).json();
        st.playlists = cfg.playlists || [];
        st.terms = cfg.terms || {};
      } catch (e) { /* 留空 */ }
    }
    st = { ...structuredClone(DEFAULTS), ...st };

    let videos = null;
    const tabs = [
      ["text", "網站文字"], ["contacts", "聯絡連結"], ["playlists", "科目與清單"],
      ["terms", "學年度設定"], ["hidden", "隱藏影片"], ["admins", "管理員"],
    ];
    let cur = "text";
    const $tabs = h("div", { class: "tabs", role: "tablist" });
    const $panel = h("div", { class: "panel" });
    show($tabs, $panel);
    renderTabs(); renderPanel();

    function renderTabs() {
      $tabs.replaceChildren(...tabs.map(([k, label]) =>
        h("button", { role: "tab", "aria-selected": String(k === cur), onclick: () => { cur = k; renderTabs(); renderPanel(); } }, label)));
    }

    async function save(btn, msg = "已儲存") {
      btn.disabled = true;
      try {
        const clean = {
          title: (st.title || "").trim() || DEFAULTS.title,
          subtitle: (st.subtitle || "").trim(),
          contacts: st.contacts.filter((c) => c.label.trim() && /^(https?:\/\/|mailto:)/.test(c.url.trim()))
            .map((c) => ({ label: c.label.trim(), url: c.url.trim(), type: c.type || "link" })),
          playlists: st.playlists.filter((p) => p.subject.trim() && p.id.trim())
            .map((p) => ({ subject: p.subject.trim(), id: p.id.trim(), hidden: !!p.hidden })),
          newDays: Math.max(0, Math.min(60, Number(st.newDays) || 0)),
          terms: Object.fromEntries(Object.entries(st.terms).filter(([y, v]) => /^\d{3}$/.test(y) && v && v.summer && v.winter)
            .map(([y, v]) => [y, { summer: [v.summer[0] || "", v.summer[1] || ""], winter: [v.winter[0] || "", v.winter[1] || ""], hidden: !!v.hidden }])),
          hidden: [...new Set(st.hidden)],
          updatedAt: F.serverTimestamp(),
          updatedBy: email,
        };
        await F.setDoc(F.doc(db, "settings", "site"), clean);
        Object.assign(st, clean);
        toast(msg);
      } catch (e) {
        toast("儲存失敗：" + (e.code || e.message), true);
      } finally {
        btn.disabled = false;
      }
    }

    function saveBar(note) {
      const b = h("button", { class: "btn", onclick: (e) => save(e.currentTarget) }, "儲存");
      return h("div", { class: "actions" }, note ? h("span", { class: "note", style: "margin-right:auto;align-self:center;font-size:14px" }, note) : null, b);
    }

    function renderPanel() {
      const P = {
        text: () => [
          h("h2", {}, "網站文字"),
          h("p", { class: "hint" }, "儲存後，網站重新整理就會看到。"),
          h("label", { class: "f", for: "t1" }, "標題"),
          h("input", { id: "t1", class: "in", value: st.title, oninput: (e) => (st.title = e.target.value) }),
          h("label", { class: "f", for: "t2" }, "副標題（可留空）"),
          h("input", { id: "t2", class: "in", value: st.subtitle, oninput: (e) => (st.subtitle = e.target.value) }),
          h("label", { class: "f", for: "t3" }, "「NEW」標籤：幾天內上傳的影片要標示（填 0 就不顯示）"),
          h("div", { class: "row" }, h("input", { id: "t3", class: "in xs", type: "number", min: "0", max: "60", value: String(st.newDays ?? 7), oninput: (e) => (st.newDays = e.target.value) }), h("span", {}, "天內")),
          saveBar(),
        ],
        contacts: () => {
          const TYPES = [["fb", "Facebook"], ["line", "LINE"], ["ig", "Instagram"], ["yt", "YouTube"], ["mail", "Email"], ["link", "其他網站"]];
          const typeSel = (val, onch) => h("select", { class: "in", style: "flex:0 0 130px", onchange: (e) => onch(e.target.value) },
            ...TYPES.map(([v, l]) => h("option", { value: v, selected: val === v }, l)));
          const fixUrl = (type, url) => {
            url = url.trim();
            if (type === "mail" && url && !url.startsWith("mailto:")) return "mailto:" + url;
            if (url && !/^(https?:|mailto:)/.test(url)) return "https://" + url;
            return url;
          };
          const list = h("div");
          const draw = () => list.replaceChildren(
            ...(st.contacts.length ? [] : [h("p", { class: "note" }, "目前沒有連結，網站上的「聯絡我們」按鈕會隱藏。")]),
            ...st.contacts.map((c, i) => h("div", { class: "row" },
              typeSel(c.type, (v) => (c.type = v)),
              h("input", { class: "in sm", placeholder: "顯示文字", value: c.label, oninput: (e) => (c.label = e.target.value) }),
              h("input", { class: "in", placeholder: "網址", value: c.url, onchange: (e) => { c.url = fixUrl(c.type, e.target.value); e.target.value = c.url; } }),
              h("button", { class: "icon-btn", title: "上移", onclick: () => { if (i) { [st.contacts[i - 1], st.contacts[i]] = [st.contacts[i], st.contacts[i - 1]]; draw(); } } }, "↑"),
              h("button", { class: "icon-btn", title: "刪除", onclick: () => { if (confirm(`確定要刪除「${c.label || c.url}」嗎？`)) { st.contacts.splice(i, 1); draw(); } } }, "✕"))));
          draw();
          // 新增連結表單
          let nType = "link";
          const nLabel = h("input", { class: "in sm", placeholder: "顯示文字，例如：學校官網" });
          const nUrl = h("input", { class: "in", placeholder: "網址或 Email" });
          const addBtn = h("button", {
            class: "btn", onclick: async (e) => {
              const url = fixUrl(nType, nUrl.value);
              if (!nLabel.value.trim()) return toast("請填顯示文字", true);
              if (!url) return toast("請填網址", true);
              st.contacts.push({ type: nType, label: nLabel.value.trim(), url });
              nLabel.value = ""; nUrl.value = ""; draw();
              await save(e.currentTarget, "已新增並儲存");
            },
          }, "＋ 新增");
          return [
            h("h2", {}, "聯絡連結"),
            h("p", { class: "hint" }, "網站右下角「聯絡我們」裡的連結。新增後會自動儲存，網站重新整理就看得到。"),
            h("div", { class: "add-box" },
              h("strong", {}, "新增一個連結"),
              h("div", { class: "row" }, typeSel(nType, (v) => (nType = v)), nLabel, nUrl, addBtn)),
            h("h3", { class: "sub-h" }, "目前的連結"),
            list,
            saveBar("修改或刪除後，記得按儲存"),
          ];
        },
        playlists: () => {
          const list = h("div");
          const draw = () => list.replaceChildren(...st.playlists.map((p, i) => h("div", { class: "row" + (p.hidden ? " row-off" : "") },
            h("input", { class: "in xs", placeholder: "科目", value: p.subject, oninput: (e) => (p.subject = e.target.value) }),
            h("input", {
              class: "in", placeholder: "貼上 YouTube 播放清單網址", value: p.id,
              onchange: (e) => { const m = e.target.value.match(/[?&]list=([\w-]+)/); p.id = m ? m[1] : e.target.value.trim(); e.target.value = p.id; },
            }),
            h("button", { class: p.hidden ? "btn ghost" : "btn danger", style: "padding:6px 12px", onclick: () => { p.hidden = !p.hidden; draw(); } }, p.hidden ? "已隱藏・按此顯示" : "隱藏"),
            h("button", { class: "icon-btn", title: "上移", onclick: () => { if (i) { [st.playlists[i - 1], st.playlists[i]] = [st.playlists[i], st.playlists[i - 1]]; draw(); } } }, "↑"),
            h("button", { class: "icon-btn", title: "刪除", onclick: () => { if (confirmRemove(p.subject)) { st.playlists.splice(i, 1); draw(); } } }, "✕"))));
          draw();
          return [
            h("h2", {}, "科目與播放清單"),
            h("p", { class: "hint" }, "可以直接貼上整個播放清單網址，會自動抓出清單代碼。順序就是網站上科目按鈕的順序。新增或更換清單，要等下一次自動更新（每天 00:05）才會出現新影片；按「隱藏」並儲存，整個科目會立刻從網站上消失（影片資料保留，隨時可以再顯示）。"),
            list,
            h("button", { class: "btn ghost", onclick: () => { st.playlists.push({ subject: "", id: "" }); draw(); } }, "＋ 新增科目"),
            saveBar(),
          ];
        },
        terms: () => {
          const list = h("div");
          const years = () => Object.keys(st.terms).sort().reverse();
          const dateIn = (arr, i) => h("input", { type: "date", class: "in", style: "flex:0 0 150px", value: arr[i] || "", onchange: (e) => (arr[i] = e.target.value) });
          const draw = () => list.replaceChildren(...years().map((y) => {
            const t = st.terms[y];
            return h("div", { class: "term-card" + (t.hidden ? " off" : "") },
              h("div", { class: "term-head" }, h("strong", {}, y + " 學年", t.hidden ? h("span", { class: "tag", style: "margin-left:8px" }, "已隱藏") : null),
                h("div", { class: "row", style: "margin:0" },
                  h("button", { class: t.hidden ? "btn ghost" : "btn danger", style: "padding:6px 12px", onclick: () => { t.hidden = !t.hidden; draw(); } }, t.hidden ? "按此顯示" : "隱藏這個學年"),
                  h("button", { class: "icon-btn", title: "刪除", onclick: () => { if (confirm(`確定要刪除 ${y} 學年的日期嗎？`)) { delete st.terms[y]; draw(); } } }, "✕"))),
              h("div", { class: "row" }, h("span", { class: "lab" }, "暑假"), dateIn(t.summer, 0), h("span", {}, "到"), dateIn(t.summer, 1)),
              h("div", { class: "row" }, h("span", { class: "lab" }, "寒假"), dateIn(t.winter, 0), h("span", {}, "到"), dateIn(t.winter, 1)));
          }));
          draw();
          const yIn = h("input", { class: "in xs", placeholder: "例如 116", inputmode: "numeric" });
          return [
            h("h2", {}, "學年度設定"),
            h("p", { class: "hint" }, "填暑假和寒假的第一天與最後一天。影片會這樣分類：暑假期間＝暑假；暑假結束後到寒假前＝上學期；寒假期間＝寒假；寒假結束後到下一學年暑假前＝下學期。沒填的學年先用暑假 7/1–8/31、寒假 1/21–2/10 估算。按「隱藏這個學年」並儲存，該學年的影片會立刻從網站上隱藏（日期改動則在下一次自動更新後生效）。"),
            h("div", { class: "row" }, yIn, h("button", {
              class: "btn ghost", onclick: () => {
                const y = yIn.value.trim();
                if (!/^\d{3}$/.test(y)) return toast("請輸入三位數的學年，例如 116", true);
                if (!st.terms[y]) { const g = Number(y) + 1911; st.terms[y] = { summer: [`${g}-07-01`, `${g}-08-31`], winter: [`${g + 1}-01-21`, `${g + 1}-02-10`] }; }
                yIn.value = ""; draw();
              },
            }, "＋ 新增學年")),
            list,
            saveBar(),
          ];
        },
        hidden: () => {
          const wrap = h("div", {}, h("p", { class: "note" }, "載入影片中…"));
          const q = h("input", { class: "in", type: "search", placeholder: "搜尋影片標題" });
          const sel = h("select", { class: "in xs", style: "flex:0 0 110px" });
          const onlyHidden = h("input", { type: "checkbox", id: "oh" });
          const cnt = h("span", {});
          const draw = () => {
            cnt.textContent = `目前隱藏 ${st.hidden.length} 部`;
            if (!videos) return;
            const hid = new Set(st.hidden);
            const kw = q.value.trim().toLowerCase();
            const list = videos.filter((v) => (!sel.value || v.subject === sel.value) && (!kw || v.title.toLowerCase().includes(kw)) && (!onlyHidden.checked || hid.has(v.id)));
            wrap.replaceChildren(h("div", { class: "vlist" }, ...list.slice(0, 300).map((v) => {
              const off = hid.has(v.id);
              return h("div", { class: "vitem" + (off ? " off" : "") },
                h("img", { src: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`, alt: "", loading: "lazy" }),
                h("div", { class: "t" }, v.title, h("small", {}, `${v.subject}・${v.term}`)),
                h("button", {
                  class: off ? "btn ghost" : "btn danger", onclick: () => {
                    st.hidden = off ? st.hidden.filter((x) => x !== v.id) : [...st.hidden, v.id]; draw();
                  },
                }, off ? "取消隱藏" : "隱藏"));
            }), list.length ? null : h("p", { class: "note", style: "padding:16px" }, "沒有符合的影片")));
          };
          q.oninput = draw; sel.onchange = draw; onlyHidden.onchange = draw;
          (async () => {
            if (!videos) {
              try { videos = (await (await fetch("data/videos.json", { cache: "no-store" })).json()).videos; }
              catch (e) { videos = []; }
            }
            const subs = [...new Set(videos.map((v) => v.subject))];
            sel.replaceChildren(h("option", { value: "" }, "全部科目"), ...subs.map((s) => h("option", { value: s }, s)));
            draw();
          })();
          return [
            h("h2", {}, "隱藏影片"),
            h("p", { class: "hint" }, "被隱藏的影片不會出現在網站上（YouTube 上不受影響）。記得按「儲存」，網站重新整理就會生效。"),
            h("div", { class: "row" }, sel, q, h("label", { for: "oh", style: "white-space:nowrap" }, onlyHidden, " 只看已隱藏")),
            wrap,
            h("div", { class: "actions" }, h("span", { class: "note", style: "margin-right:auto;align-self:center;font-size:14px" }, cnt),
              h("button", { class: "btn", onclick: (e) => save(e.currentTarget) }, "儲存")),
          ];
        },
        admins: () => {
          const wrap = h("div", {}, h("p", { class: "note" }, "載入中…"));
          const draw = async () => {
            try {
              const snap = await F.getDocs(F.collection(db, "admins"));
              const rows = snap.docs.map((d) => ({ email: d.id, ...d.data() })).sort((a, b) => (a.role === "owner" ? -1 : b.role === "owner" ? 1 : a.email.localeCompare(b.email)));
              wrap.replaceChildren(...rows.map((r) => h("div", { class: "row", style: "border-bottom:1px dashed var(--line);padding-bottom:8px" },
                h("span", { style: "flex:1" }, r.email),
                h("span", { class: "tag" + (r.role === "owner" ? " owner" : "") }, r.role === "owner" ? "最高管理員" : "管理員"),
                isOwner && r.role !== "owner" ? h("button", {
                  class: "btn danger", onclick: async () => {
                    if (!confirm(`確定要移除 ${r.email} 的管理權限嗎？`)) return;
                    try { await F.deleteDoc(F.doc(db, "admins", r.email)); toast("已移除"); draw(); }
                    catch (e) { toast("移除失敗：" + (e.code || e.message), true); }
                  },
                }, "移除") : null)));
            } catch (e) {
              wrap.replaceChildren(h("p", { class: "note" }, "讀取失敗：" + (e.code || e.message)));
            }
          };
          draw();
          const em = h("input", { class: "in", type: "email", placeholder: "輸入要加入的 Google 帳號 Email" });
          return [
            h("h2", {}, "管理員"),
            h("p", { class: "hint" }, isOwner
              ? "加入的帳號就能用 Google 登入這個後台。只有最高管理員（你）可以新增或移除。"
              : "只有最高管理員可以新增或移除管理員。"),
            wrap,
            isOwner ? h("div", { class: "row", style: "margin-top:14px" }, em, h("button", {
              class: "btn", onclick: async (e) => {
                const v = em.value.trim().toLowerCase();
                if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) return toast("Email 格式不對", true);
                e.currentTarget.disabled = true;
                try {
                  await F.setDoc(F.doc(db, "admins", v), { role: "admin", addedBy: email, addedAt: F.serverTimestamp() });
                  em.value = ""; toast("已加入 " + v); draw();
                } catch (err) { toast("加入失敗：" + (err.code || err.message), true); }
                finally { e.currentTarget.disabled = false; }
              },
            }, "加入")) : null,
          ];
        },
      };
      $panel.replaceChildren(...P[cur]());
    }

    function confirmRemove(name) { return !name || confirm(`確定要刪除「${name}」這個科目嗎？（記得按儲存才會生效）`); }
  }
}
