const STRATEGIES = {
  literal: ["Literal translation", "直譯", "Literal", "直譯"],
  borrowing: ["Transliteration", "音譯", "Translit.", "音譯"],
  explicitation: ["Explicitation", "顯化", "Explicitation", "顯化"],
  transcreation: ["Transcreation", "創譯", "Transcreation", "創譯"],
  domestication: ["Domestication", "歸化", "Domestication", "歸化"],
  uncoded: ["Uncoded", "待編碼", "Uncoded", "待編碼"]
};
const STRATEGY_COLORS = {
  literal: "#82bfb3",
  borrowing: "#a7a6de",
  explicitation: "#ffc187",
  transcreation: "#e7a1cc",
  domestication: "#b9c782",
  uncoded: "#aaa0ac"
};

const GENRES_ZH = {
  "Supernatural / paranormal": "超自然／靈異",
  Psychological: "心理恐怖",
  Slasher: "砍殺",
  "Body horror": "身體恐怖",
  "Monster / creature feature": "怪物／異獸",
  "Sci-fi horror": "科幻恐怖",
  "Folk horror": "民俗恐怖",
  "Found footage": "尋獲影片",
  "Splatter / gore": "血腥恐怖",
  "Comedy horror": "恐怖喜劇",
  Thriller: "驚悚片",
  Mystery: "懸疑片",
  "Dark fantasy": "暗黑奇幻",
  Unclassified: "待分類"
};
const ADJACENT_GENRES = ["Thriller", "Mystery", "Dark fantasy"];
const HORROR_SUBGENRES = Object.keys(GENRES_ZH).filter(name => ![...ADJACENT_GENRES, "Unclassified"].includes(name));
const hasHorrorTag = row => (row.subgenres ?? []).some(name => HORROR_SUBGENRES.includes(name));

const MARKETS = ["hk", "tw"];
const TITLE_REGIONS = [...MARKETS, "cn"];
const visibleMarkets = () => state.market === "both" ? MARKETS : [state.market];
const shownTitleRegions = () => state.titleRegions ?? [...visibleMarkets(), "cn"];
const strategyFor = (row, market) => row[market + "_strategy"];
const hasCodedStrategies = row => MARKETS.every(market => strategyFor(row, market) !== "uncoded");
const grossFor = (row, market) => row[market + "_gross_usd"];
const hasUsd = (row, market) => Number.isFinite(grossFor(row, market));

function marketTitle(row, market) {
  const active = state.strategy !== "all";
  const matched = active && strategyFor(row, market) === state.strategy;
  const style = active ? (matched ? " strategy-match" : " strategy-dim") : "";
  return `<span lang="zh-Hant" class="local-title${style}">${esc(row[market + "_title"])}</span>`;
}

const local = (en, zh) => state.lang === "zh" ? zh : en;
const strategyName = (key, short = false) => STRATEGIES[key][(short ? 2 : 0) + (state.lang === "zh" ? 1 : 0)];
const genreName = name => local(name, GENRES_ZH[name] || name);
const explorerSearchUrl = (term, params = {}) =>
  esc(sitePageUrl("explore.html", { q: term, ...params }, "#film-titles"));
const strategySearchLink = (strategy, label = strategyName(strategy)) =>
  `<a href="${explorerSearchUrl(strategyName(strategy), { strategy })}" data-search-strategy="${strategy}">${esc(label)}</a>`;
const isPaired = row => MARKETS.every(market => hasUsd(row, market));
const hasPairedPositiveGrosses = row => isPaired(row) && MARKETS.every(market => grossFor(row, market) > 0);
const populationAvailable = () => Object.keys(state.populationByYear).length > 0;
const usesPopulation = () => state.grossBasis === "per-million";
function grossPerMillion(row, market) {
  const population = state.populationByYear[row.year]?.[market];
  return population > 0 && hasUsd(row, market) ? grossFor(row, market) * 1_000_000 / population : null;
}
const comparisonGross = (row, market) => usesPopulation() ? grossPerMillion(row, market) : grossFor(row, market);
const hasComparisonGross = row => visibleMarkets().every(market => Number.isFinite(comparisonGross(row, market)));
const grossMeasureLabel = () => usesPopulation() ? local("USD per million residents", "每百萬人口的美元票房")
  : local("reported USD", "原始美元票房");
const genresOf = row => row.subgenres.length ? row.subgenres : ["Unclassified"];
const usd = amount => Number.isFinite(amount) ? "US$" + Math.round(amount).toLocaleString("en-US") : local("Unreported", "未有數據");

function measureStrategyShares(films, keys, metric) {
  const byGross = metric === "gross";
  const distribution = Object.fromEntries(MARKETS.map(market => {
    const values = Object.fromEntries(keys.map(key => [key, 0]));
    for (const row of films) values[strategyFor(row, market)] += byGross ? grossFor(row, market) : 1;
    const total = Object.values(values).reduce((sum, value) => sum + value, 0);
    const shares = Object.fromEntries(keys.map(key => [key, values[key] / total]));
    return [market, { values, total, shares }];
  }));
  return { metric, byGross, distribution };
}

function renderOfficialGrosses(row) {
  return visibleMarkets().map(market => {
    const record = row[market + "_official"];
    if (!record) return "";
    const amount = new Intl.NumberFormat("en-US", {
      style: "currency", currency: record.currency, currencyDisplay: "code", maximumFractionDigits: 0
    }).format(record.gross);
    const release = record.release_date
      ? ` · ${local("Release", "上映")} ${esc(record.release_date)}` : "";
    const reference = record.source_reference ? ` · ${esc(record.source_reference)}` : "";
    const sourceLabel = market === "tw" ? "TFAI" : record.source_reference.startsWith("Film") ? "Film Development Fund" : "Film Development Council";
    return `<dt>${t(market)} · ${local("Official gross", "官方票房")}</dt>
      <dd>${amount} · <span lang="zh-Hant">${esc(record.source_title)}</span>${release}<br>
        <a href="${esc(record.source_url)}">${sourceLabel}</a>${reference}
        ${record.data_as_of ? `· ${local("As of", "截至")} ${esc(record.data_as_of)}` : ""}</dd>`;
  }).join("");
}

function renderMarketControls() {
  const options = (label, keys, format) => `<option value="all">${label}</option>` +
    keys.map(key => `<option value="${esc(key)}">${esc(format(key))}</option>`).join("");
  const strategyKeys = Object.keys(STRATEGIES).filter(key => key !== "uncoded");
  $("#strategy").innerHTML = options(local("All strategies", "全部策略"), strategyKeys, key => strategyName(key));
  controlsFromState();
}

function marketGrossLeader(row) {
  const hongKong = comparisonGross(row, "hk");
  const taiwan = comparisonGross(row, "tw");
  return hongKong === taiwan ? "tie" : hongKong > taiwan ? "hk" : "tw";
}

function renderPairedGrossSummary() {
  const summary = $("#paired-gross-summary");
  const films = state.rows.filter(row => hasPairedPositiveGrosses(row) && hasComparisonGross(row));
  summary.hidden = state.market !== "both" || !films.length;
  if (summary.hidden) return;
  const counts = { hk: 0, tw: 0, tie: 0 };
  for (const row of films) {
    counts[marketGrossLeader(row)]++;
  }
  const detail = market => {
    const values = films.map(row => comparisonGross(row, market));
    if (usesPopulation()) {
      return local(`Median ${usd(median(values))} per million residents`, `每百萬人口票房中位數 ${usd(median(values))}`);
    }
    const total = usd(values.reduce((sum, value) => sum + value, 0));
    return local(`${total} total for these films`, `這批電影合計 ${total}`);
  };
  const leader = counts.hk === counts.tw ? "tie" : counts.hk > counts.tw ? "hk" : "tw";
  const higher = usesPopulation() ? local("had higher box office per million residents", "每百萬人口票房較高")
    : local("earned more", "總票房較高");
  const conclusion = leader === "tie"
    ? local("Hong Kong and Taiwan each earned more on the same number of films.", "兩地票房較高的電影數目相同。")
    : local(`${t(leader)} ${higher} on ${counts[leader]} of ${films.length} films.`,
        `${films.length} 部配對電影中，有 ${counts[leader]} 部在${t(leader)}的${higher}。`);
  const percent = new Intl.NumberFormat(document.documentElement.lang, { style: "percent", maximumFractionDigits: 1 });
  summary.innerHTML = `<p class="paired-gross-lead">${conclusion}</p>
    <div class="paired-gross-track" aria-hidden="true">${Object.entries(counts).filter(([, count]) => count > 0).map(([market, count]) =>
      `<span class="${market}" style="flex:${count}"></span>`).join("")}</div>
    <div class="paired-gross-markets">${MARKETS.map(market => `<div class="${market}">
      <b>${t(market)}</b>
      <strong>${local(`Higher box office for ${counts[market]} films`, `${counts[market]} 部票房較高`)} · ${percent.format(counts[market] / films.length)}</strong>
      <small>${detail(market)}</small>
    </div>`).join("")}</div>
    <p class="coverage-note">${local(`These ${films.length} films in the current view have USD grosses for both markets.`,
      `目前顯示的電影中，有 ${films.length} 部在兩地都有美元票房。`)}
      ${counts.tie ? local(`${counts.tie} had the same reported gross in both markets.`, `其中 ${counts.tie} 部在兩地的票房相同。`) : ""}</p>`;
}

function renderBoxOffice() {
  const markets = visibleMarkets();
  const titleRegions = shownTitleRegions();
  const paired = state.market === "both";
  const films = state.rows.filter(hasComparisonGross);
  const order = row => paired && state.grossOrder === "gap"
    ? Math.abs(comparisonGross(row, "hk") - comparisonGross(row, "tw"))
    : markets.reduce((sum, market) => sum + comparisonGross(row, market), 0);
  films.sort((a, b) => order(b) - order(a));
  const max = Math.max(1, ...films.flatMap(row => markets.map(market => comparisonGross(row, market))));
  const marketSide = (row, market) => {
    const value = comparisonGross(row, market);
    return `<span class="market-side ${market}">
      ${titleRegions.includes(market) ? marketTitle(row, market) : ""}
      <span class="gross-amount">${usd(value)}</span>
      <small class="market-strategy">${strategyName(strategyFor(row, market), true)}</small>
      <span class="market-track" aria-hidden="true"><i style="--size:${100 * value / max}%"></i></span>
    </span>`;
  };
  const english = local("English release title", "英文發行片名");
  const titleInfo = row => {
    let outcome = "";
    if (paired) {
      const leader = marketGrossLeader(row);
      const difference = Math.abs(comparisonGross(row, "hk") - comparisonGross(row, "tw"));
      const label = leader === "tie" ? local("Same gross", "兩地票房相同")
        : local(`${t(leader)} higher by ${usd(difference)}`, `${t(leader)}多 ${usd(difference)}`);
      outcome = `<span class="split-winner ${leader}">${label}</span>`;
    }
    return `<span class="split-film">${esc(row.source_text)}<small>${row.year}</small>${outcome}
      ${titleRegions.includes("cn") && row.cn_title ? `<small class="split-mainland"><span>${local("Mainland China reference", "中國內地參考片名")}</span> <span lang="zh-Hans">${esc(row.cn_title)}</span></small>` : ""}
    </span>`;
  };
  const marketHead = market => `<span class="market-heading ${market}">${t(market)}</span>`;
  $("#gross-order-tools").hidden = !paired;
  $("#gross-bars").innerHTML = `<p class="coverage-note">${local(
    `${films.length} films shown · ${grossMeasureLabel()}`, `顯示 ${films.length} 部電影 · ${grossMeasureLabel()}`)}</p>` +
    (films.length ? `<div class="split-head ${paired ? "" : "single-market"}">${paired
      ? marketHead("hk") + `<span>${english}</span>` + marketHead("tw")
      : `<span>${english}</span>` + marketHead(state.market)}</div>
    <div class="split-rows">${films.map(row => `<button class="split-row ${paired ? "" : "single-market"}" data-film="${row.id}">
      ${paired ? marketSide(row, "hk") + titleInfo(row) + marketSide(row, "tw") :
      titleInfo(row) + marketSide(row, state.market)}
    </button>`).join("")}</div>` :
    `<p class="empty-chart">${local("No US-dollar box-office figures match these filters.", "目前篩選沒有美元票房。")}</p>`);
}

function renderFilmTicket() {
  const film = state.all.find(row => row.imdb_id === state.ticketFilm && hasPairedPositiveGrosses(row))
    ?? state.all.find(hasPairedPositiveGrosses);
  const ticket = $("#film-ticket-result");
  $("#draw-film-ticket").disabled = !film;
  if (!film) {
    ticket.textContent = local("No films have reported grosses in both markets.", "未有電影在兩地均有公布票房。");
    return;
  }
  state.ticketFilm = film.imdb_id;
  const source = film.imdb_id === "tt1396484" ? "https://www.boxofficemojo.com/releasegroup/gr1547719173/" : film.box_office_source;
  const sourceLabel = film.imdb_id === "tt1396484" ? local("Original theatrical release · Box Office Mojo", "首輪上映 · Box Office Mojo") : "Box Office Mojo";
  const markets = MARKETS.map(market => {
    const gross = grossFor(film, market);
    const amount = gross >= 1_000_000 ? `US$${(gross / 1_000_000).toFixed(2)}M` : usd(gross);
    return `<div class="film-ticket-market ${market}"><span>${t(market)}</span>
      <strong lang="zh-Hant">${esc(film[market + "_title"])}</strong><span>${amount}</span></div>`;
  }).join("");
  ticket.innerHTML = `<h3><em>${esc(film.source_text)}</em> <span>${esc(film.year)}</span></h3>
    <div class="film-ticket-markets">${markets}</div>
    ${source ? `<a href="${esc(source)}">${sourceLabel}</a>` : ""}`;
}

function drawFilmTicket() {
  const options = state.all.filter(row => row.imdb_id !== state.ticketFilm && hasPairedPositiveGrosses(row));
  if (!options.length) return;
  state.ticketFilm = options[Math.floor(Math.random() * options.length)].imdb_id;
  renderFilmTicket();
}

function renderCrossovers() {
  const keys = Object.keys(STRATEGIES).filter(key => key !== "uncoded");
  if (state.market !== "both") {
    $("#crossovers").innerHTML = `<button type="button" class="button ghost tiny" data-market-legend="both">${local(
      "Show both markets", "顯示香港及台灣")}</button>`;
    return;
  }
  const coded = state.rows.filter(hasCodedStrategies);
  const counts = new Map();
  for (const row of coded) {
    const key = row.hk_strategy + "/" + row.tw_strategy;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const max = Math.max(1, ...counts.values());
  const mostCommon = [...counts].find(([, count]) => count === max);
  const takeaway = mostCommon ? (() => {
    const [hk, tw] = mostCommon[0].split("/").map(key => strategyName(key));
    return `<p class="graph-takeaway">${local(
      `The most common pairing is ${hk} in Hong Kong and ${tw} in Taiwan (${max} films in this view).`,
      `目前最常見的配對是香港的${hk}與台灣的${tw}（${max} 部）。`)}</p>`;
  })() : "";
  const note = `<p class="coverage-note">${local(
    `Of the ${state.rows.length} films shown, ${coded.length} have a strategy recorded for both markets.`,
    `目前顯示的 ${state.rows.length} 部電影中，有 ${coded.length} 部已為兩地譯名分類。`
  )}</p>`;
  $("#crossovers").innerHTML = takeaway + note + `<div class="matrix-wrap"><table class="strategy-matrix"><thead><tr><th scope="col">HK / TW</th>
    ${keys.map(key => `<th scope="col">${strategySearchLink(key, strategyName(key, true))}</th>`).join("")}
    </tr></thead><tbody>${keys.map(hk => `<tr><th scope="row">${strategySearchLink(hk, strategyName(hk, true))}</th>
      ${keys.map(tw => {
        const key = hk + "/" + tw;
        const count = counts.get(key) || 0;
        const pressed = state.crossover === key;
        const label = `${t("hk")} ${strategyName(hk)} · ${t("tw")} ${strategyName(tw)} · ${count}`;
        return `<td><button data-crossover="${key}" aria-label="${label}" aria-pressed="${pressed}" ${count ? "" : "disabled"} style="--strength:${count / max}">${count}</button></td>`;
      }).join("")}</tr>`).join("")}</tbody></table></div>`;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const upper = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[upper] : (sorted[upper - 1] + sorted[upper]) / 2;
}

function setMarketFilter(market) {
  state.market = market;
  state.crossover = "";
  if (!visibleMarkets().includes(state.performancePath.split("/")[0])) state.performancePath = "";
}

function bindMarketControls() {
  const explorer = $("#explore");
  const selects = { market: "market", strategy: "strategy", coverage: "coverage", "gross-order": "grossOrder" };
  for (const [id, key] of Object.entries(selects)) {
    $("#" + id)?.addEventListener("change", event => {
      if (key === "market") setMarketFilter(event.target.value);
      else state[key] = event.target.value;
      if (key === "strategy") state.crossover = state.performancePath = "";
      state.page = 1;
      controlsFromState();
      update();
    });
  }
  explorer.addEventListener("click", event => {
    const film = event.target.closest("[data-film]");
    const crossover = event.target.closest("[data-crossover]");
    const crossoverView = crossover?.closest("#crossovers, #rank-outcome-heatmap");
    if (film) {
      const row = state.rows.find(item => item.id === Number(film.dataset.film));
      if (row) {
        state.q = row.imdb_id;
        state.chartFilm = row.id;
        state.page = 1;
        controlsFromState();
        update();
        $("#search").focus({ preventScroll: true });
        openEntry(row.id, film.hasAttribute("data-scatter-point"));
      }
    }
    const strategy = event.target.closest("[data-search-strategy]");
    if (crossover || strategy) {
      if (strategy && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
      if (strategy) {
        event.preventDefault();
        state.strategy = strategy.dataset.searchStrategy;
        state.q = strategyName(state.strategy);
        state.crossover = state.performancePath = "";
      }
      if (crossover) state.crossover = state.crossover === crossover.dataset.crossover ? "" : crossover.dataset.crossover;
      state.page = 1;
      controlsFromState();
      update();
      if (strategy) {
        location.assign(sitePageUrl("explore.html", new URLSearchParams(location.search), "#film-titles"));
        return;
      }
      $$("[data-crossover]", crossoverView).find(button => button.dataset.crossover === crossover.dataset.crossover)?.focus({ preventScroll: true });
    }
  });
}
