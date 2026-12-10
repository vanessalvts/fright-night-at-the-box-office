const TIERS = ["high", "mid", "low"];
const performanceRanks = new Map();

function rankMarketGrosses(films, market, measure = grossFor) {
  const value = row => measure(row, market);
  const groups = Map.groupBy(films.toSorted((a, b) => value(a) - value(b)), value);
  const ranks = new Map();
  let position = 0;
  for (const tied of groups.values()) {
    const rank = films.length === 1 ? 50 : 100 * (position + (tied.length - 1) / 2) / (films.length - 1);
    for (const row of tied) ranks.set(row.imdb_id, rank);
    position += tied.length;
  }
  return ranks;
}

function preparePerformance() {
  const paired = state.all.filter(hasPairedPositiveGrosses);
  performanceRanks.clear();
  for (const market of MARKETS) {
    for (const [id, rank] of rankMarketGrosses(paired, market)) performanceRanks.set(`${market}:${id}`, rank);
  }
}

const rankFor = (row, market) => performanceRanks.get(`${market}:${row.imdb_id}`);
const tierFor = (row, market) => {
  const rank = rankFor(row, market);
  return rank === undefined ? null : rank >= 80 ? "high" : rank <= 20 ? "low" : "mid";
};
const tierName = tier => ({
  high: local("Highest 20%", "最高約兩成"),
  mid: local("Middle 60%", "中間約六成"),
  low: local("Lowest 20%", "最低約兩成")
})[tier];
const performancePathFor = (row, market) => `${market}/${strategyFor(row, market)}/${tierFor(row, market)}`;
const matchesPerformancePath = (row, market) => !state.performancePath || state.performancePath === performancePathFor(row, market);

function performancePoints(markets = visibleMarkets()) {
  return state.rows.flatMap(row => markets.flatMap(market =>
    rankFor(row, market) !== undefined && matchesPerformancePath(row, market) &&
    (state.strategy === "all" || strategyFor(row, market) === state.strategy)
      ? [{ row, market, gross: grossFor(row, market), rank: rankFor(row, market) }] : []));
}

function renderRevenueChart() {
  const scatter = state.grossChart === "scatter";
  $("#gross-chart-caption").textContent = scatter
    ? local("How does box-office performance vary by release year and market?", "不同上映年份和市場的票房表現有何差異？")
    : local("For the same film, which market earned more on the selected measure?", "按所選指標，同一部電影在哪個市場票房較高？");
  $("#gross-scatter").hidden = !scatter;
  $("#gross-bars").hidden = scatter;
  $("#scatter-metric").disabled = !scatter;
  $("#scatter-metric").hidden = !scatter;
  $("[for=scatter-metric]").hidden = !scatter;
  $("#gross-order-tools").hidden = true;
  renderPairedGrossSummary();
  if (!scatter) {
    renderBoxOffice();
    return;
  }
  const points = performancePoints().map(point => ({
    ...point, gross: comparisonGross(point.row, point.market)
  })).filter(({ gross }) => gross > 0);
  const metric = state.scatterMetric;
  const legend = `<div class="chart-legend">${[["both", local("Both markets", "香港及台灣")], ...MARKETS.map(key => [key, t(key)])].map(([key, name]) =>
    `<button class="legend-market ${key}" data-market-legend="${key}" aria-pressed="${state.market === key}">${name}</button>`).join("")}</div>`;
  if (!points.length) {
    $("#gross-scatter").innerHTML = legend + `<p class="empty-chart">${local("No films with figures for both markets match these filters.", "目前沒有符合篩選而兩地都有票房數據的電影。")}</p>`;
    return;
  }
  const left = 86, right = 874, top = 20, bottom = 275;
  const years = points.map(({ row }) => row.year);
  const first = Math.floor(Math.min(...years) / 5) * 5;
  const last = Math.max(first + 5, Math.ceil(Math.max(...years) / 5) * 5);
  const yearStep = last - first > 40 ? 10 : 5;
  const x = year => left + (year - first) / (last - first) * (right - left);
  const fullGross = state.all.filter(isPaired).flatMap(row => MARKETS.map(market => comparisonGross(row, market))).filter(value => value > 0);
  const highest = Math.max(...fullGross);
  const tickSize = 10 ** Math.floor(Math.log10(highest));
  const max = Math.ceil(highest / tickSize) * tickSize;
  const logMin = Math.floor(Math.log10(Math.min(...fullGross)));
  const logMax = Math.ceil(Math.log10(max));
  const normalize = metric === "percentile" ? value => value / 100
    : metric === "log" ? value => (Math.log10(value) - logMin) / (logMax - logMin) : value => value / max;
  const y = value => bottom - normalize(value) * (bottom - top);
  const ticks = metric === "percentile" ? [0, 25, 50, 75, 100] : metric === "log"
    ? Array.from({ length: logMax - logMin + 1 }, (_, i) => 10 ** (i + logMin))
    : Array.from({ length: 5 }, (_, i) => max * i / 4);
  const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
  const yearTicks = Array.from({ length: Math.floor((last - first) / yearStep) + 1 }, (_, i) => first + i * yearStep);
  const marks = points.map(({ row, market, gross, rank }) => {
    const label = `${row.source_text} (${row.year}) · ${t(market)} · ${usd(gross)} ${usesPopulation() ? local("per million", "／百萬人口") : ""} · ${Math.round(rank)}%`;
    const cx = x(row.year) + (market === "hk" ? -2 : 2), cy = y(metric === "percentile" ? rank : gross);
    const marker = market === "hk" ? `<circle cx="${cx}" cy="${cy}" r="5"/>`
      : `<rect x="${cx - 4.5}" y="${cy - 4.5}" width="9" height="9" rx="1"/>`;
    return `<g class="scatter-point ${market}" role="button" tabindex="0" data-film="${row.id}" data-scatter-point data-chart-market="${market}" aria-label="${esc(label)}"><title>${esc(label)}</title>${marker}</g>`;
  }).join("");
  const label = local("Box office by release year", "按上映年份顯示票房");
  $("#gross-scatter").innerHTML = legend + `<div class="performance-scroll"><svg class="revenue-scatter" role="group" aria-label="${label}" viewBox="0 0 900 325">
    ${ticks.map(value => `<path class="chart-gridline" d="M${left},${y(value)}H${right}"/><text x="${left - 9}" y="${y(value) + 4}" text-anchor="end">${metric === "percentile" ? `${value}%` : `US$${compact.format(value)}`}</text>`).join("")}
    ${yearTicks.map(year => `<text x="${x(year)}" y="${bottom + 20}" text-anchor="middle">${year}</text>`).join("")}
    <text x="${(left + right) / 2}" y="318" text-anchor="middle">${local("Release year", "上映年份")}</text>${marks}</svg></div>
    <p class="coverage-note">${metric === "percentile"
      ? local("Percentiles show how each film ranked among all films with reported grosses in both markets.", "百分位顯示每部電影在當地的票房排名，排名涵蓋所有兩地均有公布票房的電影。")
      : local(`${points.length} figures shown · ${grossMeasureLabel()}`, `顯示 ${points.length} 筆數據 · ${grossMeasureLabel()}`)}</p>`;
}

function renderStrategyRanking() {
  const rows = state.rows.filter(hasCodedStrategies);
  const paired = rows.filter(row => hasPairedPositiveGrosses(row) &&
    MARKETS.every(market => Number.isFinite(comparisonGross(row, market))));
  const percent = new Intl.NumberFormat(document.documentElement.lang, { style: "percent", maximumFractionDigits: 1 });
  const markets = visibleMarkets();
  const panels = markets.map(market => {
    const titleGroups = Map.groupBy(rows, row => strategyFor(row, market));
    const groups = Map.groupBy(paired, row => strategyFor(row, market));
    const entries = [...titleGroups].filter(([strategy]) => state.strategy === "all" || state.strategy === strategy).map(([strategy, titles]) => {
      const films = groups.get(strategy) ?? [];
      return {
        strategy,
        titleCount: titles.length,
        count: films.length,
        top: films.filter(row => tierFor(row, market) === "high").length,
        value: films.length ? median(films.map(row => comparisonGross(row, market))) : null
      };
    }).sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
    const ranked = entries.filter(entry => entry.count);
    const unranked = entries.filter(entry => !entry.count);
    return { market, ranked, unranked };
  });

  const detail = (market, { strategy, top, count }) => {
    const label = local(`Top 20% ${top}/${count}`, `前兩成 ${top}／${count}`);
    if (!top) return `<span class="podium-rate">${label}</span>`;
    const path = `${market}/${strategy}/high`;
    const ariaLabel = `${t(market)} · ${strategyName(strategy)} · ${label} (${percent.format(top / count)})`;
    return `<button type="button" class="strategy-top-count podium-rate" data-performance-path="${path}"
      aria-pressed="${state.performancePath === path}" aria-label="${esc(ariaLabel)}">${label}</button>`;
  };
  $("#tier-filter-tools").hidden = !state.performancePath;
  $("#strategy-ranking").innerHTML = `
    <p class="coverage-note podium-key">${esc(grossMeasureLabel())} · ${local(
      "The podium ranks strategies by median box office, the middle value for each group. Select a Top 20% count to see those films.",
      "頒獎台按票房中位數排列，即各譯法組別的中間值。點選前兩成片數，可查看入榜電影。")}</p>
    <div class="strategy-tier-panels podium-panels">${panels.map(({ market, ranked, unranked }) => {
      const podium = ranked.slice(0, 3);
      const rest = ranked.slice(3);
      const place = entry => ranked.findIndex(other => other.value === entry.value) + 1;
      return `<section class="podium-market ${market}" aria-labelledby="podium-title-${market}">
        <h4 id="podium-title-${market}">${t(market)}</h4>
        ${podium.length ? `<ol class="strategy-podium" role="list" data-slots="${podium.length}">${podium.map((entry, index) => `
          <li class="podium-slot" data-position="${index + 1}" data-place="${place(entry)}">
            <div class="podium-plaque">
              <span class="podium-medal"><span class="sr-only">${local("Rank", "排名")} </span>${place(entry)}</span>
              <strong class="podium-label">${strategySearchLink(entry.strategy)}</strong>
              <strong class="podium-amount">${usd(entry.value)}</strong>
              ${detail(market, entry)}
            </div>
            <div class="podium-plinth" aria-hidden="true"></div>
          </li>`).join("")}</ol>` : `<p class="empty-chart">${local(
            "No films match these filters and have box-office figures for both markets.", "目前沒有符合篩選且兩地都有票房數據的電影。")}</p>`}
        ${rest.length ? `<ol class="podium-overflow" start="4" role="list">${rest.map(entry => `
          <li><span class="podium-ordinal"><span class="sr-only">${local("Rank", "排名")} </span>${place(entry)}</span>
            <strong>${strategySearchLink(entry.strategy)}</strong><span>${usd(entry.value)}</span>${detail(market, entry)}</li>`).join("")}</ol>` : ""}
        ${unranked.length ? `<p class="podium-uncounted">${local("No box-office figures for both markets", "沒有配對票房")} · ${unranked.map(({ strategy, titleCount }) =>
          `${strategySearchLink(strategy)} (${local(`${titleCount} ${titleCount === 1 ? "title" : "titles"}`, `${titleCount} 個片名`)})`).join(" · ")}</p>` : ""}
      </section>`;
    }).join("")}</div>
    <p class="coverage-note">${local(
      "Under Top 20%, the first number is how many films reached the local top fifth. The second is the total number of films in that strategy group. The top fifth is based on reported grosses in the full paired sample.",
      "「前兩成」的第一個數字是進入當地票房前兩成的電影數目，第二個是該策略組的總片數。前兩成按完整配對樣本在各市場的原始票房計算。")}</p>`;
}

function renderStrategyCharts() {
  renderStrategyRanking();
  renderRankOutcomeHeatmap();
  renderStrategyTreemap();
  renderCrossovers();
}

function bindPerformanceControls() {
  const explorer = $("#explore");
  for (const [id, key] of [["gross-chart", "grossChart"], ["gross-basis", "grossBasis"], ["scatter-metric", "scatterMetric"]]) {
    $("#" + id).addEventListener("change", event => {
      state[key] = event.target.value;
      update();
    });
  }
  $("#clear-performance").addEventListener("click", () => { state.performancePath = ""; update(); $("#strategy-performance-heading").focus(); });
  explorer.addEventListener("keydown", event => {
    const mark = event.target.closest("[data-scatter-point]");
    if (!mark || mark instanceof HTMLButtonElement || !["Enter", " "].includes(event.key)) return;
    event.preventDefault();
    mark.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  explorer.addEventListener("click", event => {
    const mark = event.target.closest("[data-market-legend], [data-performance-path]");
    if (!mark) return;
    if (mark instanceof HTMLAnchorElement && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
    if (mark instanceof HTMLAnchorElement) event.preventDefault();
    const { marketLegend, performancePath } = mark.dataset;
    if (marketLegend) setMarketFilter(marketLegend);
    if (performancePath) state.performancePath = state.performancePath === performancePath ? "" : performancePath;
    state.page = 1;
    controlsFromState();
    update();
    const attr = mark.getAttributeNames().find(name => name.startsWith("data-"));
    $$(`[${attr}]`, explorer).find(item => item.getAttribute(attr) === mark.getAttribute(attr))?.focus();
  });
}
