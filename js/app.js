const CUE_LABELS = {
  both: "Both markets",
  hk_only: "Hong Kong only",
  tw_only: "Taiwan only",
  neither: "Neither market"
};

const COPY = {
  en: {
    cueNames: CUE_LABELS,
    all: "All",
    entries: "entries",
    filteredBy: "Filtered by",
    noResults: "No titles match these filters.",
    page: "Page",
    of: "of",
    linkUpdated: "Share link updated",
    sourceText: "Original English title",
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
    sharedRun: "Longest shared CJK run",
    lengthGap: "HK minus TW title length",
    titleType: "Title type"
  },
  zh: {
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
    sharedRun: "最長共同中文字串",
    lengthGap: "香港片名長度減台灣片名長度",
    titleType: "作品類型"
  }
};

const state = {
  all: [],
  rows: [],
  q: "",
  cueMode: "all",
  checked: "all",
  sort: { key: "year", dir: "asc" },
  page: 1,
  pageSize: 12,
  lang: localStorage.getItem("fright-lang") || "en",
  market: "both",
  titleRegions: null,
  strategy: "all",
  coverage: "all",
  crossover: "",
  performancePath: "",
  grossChart: "bars",
  grossBasis: "per-million",
  populationByYear: {},
  scatterMetric: "log",
  shareMetric: "titles",
  chartFilm: null,
  ticketFilm: "tt1396484",
  grossOrder: "combined"
};

const siteRevision = new URL(document.currentScript.src).searchParams.get("v");
const page = document.body.dataset.page;
const corpusView = page === "explore" || page === "visualize";
const chartAnchors = ["#box-office-by-market", "#strategy-performance", "#rank-outcome-heatmap", "#strategy-proportions", "#strategy-pairs"];
function sitePageUrl(page, query = {}, hash = "") {
  const params = new URLSearchParams(query);
  if (siteRevision) params.set("v", siteRevision);
  return page + (params.size ? "?" + params : "") + hash;
}

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const t = key => COPY[state.lang][key] || key;
const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[ch]));
const norm = value => String(value || "").toLocaleLowerCase().normalize("NFKC");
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
  if (state.all.length && page === "home") {
    renderResearchAnswer();
    renderFilmTicket();
  }
  if (state.all.length && corpusView) {
    const strategyQuery = state.strategy !== "all" && STRATEGIES[state.strategy].slice(0, 2).includes(state.q);
    if (strategyQuery) state.q = strategyName(state.strategy);
    renderMarketControls();
    update();
  }
  if (page === "review") renderReview();
  if (page === "report") {
    if (state.all.length) {
      renderCorpusReport();
      renderManualReviewProgress();
    }
    renderWithinFilmRanks();
  }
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
  state.cueMode = params.get("cue") || "all";
  state.checked = params.get("checked") || "all";
  state.sort = { key: params.get("sort") || "year", dir: params.get("dir") || "asc" };
  state.page = Math.max(1, Number(params.get("page")) || 1);
  const currentStrategyKey = key => key === "retitling" ? "transcreation" : key;
  const strategy = currentStrategyKey(params.get("strategy"));
  if (strategy === "transcreation" && ["creative retitling", "adaptation and creative retitling", "改譯", "創意命名", "改譯/創意命名"].includes(norm(state.q).trim())) {
    state.q = strategyName(strategy);
  }
  if (MARKETS.includes(params.get("market"))) state.market = params.get("market");
  const regions = (params.get("titles") || "").split(",");
  if (regions.every(region => TITLE_REGIONS.includes(region))) {
    state.titleRegions = TITLE_REGIONS.filter(region => regions.includes(region));
  }
  if (params.get("coverage") === "both") state.coverage = "both";
  const crossover = (params.get("pair") || "").split("/").map(currentStrategyKey).join("/");
  if (strategy !== "uncoded" && Object.hasOwn(STRATEGIES, strategy)) state.strategy = strategy;
  if (/^[a-z]+\/[a-z]+$/.test(crossover) && crossover.split("/").every(key => Object.hasOwn(STRATEGIES, key))) state.crossover = crossover;
  if (params.get("order") === "gap") state.grossOrder = "gap";
  if (params.get("gross-chart") === "scatter" || (!params.has("gross-chart") && params.has("scatter-metric"))) {
    state.grossChart = "scatter";
  }
  if (["raw", "percentile"].includes(params.get("scatter-metric"))) state.scatterMetric = params.get("scatter-metric");
  if (params.get("gross-basis") === "usd" || !populationAvailable()) state.grossBasis = "usd";
  const shareMetric = params.get("shares") ?? params.get("sunburst");
  if (["gross", "compare"].includes(shareMetric)) state.shareMetric = "compare";
  const path = (params.get("path") || "").split("/");
  if (path.length === 3) path[1] = currentStrategyKey(path[1]);
  if (path.length === 3 && visibleMarkets().includes(path[0]) && Object.hasOwn(STRATEGIES, path[1]) && TIERS.includes(path[2])) state.performancePath = path.join("/");
}

function syncUrl() {
  const current = new URLSearchParams(location.search);
  const params = new URLSearchParams();
  if (siteRevision) params.set("v", siteRevision);
  if (state.q) params.set("q", state.q);
  if (state.cueMode !== "all") params.set("cue", state.cueMode);
  if (state.checked !== "all") params.set("checked", state.checked);
  if (state.sort.key !== "year" || state.sort.dir !== "asc") {
    params.set("sort", state.sort.key);
    params.set("dir", state.sort.dir);
  }
  if (state.page > 1) params.set("page", String(state.page));
  for (const key of ["strategy", "coverage"]) {
    if (state[key] !== "all") params.set(key, state[key]);
  }
  if (state.market !== "both") params.set("market", state.market);
  if (state.titleRegions) params.set("titles", state.titleRegions.join(","));
  if (state.grossOrder !== "combined") params.set("order", state.grossOrder);
  if (state.crossover && state.market === "both") params.set("pair", state.crossover);
  if (state.performancePath) params.set("path", state.performancePath);
  if (state.grossChart !== "bars" || state.scatterMetric !== "log") params.set("gross-chart", state.grossChart);
  if (state.grossBasis !== "per-million") params.set("gross-basis", state.grossBasis);
  if (state.scatterMetric !== "log") params.set("scatter-metric", state.scatterMetric);
  if (state.shareMetric !== "titles") params.set("shares", state.shareMetric);
  let hash = location.hash;
  if (page === "visualize" && (!hash || hash === "#strategy-performance")) {
    const legacy = current.get("strategy-view");
    if (legacy === "matrix" || legacy === "flow") hash = "#strategy-pairs";
    if (legacy === "shares" || (!hash && state.shareMetric === "compare")) hash = "#strategy-proportions";
  }
  if (["#horror-keywords", "#domestication-formulas"].includes(hash)) hash = "#film-titles";
  const next = `${location.pathname}${params.toString() ? `?${params}` : ""}${hash}`;
  history.replaceState(null, "", next);
  for (const link of $$("[data-corpus-page]")) {
    link.href = sitePageUrl(link.dataset.corpusPage, params, link.dataset.corpusAnchor || "");
  }
  const status = $("#share-status");
  if (status) {
    status.textContent = t("linkUpdated");
    clearTimeout(syncUrl.timer);
    syncUrl.timer = setTimeout(() => { status.textContent = ""; }, 1200);
  }
}

function controlsFromState() {
  if ($("#search")) $("#search").value = state.q;
  if ($("#cue-mode")) $("#cue-mode").value = state.cueMode;
  if ($("#checked")) $("#checked").value = state.checked;
  $("#market").value = state.market;
  updateTitleRegionControls();
  $("#strategy").value = state.strategy;
  $("#coverage").value = state.coverage;
  if (page !== "visualize") return;
  $("#gross-order").value = state.grossOrder;
  $$("#gross-chart input").forEach(input => { input.checked = input.value === state.grossChart; });
  $("#gross-basis").value = state.grossBasis;
  $("#gross-basis").disabled = !populationAvailable();
  $("#scatter-metric").value = state.scatterMetric;
  $$("#share-metric input").forEach(input => { input.checked = input.value === state.shareMetric; });
}

function filteredRows() {
  const query = norm(state.q);
  return state.all.filter(row => {
    const searchText = [
      row.source_text, row.year, row.imdb_id, ...genresOf(row).flatMap(genre => [genre, GENRES_ZH[genre]]),
      ...visibleMarkets().flatMap(market => STRATEGIES[strategyFor(row, market)].slice(0, 2)),
      row.cn_title,
      ...visibleMarkets().flatMap(market => [row[market + "_title"], row[market + "_cue_terms"]])
    ].join(" ");
    return (!query || norm(searchText).includes(query))
      && (state.cueMode === "all" || cueMode(row) === state.cueMode)
      && (state.checked === "all" || row.human_checked === state.checked)
      && (state.strategy === "all" || visibleMarkets().some(market => strategyFor(row, market) === state.strategy))
      && (state.coverage === "all" || MARKETS.every(market =>
        grossFor(row, market) > 0 || row[market + "_official"]?.gross > 0))
      && visibleMarkets().some(market => matchesPerformancePath(row, market))
      && (state.market !== "both" || !state.crossover || state.crossover === row.hk_strategy + "/" + row.tw_strategy);
  });
}

function update() {
  document.body.dataset.market = state.market;
  state.rows = filteredRows();
  state.page = Math.min(state.page, Math.max(1, Math.ceil(state.rows.length / state.pageSize)));
  $("#result-count").textContent = state.rows.length;
  const tags = [];
  if (state.q) tags.push(`“${state.q}”`);
  if (state.cueMode !== "all") tags.push(COPY[state.lang].cueNames[state.cueMode]);
  if (state.checked !== "all") tags.push(`${t("checked")}: ${t(state.checked)}`);
  if (state.strategy !== "all") tags.push(strategyName(state.strategy));
  if (state.coverage === "both") tags.push($("#coverage").selectedOptions[0].textContent);
  if (state.crossover) tags.push(state.crossover.split("/").map(key => strategyName(key)).join(" / "));
  if (state.performancePath) {
    const [market, strategy, tier] = state.performancePath.split("/");
    tags.push([t(market), strategyName(strategy), tierName(tier)].join(" → "));
  }
  $("#active-filters").textContent = tags.join(" · ");
  if (page === "visualize") {
    renderRevenueChart();
    renderStrategyCharts();
  } else {
    renderTable();
  }
  syncUrl();
}

function bindControls() {
  $("#search").addEventListener("input", event => {
    state.q = event.target.value;
    state.chartFilm = null;
    state.page = 1;
    update();
  });
  $("#checked").addEventListener("change", event => {
    state.checked = event.target.value;
    state.page = 1;
    update();
  });
  $("#reset").addEventListener("click", () => {
    state.q = "";
    state.cueMode = "all";
    state.checked = "all";
    state.strategy = state.coverage = "all";
    state.market = "both";
    state.titleRegions = null;
    state.crossover = "";
    state.performancePath = "";
    state.grossChart = "bars";
    state.grossBasis = populationAvailable() ? "per-million" : "usd";
    state.scatterMetric = "log";
    state.shareMetric = "titles";
    state.chartFilm = null;
    state.grossOrder = "combined";
    state.sort = { key: "year", dir: "asc" };
    state.page = 1;
    controlsFromState();
    update();
  });
  $("#title-regions")?.addEventListener("change", () => {
    state.titleRegions = $$("[name=title-region]:checked").map(input => input.value);
    updateTitleRegionControls();
    renderTable();
    syncUrl();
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
  $("#prev-page")?.addEventListener("click", () => {
    if (state.page > 1) {
      state.page -= 1;
      renderTable();
      syncUrl();
    }
  });
  $("#next-page")?.addEventListener("click", () => {
    const pages = Math.max(1, Math.ceil(state.rows.length / state.pageSize));
    if (state.page < pages) {
      state.page += 1;
      renderTable();
      syncUrl();
    }
  });
  $("#export")?.addEventListener("click", exportCsv);
  $$("[data-close]").forEach(el => el.addEventListener("click", closeDrawer));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") closeDrawer();
  });
}

function updateTitleRegionControls() {
  const regions = shownTitleRegions();
  for (const input of $$("[name=title-region]")) {
    input.checked = regions.includes(input.value);
    input.disabled = input.checked && regions.length === 1;
  }
}

function renderTable() {
  const body = $("#table-body");
  if (!body) return;
  const regions = shownTitleRegions();
  const markets = regions.filter(region => MARKETS.includes(region));
  const showMainland = regions.includes("cn");
  $$("[data-market-heading]").forEach(th => { th.hidden = !regions.includes(th.dataset.marketHeading); });
  $("#title-strategy-heading").hidden = !markets.length;
  if (TITLE_REGIONS.some(region => state.sort.key === region + "_title" && !regions.includes(region))) {
    state.sort = { key: "year", dir: "asc" };
  }
  const rows = [...state.rows].sort((left, right) => {
    const a = left[state.sort.key];
    const b = right[state.sort.key];
    const [first, second] = typeof a === "number" ? [a, b] : [norm(a), norm(b)];
    return (first > second ? 1 : first < second ? -1 : 0) * (state.sort.dir === "asc" ? 1 : -1);
  });
  const pages = Math.max(1, Math.ceil(rows.length / state.pageSize));
  state.page = Math.min(state.page, pages);
  const start = (state.page - 1) * state.pageSize;
  const view = rows.slice(start, start + state.pageSize);
  body.innerHTML = view.length ? view.map(row => `<tr${state.chartFilm === row.id ? ' class="chart-selected"' : ""}>
    <td>${row.year}</td>
    <td><button class="title-button" data-id="${row.id}">${esc(row.source_text)}</button></td>
    ${markets.map(market => `<td class="zh-cell" data-market-cell="${market}">${marketTitle(row, market)}</td>`).join("")}
    ${showMainland ? `<td class="zh-cell" data-reference-title="cn" lang="zh-Hans">${esc(row.cn_title || "—")}</td>` : ""}
    ${markets.length ? `<td>${markets.map(market => strategyName(strategyFor(row, market), true)).join(" / ")}</td>` : ""}
    <td>${esc(genresOf(row).map(genreName).join(" · "))}</td>
    <td><span class="pill ${row.human_checked === "no" ? "no" : ""}">${esc(t(row.human_checked === "yes" ? "yes" : "no"))}</span></td>
  </tr>`).join("") : `<tr><td colspan="${4 + regions.length + Number(markets.length > 0)}">${esc(t("noResults"))}</td></tr>`;
  $$(".title-button", body).forEach(button => button.addEventListener("click", () => openEntry(Number(button.dataset.id))));
  $("#page-info").textContent = `${t("page")} ${state.page} ${t("of")} ${pages} · ${rows.length}`;
  $("#prev-page").disabled = state.page <= 1;
  $("#next-page").disabled = state.page >= pages;
}

function mainlandReference(row) {
  if (!row.cn_title) return esc(local("No title on record", "暫無片名紀錄"));
  return `<span lang="zh-Hans">${esc(row.cn_title)}</span> · <a href="${esc(row.cn_title_source)}"
    target="_blank" rel="noopener">${esc(row.cn_title_provider)}</a> (${esc(row.cn_title_snapshot)})`;
}

function regionalTitleSource(row, market) {
  const url = row[market + "_title_source"];
  return url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(row[market + "_title_provider"])}</a>` : "";
}

function strategyDefinitionLink(row, market) {
  const key = strategyFor(row, market);
  const label = esc(strategyName(key));
  return key === "uncoded" ? label : `<a href="${esc(sitePageUrl("codebook.html", {}, "#" + key))}">${label}</a>`;
}

function openEntry(id, compareTitles = false) {
  const row = state.all.find(item => item.id === id);
  if (!row) return;
  $("#drawer-id").textContent = `#${row.id} · ${row.year}`;
  $("#drawer-title").textContent = row.source_text;
  const markets = visibleMarkets();
  const titleRegions = state.titleRegions ?? (compareTitles ? TITLE_REGIONS : shownTitleRegions());
  const adjusted = markets.filter(market => Number.isFinite(grossPerMillion(row, market)));
  const exploreLink = page === "visualize"
    ? `<p><a href="${esc(sitePageUrl("explore.html", new URLSearchParams(location.search), "#film-titles"))}">${local("View this film in Explore", "在探索頁查看這部電影")}</a></p>`
    : "";
  $("#drawer-body").innerHTML = `${exploreLink}<div class="drawer-pair ${titleRegions.length === 3 ? "three-titles" : titleRegions.length === 1 ? "single-market" : ""}">
    ${titleRegions.map(region => region === "cn"
      ? `<div><small>${local("Mainland China · reference", "中國內地（參考）")}</small><strong>${mainlandReference(row)}</strong></div>`
      : `<div><small>${t(region)}</small><strong>${marketTitle(row, region)}</strong>${regionalTitleSource(row, region)}</div>`).join("")}
  </div><dl>
    ${titleRegions.some(region => MARKETS.includes(region)) ? `<dt>${local("Translation strategy", "翻譯策略")}</dt><dd>${titleRegions.filter(region => MARKETS.includes(region)).map(market => {
      const checked = row[`${market}_strategy_human_checked`] === "yes";
      return `${t(market)} · ${strategyDefinitionLink(row, market)}${checked ? ` <span class="pill">${local("Strategy reviewed", "策略已人工核查")}</span>` : ""}`;
    }).join("<br>")}</dd>` : ""}
    <dt>${local("Genre and subgenre", "類型及次類型")}</dt><dd>${esc(genresOf(row).map(genreName).join(" · "))}</dd>
    <dt>${local("Box Office Mojo gross", "Box Office Mojo 票房")}</dt><dd>${markets.map(market => usd(grossFor(row, market))).join(" / ")}${row.box_office_source ? ` · <a href="${esc(row.box_office_source)}">Box Office Mojo</a>` : ""}</dd>
    ${adjusted.length ? `<dt>${local("Box office per million residents", "每百萬人口票房")}</dt><dd>
      ${adjusted.map(market => `${t(market)} ${usd(grossPerMillion(row, market))}`).join(" · ")}<br>
      <a href="https://population.un.org/wpp/">${local("UN population figures", "聯合國人口數據")}</a> · ${row.year}</dd>` : ""}
    ${renderOfficialGrosses(row)}
    <dt>${t("year")}</dt><dd>${row.year}</dd>
    <dt>${t("titleType")}</dt><dd>${esc(row.title_type)}</dd>
    <dt>${t("cues")}</dt><dd>${markets.map(market => esc(row[market + "_cue_terms"] || "—")).join(" / ")}</dd>
    ${state.market === "both" ? `<dt>${t("sharedRun")}</dt><dd>${row.shared_run}</dd>
    <dt>${t("lengthGap")}</dt><dd>${row.length_gap > 0 ? "+" : ""}${row.length_gap}</dd>` : ""}
    <dt>${t("checked")}</dt><dd>${t(row.human_checked)}</dd>
    <dt>${local("English original source", "英文原片名來源")}</dt><dd><a href="${esc(row.original_title_source || `https://www.imdb.com/title/${row.imdb_id}/releaseinfo/`)}" target="_blank" rel="noopener">${local("Original-title record", "原名紀錄")} · ${esc(row.imdb_id)}</a></dd>
  </dl>`;
  if (!$("#drawer").classList.contains("open")) state.drawerTrigger = document.activeElement;
  $("#drawer").classList.add("open");
  $("#drawer").setAttribute("aria-hidden", "false");
  $(".drawer-close").focus();
}

function closeDrawer() {
  const drawer = $("#drawer");
  if (!drawer?.classList.contains("open")) return;
  drawer.classList.remove("open");
  drawer.setAttribute("aria-hidden", "true");
  state.drawerTrigger?.focus();
}

function exportCsv() {
  const markets = visibleMarkets();
  const officialFields = ["currency", "gross", "source_title", "release_date", "data_as_of", "source_url", "source_reference"];
  const fields = ["id", "imdb_id", "source_text", "target_text", "source", "category",
    "human_checked", "title_review_outcome", "unit", "key_term", "year", "title_type", "subgenres", "notes", "original_title_source"];
  for (const region of markets) {
    fields.push(`${region}_title`, `${region}_title_source`, `${region}_title_provider`, `${region}_strategy`, `${region}_horror_cue`, `${region}_gross_usd`);
    fields.push(`${region}_strategy_human_checked`);
    fields.push(`${region}_population`, `${region}_gross_usd_per_million`);
    fields.push(...officialFields.map(field => `${region}_official_${field}`));
  }
  fields.push("box_office_source", "box_office_retrieved");
  if (state.market === "both") {
    fields.push("shared_run");
  }
  fields.push("cn_title", "cn_title_source", "cn_title_provider", "cn_title_snapshot", "cn_title_aka_order");
  const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const csv = [
    fields.join(","),
    ...state.rows.map(row => {
      const record = {
        ...row,
        target_text: state.market === "both" ? row.target_text : row[state.market + "_title"],
        subgenres: row.subgenres.join("|")
      };
      for (const region of markets) {
        const code = strategyFor(row, region);
        record[`${region}_strategy`] = code === "borrowing" ? "transliteration" : code;
        record[`${region}_strategy_human_checked`] = row[`${region}_strategy_human_checked`] ?? "no";
        record[`${region}_population`] = state.populationByYear[row.year]?.[region];
        record[`${region}_gross_usd_per_million`] = grossPerMillion(row, region);
        for (const field of officialFields) {
          record[`${region}_official_${field}`] = row[`${region}_official`]?.[field];
        }
      }
      record.category = JSON.stringify(Object.fromEntries(markets.map(region => [region, record[`${region}_strategy`]])));
      return fields.map(field => quote(record[field])).join(",");
    })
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

function reviewEntry(saved, id) {
  const entry = saved[id];
  return typeof entry === "string" ? { status: entry, note: "" } : entry || { status: "", note: "" };
}

function reviewUnfinished(entry) {
  return !entry.status || MARKETS.some(market => !entry[market + "Strategy"]);
}

function strategyFlagged(value) {
  return Boolean(value && value !== "correct");
}

function sourceCheckMarkup(check) {
  if (!check) return "";
  const labels = {
    exact: local("Exact match", "完全相同"),
    variant: local("Formatting variant", "格式差異"),
    different: local("Source title differs", "來源片名有異"),
    unresolved: local("Evidence pending", "待找來源")
  };
  return `<div class="source-check-list">
    <h5>${local("Source comparison", "來源比對")}</h5>
    ${Object.entries(check.titles).map(([market, result]) => {
      const label = { en: local("English", "英文"), hk: t("hk"), tw: t("tw") }[market];
      const evidence = result.evidence.map(item => `<li data-evidence-relation="${item.relation}">
        <span lang="${market === "en" ? "en" : "zh-Hant"}">${esc(item.title)}</span>
        <a href="${esc(item.url)}" target="_blank" rel="noopener">${esc(item.source)}</a>
        <small>${esc(item.context)}</small>
      </li>`).join("");
      return `<section class="source-check" data-source-status="${result.status}">
        <div><strong>${label}</strong> <span class="source-check-status">${labels[result.status]}</span></div>
        ${evidence ? `<ul>${evidence}</ul>` : ""}
      </section>`;
    }).join("")}
  </div>`;
}

function updateReviewPosition() {
  const cards = $$(".review-card");
  const index = Math.min(cards.length - 1, state.reviewPosition);
  for (const [position, card] of cards.entries()) {
    card.hidden = !state.reviewShowAll && position !== index;
  }
  $("#review-grid").classList.toggle("review-single", !state.reviewShowAll);
  $("#review-prev").disabled = index <= 0;
  $("#review-next").disabled = index >= cards.length - 1;
  $("#review-jump").value = String(index);
  $("#review-show-all").checked = state.reviewShowAll;
  $("#review-position").textContent = state.reviewShowAll ? local(`Showing all ${cards.length} films`, `顯示全部 ${cards.length} 部電影`)
    : local(`Film ${index + 1} of ${cards.length}`, `第 ${index + 1} 部，共 ${cards.length} 部`);
}

function bindReviewNavigation() {
  const params = new URLSearchParams(location.search);
  const position = Number.parseInt(params.get("film"), 10);
  state.reviewPosition = Number.isInteger(position) ? Math.min(49, Math.max(0, position - 1)) : 0;
  state.reviewShowAll = params.get("view") === "all";
  const move = () => {
    const next = new URLSearchParams();
    if (state.reviewPosition) next.set("film", state.reviewPosition + 1);
    if (state.reviewShowAll) next.set("view", "all");
    history.replaceState(null, "", location.pathname + (next.size ? "?" + next : ""));
    updateReviewPosition();
  };
  $("#review-prev").addEventListener("click", () => {
    state.reviewPosition -= 1;
    move();
  });
  $("#review-next").addEventListener("click", () => {
    state.reviewPosition += 1;
    move();
  });
  $("#review-next-unchecked").addEventListener("click", () => {
    const cards = $$(".review-card");
    const saved = reviewStorage();
    const unchecked = [...cards.slice(state.reviewPosition + 1), ...cards.slice(0, state.reviewPosition + 1)]
      .find(card => reviewUnfinished(reviewEntry(saved, card.dataset.id)));
    if (!unchecked) return;
    state.reviewPosition = cards.indexOf(unchecked);
    move();
    unchecked.scrollIntoView({ block: "start" });
  });
  $("#review-jump").addEventListener("change", event => {
    state.reviewPosition = Number(event.target.value);
    move();
    if (state.reviewShowAll) $$(".review-card")[state.reviewPosition].scrollIntoView({ block: "start" });
  });
  $("#review-show-all").addEventListener("change", event => {
    state.reviewShowAll = event.target.checked;
    move();
  });
}

function journalMarketSource(row, market) {
  const check = state.reviewAudit?.byId.get(row.imdb_id)?.titles[market];
  const evidence = check?.corpus_title === row[market + "_title"] ? check.evidence : [];
  const match = evidence.find(item => item.relation === "exact" || item.relation === "variant");
  if (match) return { url: match.url, label: match.source };
  if (row[market + "_title_source"]) {
    return { url: row[market + "_title_source"], label: row[market + "_title_provider"] };
  }
  return {
    url: `https://www.imdb.com/title/${row.imdb_id}/releaseinfo/`,
    label: local(`Check the ${t(market)} listing on IMDb`, `到 IMDb 核對${t(market)}片名`),
  };
}

function renderReview() {
  const grid = $("#review-grid");
  if (!grid || !state.all.length) return;
  const sample = seededSample(state.all, 50, 20261205);
  const saved = reviewStorage();
  const audit = state.reviewAudit;
  $("#journal-nav").hidden = false;
  $("#review-jump").innerHTML = sample.map((row, index) =>
    `<option value="${index}">${index + 1}. ${esc(row.source_text)}</option>`).join("");
  if (audit) {
    $("#source-check-summary").textContent = local(
      `Original-title and release evidence where available. Record your own decisions below.`,
      `附可取得的原片名和發行來源。請在下方記錄你的核查結果。`);
  }
  const labels = {
    "": local("Not checked", "未核查"),
    correct: local("All three titles correct", "三個片名均正確"),
    error: local("Error found", "發現錯誤"),
    unresolved: local("Source could not confirm the title", "來源不足以核實")
  };
  grid.innerHTML = sample.map((row, index) => {
    const entry = reviewEntry(saved, row.id);
    const wikidata = row.source.match(/Wikidata (Q\d+)/)?.[1];
    return `<article class="review-card" data-id="${row.id}">
      <h4>${index + 1}. ${esc(row.source_text)} <span class="pill">${row.year}</span></h4>
      ${row.title_review_outcome && row.human_checked === "yes" ? `<p><span class="pill">${local("Verified in the shared corpus", "已在共用語料核實")}</span></p>` : ""}
      ${MARKETS.map(market => {
        const source = journalMarketSource(row, market);
        return `<p data-review-market="${market}"><strong>${t(market)}</strong> <span class="zh-cell" lang="zh-Hant">${esc(row[market + "_title"])}</span> · ${strategyDefinitionLink(row, market)} · <a href="${esc(source.url)}" target="_blank" rel="noopener">${esc(source.label)}</a></p>`;
      }).join("")}
      <p><a href="https://www.imdb.com/title/${esc(row.imdb_id)}/releaseinfo/" target="_blank" rel="noopener">${local("IMDb alternate titles", "IMDb 其他片名")}</a>
        ${row.original_title_source ? ` · <a href="${esc(row.original_title_source)}" target="_blank" rel="noopener">${local("English original evidence", "英文原名證據")}</a>` : ""}
        ${wikidata ? ` · <a href="https://www.wikidata.org/wiki/${wikidata}" target="_blank" rel="noopener">Wikidata ${wikidata}</a>` : ""}
        · <a href="${esc(sitePageUrl("explore.html", { q: row.imdb_id }, "#film-titles"))}">${local("View in Explore", "到探索頁查看")}</a></p>
      ${row.cn_title ? `<p>${local("Mainland China reference", "中國內地參考片名")} · ${mainlandReference(row)}</p>` : ""}
      ${(() => {
        const check = audit?.byId.get(row.imdb_id);
        if (!check) return "";
        const titles = Object.fromEntries(Object.entries(check.titles).filter(([market, evidence]) =>
          evidence.corpus_title === row[reviewTitleField(market)]));
        return Object.keys(titles).length ? sourceCheckMarkup({ ...check, titles }) : "";
      })()}
      <fieldset class="review-section">
        <legend>${local("Title check", "片名核查")}</legend>
        <label>${local("Are the three titles correct?", "三個片名是否正確？")}
          <select class="review-status" data-review-field="status">
            ${Object.entries(labels).map(([value, label]) => `<option value="${value}" ${entry.status === value ? "selected" : ""}>${label}</option>`).join("")}
          </select>
        </label>
        <div class="review-market-fields">
          ${TITLE_REVIEW_MARKETS.map(market => {
            const key = proposedTitleField(market);
            return `<label>${market === "en" ? local("English original", "英文原名") : t(market)} · ${local("replacement title", "更正片名")}
              <input class="review-note" type="text" data-review-field="${key}" value="${esc(entry[key])}">
            </label>`;
          }).join("")}
        </div>
        <label>${local("Title notes", "片名筆記")}
          <textarea class="review-note" data-review-field="note" rows="2" placeholder="${local("Give the corrected title and its market", "填寫更正後的片名和適用地區")}">${esc(entry.note)}</textarea>
        </label>
        <label>${local("Title correction source URL", "片名更正來源網址")}
          <input class="review-note" type="url" data-review-field="titleSource" value="${esc(entry.titleSource)}">
        </label>
      </fieldset>
      <fieldset class="review-section">
        <legend>${local("Strategy check", "策略核查")}</legend>
        <div class="review-market-fields">
          ${MARKETS.map(market => {
            const field = market + "Strategy";
            const evidence = market + "StrategySource";
            const options = [
              ["", local("Not checked", "未核查")],
              ["correct", local("Current strategy is correct", "現有策略正確")],
              ["error", local("Incorrect · category to be decided", "策略錯誤 · 待定分類")],
              ...Object.keys(STRATEGIES).filter(key => key !== "uncoded" && (key !== strategyFor(row, market) || entry[field] === key))
                .map(key => [key, local(`Change to ${strategyName(key)}`, `改為${strategyName(key)}`)]),
            ];
            return `<div>
              <label>${t(market)} · ${local("strategy decision", "策略判定")}
                <select data-review-field="${field}">
                  ${options.map(([value, label]) => `<option value="${value}" ${entry[field] === value ? "selected" : ""}>${esc(label)}</option>`).join("")}
                </select>
              </label>
              <label>${t(market)} · ${local("strategy evidence URL", "策略證據網址")}
                <input class="review-note" type="url" data-review-field="${evidence}" value="${esc(entry[evidence])}">
              </label>
            </div>`;
          }).join("")}
        </div>
        <label>${local("Why does this strategy fit?", "為甚麼這個分類合適？")}
          <textarea class="review-note" data-review-field="strategyNote" rows="2" placeholder="${local("Name the market, point to the wording, and explain how it fits the codebook rule.", "註明香港或台灣，指出片名的關鍵字詞，並說明如何符合判斷規則。")}">${esc(entry.strategyNote)}</textarea>
        </label>
      </fieldset>
    </article>`;
  }).join("");
  const refresh = () => {
    const savedEntries = reviewStorage();
    const entries = sample.map(row => reviewEntry(savedEntries, row.id));
    $("#review-complete").textContent = sample.filter((row, index) => row.human_checked === "yes" ||
      ["correct", "error"].includes(entries[index].status)).length;
    $("#review-errors").textContent = entries.filter(({ status }) => status === "error").length;
    $("#review-unresolved").textContent = entries.filter(({ status }) => status === "unresolved").length;
    $("#review-strategy-errors").textContent = entries.reduce((count, entry) =>
      count + MARKETS.filter(market => strategyFlagged(entry[market + "Strategy"])).length, 0);
    $("#review-next-unchecked").disabled = !entries.some(reviewUnfinished);
    $("#review-clear").disabled = entries.every(entry => Object.values(entry).every(value => !value.trim()));
  };
  $$(".review-card", grid).forEach(card => {
    const fields = $$("[data-review-field]", card);
    const save = () => {
      const data = reviewStorage();
      const id = card.dataset.id;
      const review = Object.fromEntries(fields.map(field => [field.dataset.reviewField, field.value]));
      if (Object.values(review).some(value => value.trim())) data[id] = review;
      else delete data[id];
      localStorage.setItem("fright-review-v1", JSON.stringify(data));
      refresh();
    };
    for (const field of fields) field.addEventListener(field.tagName === "SELECT" ? "change" : "input", save);
  });
  refresh();
  updateReviewPosition();
}

function reviewChecklistRecords(sample) {
  const saved = reviewStorage();
  const headers = [
    "sample_order", "id", "imdb_id", "english_title", "english_source",
    ...MARKETS.flatMap(market => [
      "title", "strategy", "title_source", "strategy_review", "proposed_strategy",
      "codebook_rule", "strategy_correction_source"
    ].map(field => market + "_" + field)),
    "title_review", ...TITLE_REVIEW_MARKETS.map(proposedTitleField), "title_correction_notes", "title_correction_source", "strategy_notes",
  ];
  return sample.map((row, index) => {
    const entry = reviewEntry(saved, row.id);
    const values = [
      index + 1, row.id, row.imdb_id, row.source_text,
      row.original_title_source || `https://www.imdb.com/title/${row.imdb_id}/releaseinfo/`,
      ...MARKETS.flatMap(market => {
        const current = strategyFor(row, market);
        const review = entry[market + "Strategy"];
        const proposed = Object.hasOwn(STRATEGIES, review) && review !== "uncoded" ? review : "";
        const rule = proposed || current;
        return [
          row[market + "_title"], STRATEGIES[current][0], journalMarketSource(row, market).url,
          strategyFlagged(review) ? "incorrect" : review, proposed ? STRATEGIES[proposed][0] : "",
          rule === "uncoded" ? "" : new URL(sitePageUrl("codebook.html", {}, "#" + rule), location.href).href,
          entry[market + "StrategySource"],
        ];
      }),
      entry.status, ...TITLE_REVIEW_MARKETS.map(market => entry[proposedTitleField(market)]), entry.note, entry.titleSource, entry.strategyNote,
    ];
    return Object.fromEntries(headers.map((header, i) => [header, values[i] ?? ""]));
  });
}

function exportReview() {
  if (!state.all.length) return;
  const records = reviewChecklistRecords(seededSample(state.all, 50, 20261205));
  const lines = [Object.keys(records[0]).join("\t"), ...records.map(record =>
    Object.values(record).map(value => String(value).replace(/[\t\r\n]+/g, " ")).join("\t"))];
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/tab-separated-values;charset=utf-8" }));
  anchor.download = "fright-review-50.tsv";
  anchor.click();
  URL.revokeObjectURL(anchor.href);
}

async function loadMarketEvidence() {
  const response = await fetch("data/market-evidence.json", { cache: "no-store" });
  if (!response.ok) throw new Error(`Could not load market evidence (${response.status})`);
  return response.json();
}

async function init() {
  bindLanguageSwitch();
  applyLanguage();
  if (page === "home") {
    const params = new URLSearchParams(location.search);
    const hash = location.hash;
    const legacyExplore = ["#explore", "#film-titles", "#horror-keywords", "#domestication-formulas"].includes(hash);
    const chartView = chartAnchors.includes(hash) || (!hash && ["gross-chart", "scatter-metric", "shares", "sunburst", "strategy-view"].some(key => params.has(key)));
    if (chartView || legacyExplore || (!hash && ["q", "checked", "strategy", "pair", "coverage", "market"].some(key => params.has(key)))) {
      location.replace(sitePageUrl(chartView ? "visualize.html" : "explore.html", params, hash));
      return;
    }
  }
  if (page === "report") {
    const params = new URLSearchParams(location.search);
    const scenario = $("#paired-rank-scenario");
    const pair = $("#paired-rank-pair");
    if ([...scenario.options].some(option => option.value === params.get("rank-basis"))) {
      scenario.value = params.get("rank-basis");
    }
    for (const input of [scenario, pair]) {
      input.addEventListener("change", () => {
        renderWithinFilmRanks();
        const url = new URL(location.href);
        url.searchParams.set("rank-basis", scenario.value);
        url.searchParams.set("rank-pair", pair.value);
        history.replaceState(null, "", url);
      });
    }
    try {
      const [evidence, corpus, population] = await Promise.all([
        loadMarketEvidence(),
        fetch("data/corpus.json", { cache: "no-store" }).then(response => response.json()),
        fetch("data/population.json").then(response => response.ok ? response.json() : null),
      ]);
      state.populationByYear = population?.years ?? {};
      state.all = applyApprovedReviews(corpus.map(row => ({ ...row, ...evidence[row.imdb_id] })));
      renderManualReviewProgress();
      preparePerformance();
      renderCorpusReport();
      renderWithinFilmRanks();
    } catch (error) {
      $("#paired-rank-results").textContent = local("The paired comparison could not load.", "未能載入配對比較。");
      console.warn(error.message);
    }
    return;
  }
  if (page === "home" || corpusView || page === "review") {
    try {
      const response = await fetch("data/corpus.json", { cache: "no-store" });
      if (!response.ok) throw new Error(`Could not load corpus (${response.status})`);
      state.all = await response.json();
      const byId = await loadMarketEvidence();
      const mainland = await fetch("data/mainland-titles.json");
      if (!mainland.ok) throw new Error(`Could not load reference titles (${mainland.status})`);
      const mainlandById = await mainland.json();
      state.all = state.all.map(row => ({
        hk_strategy: "uncoded", tw_strategy: "uncoded", subgenres: [],
        ...row, ...byId[row.imdb_id], ...mainlandById[row.imdb_id]
      }));
      state.all = applyApprovedReviews(state.all);
      if (page === "home" || corpusView) {
        try {
          const population = await fetch("data/population.json");
          if (population.ok) state.populationByYear = (await population.json()).years;
        } catch (error) {
          console.warn(error.message);
        }
        if (page === "home") {
          renderResearchAnswer();
          $("#draw-film-ticket").addEventListener("click", drawFilmTicket);
          renderFilmTicket();
        } else {
          readUrlState();
          preparePerformance();
          renderMarketControls();
          bindControls();
          bindMarketControls();
          if (page === "visualize") {
            bindPerformanceControls();
            bindTreemapControls();
          }
          update();
        }
        document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: "instant" });
      } else {
        try {
          const response = await fetch("data/journal-title-audit.json", { cache: "no-store" });
          if (response.ok) {
            const audit = await response.json();
            state.reviewAudit = { ...audit, byId: new Map(audit.films.map(row => [row.imdb_id, row])) };
          }
        } catch {
          // The personal worksheet remains available when the source pre-check is unavailable.
        }
        bindReviewNavigation();
        bindReviewImport();
        renderReview();
        $("#review-export").addEventListener("click", exportReview);
        $("#review-clear").addEventListener("click", () => {
          if (!confirm(local("Clear the saved decisions and notes for this 50-film checklist?", "要清除這份 50 部電影清單的判斷和筆記嗎？"))) return;
          const saved = reviewStorage();
          for (const row of seededSample(state.all, 50, 20261205)) delete saved[row.id];
          localStorage.setItem("fright-review-v1", JSON.stringify(saved));
          renderReview();
        });
      }
    } catch (error) {
      const target = { home: "#research-answer-evidence", explore: "#table-body", visualize: "#box-office", review: "#review-grid" }[page];
      if (target) $(target).textContent = error.message;
    }
  }
}

window.addEventListener("storage", event => {
  if (event.key === APPROVED_REVIEW_KEY && (corpusView || page === "home" || page === "report")) location.reload();
  if (event.key === "fright-review-v1" && page === "report" && state.all.length) renderManualReviewProgress();
});

init();
