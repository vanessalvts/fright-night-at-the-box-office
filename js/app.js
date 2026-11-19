const CATEGORY_COLORS = {
  equivalent: "#55705b",
  shared_core: "#b89250",
  genre_framing: "#b94037",
  distinct_recreation: "#71576e"
};

const CUE_LABELS = {
  both: "Both markets",
  hk_only: "Hong Kong only",
  tw_only: "Taiwan only",
  neither: "Neither market"
};

const COPY = {
  en: {
    categoryNames: {
      equivalent: "Shared title",
      shared_core: "Shared core",
      genre_framing: "Horror-framing split",
      distinct_recreation: "Independent recreation"
    },
    cueNames: CUE_LABELS,
    all: "All",
    entries: "entries",
    filteredBy: "Filtered by",
    noResults: "No titles match these filters.",
    page: "Page",
    of: "of",
    linkUpdated: "Share link updated",
    sourceText: "English release title",
    targetText: "Regional Chinese title",
    category: "Coding category",
    checked: "Human checking",
    year: "Year",
    cues: "Detected horror cues",
    source: "Source",
    hk: "Hong Kong",
    tw: "Taiwan",
    yes: "Yes",
    no: "No",
    networkSummary: "links shown",
    networkEmpty: "No qualifying cue links in this view.",
    treemapCategory: "Category",
    sharedRun: "Longest shared CJK run",
    lengthGap: "HK minus TW title length",
    titleType: "Title type"
  },
  zh: {
    categoryNames: {
      equivalent: "共同片名",
      shared_core: "共用核心",
      genre_framing: "恐怖框架分歧",
      distinct_recreation: "獨立重寫"
    },
    cueNames: {
      both: "兩地皆有",
      hk_only: "只有香港",
      tw_only: "只有台灣",
      neither: "兩地皆無"
    },
    all: "全部",
    entries: "條",
    filteredBy: "篩選：",
    noResults: "沒有片名符合目前的篩選。",
    page: "第",
    of: "頁，共",
    linkUpdated: "分享連結已更新",
    sourceText: "英語發行片名",
    targetText: "地區中文片名",
    category: "編碼類別",
    checked: "人工核查",
    year: "年份",
    cues: "偵測到的恐怖提示",
    source: "來源",
    hk: "香港",
    tw: "台灣",
    yes: "是",
    no: "否",
    networkSummary: "條連線顯示中",
    networkEmpty: "此視圖沒有符合條件的提示連線。",
    treemapCategory: "類別",
    sharedRun: "最長共同中文字串",
    lengthGap: "香港片名長度減台灣片名長度",
    titleType: "作品類型"
  }
};

const state = {
  all: [],
  rows: [],
  q: "",
  category: "all",
  cueMode: "all",
  checked: "all",
  sort: { key: "year", dir: "asc" },
  page: 1,
  pageSize: 12,
  lang: localStorage.getItem("fright-lang") || "en",
  topCues: 12,
  minLink: 1
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const t = key => COPY[state.lang][key] || key;
const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[ch]));
const norm = value => String(value || "").toLocaleLowerCase().normalize("NFKC");
const categoryName = category => COPY[state.lang].categoryNames[category] || category;
const cueMode = row => row.hk_horror_cue && row.tw_horror_cue ? "both"
  : row.hk_horror_cue ? "hk_only"
  : row.tw_horror_cue ? "tw_only"
  : "neither";

function applyLanguage() {
  state.lang = localStorage.getItem("fright-lang") || "en";
  document.documentElement.lang = state.lang === "zh" ? "zh-Hant" : "en";
  document.body.classList.toggle("zh", state.lang === "zh");
  $$("[data-en][data-zh]").forEach(el => {
    if (el.children.length) {
      const textNode = [...el.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
      if (textNode) textNode.textContent = el.dataset[state.lang];
    } else {
      el.textContent = el.dataset[state.lang];
    }
  });
  $$("[data-en-placeholder][data-zh-placeholder]").forEach(el => {
    el.placeholder = state.lang === "zh" ? el.dataset.zhPlaceholder : el.dataset.enPlaceholder;
  });
  $$(".lang-switch button").forEach(button => {
    button.classList.toggle("active", button.dataset.lang === state.lang);
    button.setAttribute("aria-pressed", button.dataset.lang === state.lang ? "true" : "false");
  });
  if (state.all.length) update();
  if (document.body.dataset.page === "review") renderReview();
}

function bindLanguageSwitch() {
  $$(".lang-switch button").forEach(button => button.addEventListener("click", () => {
    localStorage.setItem("fright-lang", button.dataset.lang);
    applyLanguage();
  }));
}

function readUrlState() {
  const params = new URLSearchParams(location.search);
  state.q = params.get("q") || "";
  state.category = params.get("category") || "all";
  state.cueMode = params.get("cue") || "all";
  state.checked = params.get("checked") || "all";
  state.sort = { key: params.get("sort") || "year", dir: params.get("dir") || "asc" };
  state.page = Math.max(1, Number(params.get("page")) || 1);
  state.topCues = Math.min(20, Math.max(6, Number(params.get("top")) || 12));
  state.minLink = Math.min(15, Math.max(1, Number(params.get("min")) || 1));
}

function syncUrl() {
  const params = new URLSearchParams();
  if (state.q) params.set("q", state.q);
  if (state.category !== "all") params.set("category", state.category);
  if (state.cueMode !== "all") params.set("cue", state.cueMode);
  if (state.checked !== "all") params.set("checked", state.checked);
  if (state.sort.key !== "year" || state.sort.dir !== "asc") {
    params.set("sort", state.sort.key);
    params.set("dir", state.sort.dir);
  }
  if (state.page > 1) params.set("page", String(state.page));
  if (state.topCues !== 12) params.set("top", String(state.topCues));
  if (state.minLink !== 1) params.set("min", String(state.minLink));
  const next = `${location.pathname}${params.toString() ? `?${params}` : ""}${location.hash}`;
  history.replaceState(null, "", next);
  const status = $("#share-status");
  if (status) {
    status.textContent = t("linkUpdated");
    clearTimeout(syncUrl.timer);
    syncUrl.timer = setTimeout(() => { status.textContent = ""; }, 1200);
  }
}

function controlsFromState() {
  if ($("#search")) $("#search").value = state.q;
  if ($("#category")) $("#category").value = state.category;
  if ($("#cue-mode")) $("#cue-mode").value = state.cueMode;
  if ($("#checked")) $("#checked").value = state.checked;
  if ($("#top-cues")) $("#top-cues").value = state.topCues;
  if ($("#min-link")) $("#min-link").value = state.minLink;
  if ($("#top-cues-value")) $("#top-cues-value").textContent = state.topCues;
  if ($("#min-link-value")) $("#min-link-value").textContent = state.minLink;
}

function filteredRows() {
  const query = norm(state.q);
  return state.all.filter(row => {
    const searchText = [
      row.source_text, row.hk_title, row.tw_title, row.year,
      row.category, row.hk_cue_terms, row.tw_cue_terms, row.imdb_id
    ].join(" ");
    return (!query || norm(searchText).includes(query))
      && (state.category === "all" || row.category === state.category)
      && (state.cueMode === "all" || cueMode(row) === state.cueMode)
      && (state.checked === "all" || row.human_checked === state.checked);
  });
}

function update() {
  state.rows = filteredRows();
  state.page = Math.min(state.page, Math.max(1, Math.ceil(state.rows.length / state.pageSize)));
  $("#result-count").textContent = state.rows.length;
  const tags = [];
  if (state.q) tags.push(`“${state.q}”`);
  if (state.category !== "all") tags.push(categoryName(state.category));
  if (state.cueMode !== "all") tags.push(COPY[state.lang].cueNames[state.cueMode]);
  if (state.checked !== "all") tags.push(`${t("checked")}: ${t(state.checked)}`);
  $("#active-filters").textContent = tags.length ? `${t("filteredBy")} ${tags.join(" · ")}` : "";
  renderNetwork();
  renderTreemap();
  renderTimeline();
  renderTable();
  syncUrl();
}

function setSearch(value) {
  state.q = value;
  state.page = 1;
  if ($("#search")) $("#search").value = value;
  update();
}

function bindControls() {
  $("#search").addEventListener("input", event => {
    state.q = event.target.value;
    state.page = 1;
    update();
  });
  $("#category").addEventListener("change", event => {
    state.category = event.target.value;
    state.page = 1;
    update();
  });
  $("#cue-mode").addEventListener("change", event => {
    state.cueMode = event.target.value;
    state.page = 1;
    update();
  });
  $("#checked").addEventListener("change", event => {
    state.checked = event.target.value;
    state.page = 1;
    update();
  });
  $("#top-cues").addEventListener("input", event => {
    state.topCues = Number(event.target.value);
    $("#top-cues-value").textContent = state.topCues;
    renderNetwork();
    syncUrl();
  });
  $("#min-link").addEventListener("input", event => {
    state.minLink = Number(event.target.value);
    $("#min-link-value").textContent = state.minLink;
    renderNetwork();
    syncUrl();
  });
  $("#network-reset").addEventListener("click", () => {
    state.topCues = 12;
    state.minLink = 1;
    controlsFromState();
    renderNetwork();
    syncUrl();
  });
  $("#reset").addEventListener("click", () => {
    state.q = "";
    state.category = "all";
    state.cueMode = "all";
    state.checked = "all";
    state.sort = { key: "year", dir: "asc" };
    state.page = 1;
    controlsFromState();
    update();
  });
  $$(".sort").forEach(button => button.addEventListener("click", () => {
    if (state.sort.key === button.dataset.sort) {
      state.sort.dir = state.sort.dir === "asc" ? "desc" : "asc";
    } else {
      state.sort = { key: button.dataset.sort, dir: "asc" };
    }
    state.page = 1;
    renderTable();
    syncUrl();
  }));
  $("#prev-page").addEventListener("click", () => {
    if (state.page > 1) {
      state.page -= 1;
      renderTable();
      syncUrl();
    }
  });
  $("#next-page").addEventListener("click", () => {
    const pages = Math.max(1, Math.ceil(state.rows.length / state.pageSize));
    if (state.page < pages) {
      state.page += 1;
      renderTable();
      syncUrl();
    }
  });
  $("#export").addEventListener("click", exportCsv);
  $$("[data-close]").forEach(el => el.addEventListener("click", closeDrawer));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") closeDrawer();
  });
}

function renderNetwork() {
  const box = $("#network");
  if (!box) return;
  const links = new Map();
  const leftCounts = new Map();
  const rightCounts = new Map();
  for (const row of state.rows) {
    const hk = [...new Set(row.hk_cue_terms.split(",").filter(Boolean))];
    const tw = [...new Set(row.tw_cue_terms.split(",").filter(Boolean))];
    hk.forEach(term => leftCounts.set(term, (leftCounts.get(term) || 0) + 1));
    tw.forEach(term => rightCounts.set(term, (rightCounts.get(term) || 0) + 1));
    for (const source of hk) {
      for (const target of tw) {
        const key = `${source}\u0000${target}`;
        links.set(key, (links.get(key) || 0) + 1);
      }
    }
  }
  const left = [...leftCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, state.topCues);
  const right = [...rightCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, state.topCues);
  const leftSet = new Set(left.map(([term]) => term));
  const rightSet = new Set(right.map(([term]) => term));
  const visibleLinks = [...links]
    .map(([key, count]) => {
      const [source, target] = key.split("\u0000");
      return { source, target, count };
    })
    .filter(link => link.count >= state.minLink && leftSet.has(link.source) && rightSet.has(link.target))
    .sort((a, b) => b.count - a.count);
  $("#network-meta").textContent = `${visibleLinks.length} ${t("networkSummary")}`;
  if (!visibleLinks.length) {
    box.innerHTML = `<p class="empty">${esc(t("networkEmpty"))}</p>`;
    return;
  }

  const width = 1040;
  const height = 470;
  const leftX = 250;
  const rightX = 790;
  const top = 70;
  const usable = height - 105;
  const maxLink = Math.max(...visibleLinks.map(link => link.count));
  const leftY = new Map(left.map(([term], index) => [term, top + usable * index / Math.max(1, left.length - 1)]));
  const rightY = new Map(right.map(([term], index) => [term, top + usable * index / Math.max(1, right.length - 1)]));
  let svg = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Hong Kong and Taiwan horror cue network">`;
  svg += `<text class="network-heading" x="${leftX}" y="30" text-anchor="middle">HONG KONG / 香港</text>`;
  svg += `<text class="network-heading" x="${rightX}" y="30" text-anchor="middle">TAIWAN / 台灣</text>`;
  for (const link of visibleLinks) {
    const x1 = leftX + 36;
    const y1 = leftY.get(link.source);
    const x2 = rightX - 36;
    const y2 = rightY.get(link.target);
    const bend = (x2 - x1) * .47;
    svg += `<path class="link" d="M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}" fill="none" stroke-width="${1 + 6 * link.count / maxLink}"><title>${esc(link.source)} → ${esc(link.target)}: ${link.count}</title></path>`;
  }
  const renderNodes = (nodes, x, positions, color) => nodes.map(([term, count]) => {
    const y = positions.get(term);
    const radius = 4 + Math.min(11, Math.sqrt(count) * 1.7);
    return `<g class="network-node" data-term="${esc(term)}" transform="translate(${x},${y})" tabindex="0" role="button" aria-label="Search ${esc(term)}">
      <circle r="${radius}" fill="${color}"></circle><text x="${x < width / 2 ? -radius - 7 : radius + 7}" y="4" text-anchor="${x < width / 2 ? "end" : "start"}">${esc(term)} <tspan fill="#88918b">${count}</tspan></text>
    </g>`;
  }).join("");
  svg += renderNodes(left, leftX, leftY, "#b94037");
  svg += renderNodes(right, rightX, rightY, "#426878");
  svg += "</svg>";
  box.innerHTML = svg;
  $$(".network-node", box).forEach(node => {
    const activate = () => setSearch(node.dataset.term);
    node.addEventListener("click", activate);
    node.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        activate();
      }
    });
  });
}

function renderTreemap() {
  const box = $("#treemap");
  if (!box) return;
  if (!state.rows.length) {
    box.innerHTML = `<p class="empty">${esc(t("noResults"))}</p>`;
    return;
  }
  const categories = ["equivalent", "shared_core", "genre_framing", "distinct_recreation"]
    .map(category => ({ category, count: state.rows.filter(row => row.category === category).length }))
    .filter(item => item.count);
  const modes = ["both", "hk_only", "tw_only", "neither"];
  const width = 620;
  const height = 345;
  const header = 36;
  const total = categories.reduce((sum, item) => sum + item.count, 0);
  let x = 0;
  let svg = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Treemap of categories and cue patterns">`;
  for (const item of categories) {
    const outerWidth = width * item.count / total;
    const shade = CATEGORY_COLORS[item.category];
    svg += `<g class="treemap-cell" data-category="${item.category}"><rect x="${x}" y="0" width="${outerWidth - 2}" height="${height}" fill="${shade}" opacity=".18"></rect>`;
    let y = header;
    for (const mode of modes) {
      const count = state.rows.filter(row => row.category === item.category && cueMode(row) === mode).length;
      if (!count) continue;
      const cellHeight = (height - header) * count / item.count;
      svg += `<g class="treemap-cell" data-category="${item.category}" data-cue="${mode}">
        <rect x="${x}" y="${y}" width="${outerWidth - 2}" height="${cellHeight - 1}" fill="${shade}" opacity="${.42 + .12 * modes.indexOf(mode)}">
          <title>${esc(categoryName(item.category))}, ${esc(COPY[state.lang].cueNames[mode])}: ${count}</title>
        </rect>
        ${cellHeight > 33 ? `<text x="${x + 8}" y="${y + 15}" fill="${modes.indexOf(mode) < 2 ? "#fff" : "#fff"}" font-size="9" font-weight="700">${count} · ${esc(COPY[state.lang].cueNames[mode])}</text>` : ""}
      </g>`;
      y += cellHeight;
    }
    svg += `<text x="${x + 8}" y="23" fill="${shade}" font-size="10" font-weight="800">${esc(categoryName(item.category))} · ${item.count}</text></g>`;
    x += outerWidth;
  }
  svg += "</svg>";
  box.innerHTML = svg;
  $$(".treemap-cell", box).forEach(cell => cell.addEventListener("click", () => {
    state.category = cell.dataset.category || state.category;
    state.cueMode = cell.dataset.cue || "all";
    state.page = 1;
    controlsFromState();
    update();
  }));
}

function renderTimeline() {
  const box = $("#timeline");
  if (!box) return;
  if (!state.rows.length) {
    box.innerHTML = `<p class="empty">${esc(t("noResults"))}</p>`;
    return;
  }
  const width = 620;
  const height = 325;
  const margin = { left: 42, right: 14, top: 20, bottom: 38 };
  const years = state.rows.map(row => row.year);
  const gaps = state.rows.map(row => row.length_gap);
  const minYear = Math.floor(Math.min(...years) / 10) * 10;
  const maxYear = Math.ceil(Math.max(...years) / 10) * 10;
  const minGap = Math.min(-2, Math.floor(Math.min(...gaps)));
  const maxGap = Math.max(2, Math.ceil(Math.max(...gaps)));
  const px = year => margin.left + (year - minYear) / Math.max(1, maxYear - minYear) * (width - margin.left - margin.right);
  const py = gap => margin.top + (maxGap - gap) / Math.max(1, maxGap - minGap) * (height - margin.top - margin.bottom);
  let svg = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Scatter plot of year and title length difference">`;
  for (let year = Math.ceil(minYear / 20) * 20; year <= maxYear; year += 20) {
    svg += `<line class="axis" x1="${px(year)}" x2="${px(year)}" y1="${margin.top}" y2="${height - margin.bottom}"></line>`;
    svg += `<text class="tick" x="${px(year)}" y="${height - 18}" text-anchor="middle">${year}</text>`;
  }
  svg += `<line class="zero" x1="${margin.left}" x2="${width - margin.right}" y1="${py(0)}" y2="${py(0)}"></line>`;
  svg += `<text class="axis-label" x="4" y="${py(maxGap) + 3}">HK longer +${maxGap}</text>`;
  svg += `<text class="axis-label" x="4" y="${py(minGap) + 3}">TW longer ${minGap}</text>`;
  for (const row of state.rows) {
    const radius = row.category === "genre_framing" ? 4.2 : 3.2;
    svg += `<circle class="point" data-title="${esc(row.source_text)}" cx="${px(row.year)}" cy="${py(row.length_gap)}" r="${radius}" fill="${CATEGORY_COLORS[row.category]}">
      <title>${esc(row.year)} · ${esc(row.source_text)} · HK ${esc(row.hk_title)} · TW ${esc(row.tw_title)}</title>
    </circle>`;
  }
  svg += "</svg>";
  box.innerHTML = svg;
  $$(".point", box).forEach(point => point.addEventListener("click", () => setSearch(point.dataset.title)));
}

function renderTable() {
  const body = $("#table-body");
  if (!body) return;
  const rows = [...state.rows].sort((left, right) => {
    let a = left[state.sort.key];
    let b = right[state.sort.key];
    a = typeof a === "number" ? a : norm(a);
    b = typeof b === "number" ? b : norm(b);
    return (a > b ? 1 : a < b ? -1 : 0) * (state.sort.dir === "asc" ? 1 : -1);
  });
  const pages = Math.max(1, Math.ceil(rows.length / state.pageSize));
  state.page = Math.min(state.page, pages);
  const start = (state.page - 1) * state.pageSize;
  const view = rows.slice(start, start + state.pageSize);
  body.innerHTML = view.length ? view.map(row => `<tr>
    <td>${row.year}</td>
    <td><button class="title-button" data-id="${row.id}">${esc(row.source_text)}</button></td>
    <td class="zh-cell">${esc(row.hk_title)}</td>
    <td class="zh-cell">${esc(row.tw_title)}</td>
    <td><span class="pill ${row.category}">${esc(categoryName(row.category))}</span></td>
    <td><span class="pill ${row.human_checked === "no" ? "no" : ""}">${esc(t(row.human_checked === "yes" ? "yes" : "no"))}</span></td>
  </tr>`).join("") : `<tr><td colspan="6">${esc(t("noResults"))}</td></tr>`;
  $$(".title-button", body).forEach(button => button.addEventListener("click", () => openEntry(Number(button.dataset.id))));
  $("#page-info").textContent = `${t("page")} ${state.page} ${t("of")} ${pages} · ${rows.length}`;
  $("#prev-page").disabled = state.page <= 1;
  $("#next-page").disabled = state.page >= pages;
}

function openEntry(id) {
  const row = state.all.find(item => item.id === id);
  if (!row) return;
  $("#drawer-id").textContent = `#${row.id} · ${categoryName(row.category)} · ${row.year}`;
  $("#drawer-title").textContent = row.source_text;
  $("#drawer-body").innerHTML = `<div class="drawer-pair">
    <div><small>${esc(t("hk"))}</small><strong>${esc(row.hk_title)}</strong></div>
    <div><small>${esc(t("tw"))}</small><strong>${esc(row.tw_title)}</strong></div>
  </div><dl>
    <dt>${t("category")}</dt><dd>${esc(categoryName(row.category))}</dd>
    <dt>${t("year")}</dt><dd>${row.year}</dd>
    <dt>${t("titleType")}</dt><dd>${esc(row.title_type)}</dd>
    <dt>${t("cues")}</dt><dd>${esc(row.hk_cue_terms || "—")} / ${esc(row.tw_cue_terms || "—")}</dd>
    <dt>${t("sharedRun")}</dt><dd>${row.shared_run}</dd>
    <dt>${t("lengthGap")}</dt><dd>${row.length_gap > 0 ? "+" : ""}${row.length_gap}</dd>
    <dt>${t("checked")}</dt><dd>${t(row.human_checked)}</dd>
    <dt>${t("source")}</dt><dd><a href="https://www.imdb.com/title/${esc(row.imdb_id)}/" target="_blank" rel="noopener">IMDb ${esc(row.imdb_id)} ↗</a></dd>
  </dl>`;
  $("#drawer").classList.add("open");
  $("#drawer").setAttribute("aria-hidden", "false");
  $(".drawer-close").focus();
}

function closeDrawer() {
  const drawer = $("#drawer");
  if (!drawer) return;
  drawer.classList.remove("open");
  drawer.setAttribute("aria-hidden", "true");
}

function exportCsv() {
  const fields = [
    "id", "source_text", "hk_title", "tw_title", "source", "category",
    "human_checked", "unit", "key_term", "year", "imdb_id", "title_type",
    "shared_run", "hk_horror_cue", "tw_horror_cue", "notes"
  ];
  const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const csv = [
    fields.join(","),
    ...state.rows.map(row => fields.map(field => quote(row[field])).join(","))
  ].join("\n");
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
  anchor.download = "fright-across-the-strait-filtered.csv";
  anchor.click();
  URL.revokeObjectURL(anchor.href);
}

function mulberry32(seed) {
  return function random() {
    let value = seed += 0x6D2B79F5;
    value = Math.imul(value ^ value >>> 15, value | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

function seededSample(rows, size, seed) {
  const shuffled = [...rows];
  const random = mulberry32(seed);
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[target]] = [shuffled[target], shuffled[index]];
  }
  return shuffled.slice(0, size);
}

function reviewStorage() {
  try {
    return JSON.parse(localStorage.getItem("fright-review-v1") || "{}");
  } catch {
    return {};
  }
}

function renderReview() {
  const grid = $("#review-grid");
  if (!grid || !state.all.length) return;
  const sample = seededSample(state.all, 50, 20261205);
  const saved = reviewStorage();
  grid.innerHTML = sample.map((row, index) => `<article class="review-card" data-id="${row.id}">
    <h4>${index + 1}. ${esc(row.source_text)} <span class="pill">${row.year}</span></h4>
    <p><strong>HK</strong> <span class="zh-cell">${esc(row.hk_title)}</span></p>
    <p><strong>TW</strong> <span class="zh-cell">${esc(row.tw_title)}</span></p>
    <p><a href="https://www.imdb.com/title/${esc(row.imdb_id)}/" target="_blank" rel="noopener">IMDb ${esc(row.imdb_id)} ↗</a> · ${esc(categoryName(row.category))}</p>
    <label>${esc(state.lang === "zh" ? "核查結果" : "Review result")}
      <select class="review-status" data-id="${row.id}">
        <option value="">${esc(state.lang === "zh" ? "未核查" : "Not checked")}</option>
        <option value="correct" ${saved[row.id] === "correct" ? "selected" : ""}>${esc(state.lang === "zh" ? "三個片名均正確" : "All three titles correct")}</option>
        <option value="error" ${saved[row.id] === "error" ? "selected" : ""}>${esc(state.lang === "zh" ? "發現錯誤" : "Error found")}</option>
      </select>
    </label>
  </article>`).join("");
  const refresh = () => {
    const values = Object.values(reviewStorage());
    $("#review-complete").textContent = values.filter(value => value).length;
    $("#review-errors").textContent = values.filter(value => value === "error").length;
  };
  $$(".review-status", grid).forEach(select => select.addEventListener("change", () => {
    const data = reviewStorage();
    if (select.value) data[select.dataset.id] = select.value;
    else delete data[select.dataset.id];
    localStorage.setItem("fright-review-v1", JSON.stringify(data));
    refresh();
  }));
  refresh();
}

function exportReview() {
  if (!state.all.length) return;
  const saved = reviewStorage();
  const sample = seededSample(state.all, 50, 20261205);
  const lines = ["sample_order\tid\timdb_id\tenglish_title\thk_title\ttw_title\treview_result"];
  sample.forEach((row, index) => {
    lines.push([
      index + 1, row.id, row.imdb_id, row.source_text, row.hk_title, row.tw_title,
      saved[row.id] || ""
    ].map(value => String(value).replaceAll("\t", " ")).join("\t"));
  });
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/tab-separated-values;charset=utf-8" }));
  anchor.download = "fright-review-50.tsv";
  anchor.click();
  URL.revokeObjectURL(anchor.href);
}

async function init() {
  bindLanguageSwitch();
  applyLanguage();
  if (document.body.dataset.page === "home" || document.body.dataset.page === "review") {
    try {
      const response = await fetch("data/corpus.json");
      if (!response.ok) throw new Error(`Could not load corpus (${response.status})`);
      state.all = await response.json();
      if (document.body.dataset.page === "home") {
        if (!Number.isFinite(state.topCues)) state.topCues = 12;
        readUrlState();
        controlsFromState();
        bindControls();
        update();
      } else {
        renderReview();
        $("#review-export").addEventListener("click", exportReview);
        $("#review-clear").addEventListener("click", () => {
          localStorage.removeItem("fright-review-v1");
          renderReview();
        });
      }
    } catch (error) {
      const target = document.body.dataset.page === "home" ? $("#table-body") : $("#review-grid");
      if (target) target.innerHTML = `<p>${esc(error.message)}</p>`;
    }
  }
}

init();
