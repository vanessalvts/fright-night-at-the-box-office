const shareSelection = (market, strategy) => state.market === market && state.strategy === strategy;

function shareDetail(measure, market, strategy, percentage) {
  const { values, total, shares } = measure.distribution[market];
  const value = values[strategy];
  const share = percentage.format(shares[strategy]);
  return measure.byGross ? local(`${usd(value)} of ${usd(total)} (${share})`, `${usd(total)} 票房中佔 ${usd(value)}（${share}）`)
    : local(`${value} of ${total} titles (${share})`, `${total} 個片名中有 ${value} 個（${share}）`);
}

function layoutStrategyTiles(entries, x = 0, y = 0, width = 100, height = 60) {
  if (!entries.length) return [];
  if (entries.length === 1) return [{ ...entries[0], x, y, width, height }];
  const total = entries.reduce((sum, entry) => sum + entry.share, 0);
  let split = 1;
  let left = entries[0].share;
  while (split < entries.length - 1 &&
    Math.abs(left + entries[split].share - total / 2) < Math.abs(left - total / 2)) {
    left += entries[split].share;
    split += 1;
  }
  const fraction = left / total;
  const first = entries.slice(0, split);
  const second = entries.slice(split);
  if (width >= height) {
    const cut = width * fraction;
    return [...layoutStrategyTiles(first, x, y, cut, height),
      ...layoutStrategyTiles(second, x + cut, y, width - cut, height)];
  }
  const cut = height * fraction;
  return [...layoutStrategyTiles(first, x, y, width, cut),
    ...layoutStrategyTiles(second, x, y + cut, width, height - cut)];
}

function renderMarketTreemap(measure, market, keys, percentage) {
  const { shares } = measure.distribution[market];
  const entries = keys.map(strategy => ({ strategy, share: shares[strategy] }))
    .filter(({ share }) => share > 0).sort((a, b) => b.share - a.share);
  const tiles = layoutStrategyTiles(entries).map(({ strategy, share, x, y, width, height }) => {
    const dim = state.strategy !== "all" && state.strategy !== strategy ? " share-dim" : "";
    const label = `${t(market)} · ${strategyName(strategy)} · ${shareDetail(measure, market, strategy, percentage)}`;
    return `<button type="button" class="strategy-tile${dim}" data-share="${market}/${strategy}"
      style="left:${x}%;top:${y / 60 * 100}%;width:${width}%;height:${height / 60 * 100}%;--tile-color:${STRATEGY_COLORS[strategy]}"
      aria-pressed="${shareSelection(market, strategy)}" aria-label="${esc(label)}" title="${esc(label)}">
      ${width >= 22 && height >= 12 ? `<span>${strategyName(strategy, true)}</span><strong>${percentage.format(share)}</strong>` : ""}
    </button>`;
  }).join("");
  const metric = measure.byGross ? local("Share of box office", "票房佔比") : local("Share of films", "片數佔比");
  return `<figure>
    <figcaption><button class="button ghost tiny" type="button" data-share="${market}/all"
      aria-pressed="${shareSelection(market, "all")}">${t(market)}</button> <span>${metric}</span></figcaption>
    <div class="strategy-treemap" role="group" aria-label="${t(market)} · ${metric}">${tiles}</div>
  </figure>`;
}

function renderStrategyTreemap() {
  const compare = state.shareMetric === "compare";
  const coded = state.rows.filter(hasCodedStrategies);
  const films = compare ? coded.filter(hasPairedPositiveGrosses) : coded;
  const unavailable = compare ? visibleMarkets().flatMap(market => {
    const domesticated = coded.filter(row => strategyFor(row, market) === "domestication");
    if (!domesticated.length || domesticated.some(hasPairedPositiveGrosses)) return [];
    return local(`${t(market)} ${domesticated.length} titles`, `${t(market)} ${domesticated.length} 個片名`);
  }) : [];
  const coverage = unavailable.length ? `<p class="coverage-note">${esc(local(
    `The domesticated titles in this view lack comparable box-office figures (${unavailable.join(" · ")}).`,
    `符合篩選的歸化片名都缺少可比較的兩地票房（${unavailable.join("・")}）。`
  ))}</p>` : "";
  if (!films.length) {
    $("#share-chart").innerHTML = `<p class="empty-chart">${compare
      ? local("No films with paired box-office figures in this view.", "目前篩選沒有兩地均有票房數據的電影。")
      : local("No films with a strategy recorded in both markets match these filters.", "沒有符合篩選並已為兩地譯名分類的電影。")}</p>${coverage}`;
    return;
  }
  const keys = Object.keys(STRATEGIES);
  const markets = visibleMarkets();
  const primary = measureStrategyShares(films, keys, "titles");
  const plotMeasure = compare ? measureStrategyShares(films, keys, "gross") : primary;
  const shownKeys = keys.filter(key => markets.some(market => primary.distribution[market].values[key] > 0));
  const locale = state.lang === "zh" ? "zh-Hant" : "en";
  const percentage = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const titleLabel = local("Share of films", "片數佔比");
  const grossLabel = local("Share of box office", "票房佔比");
  const bothLabel = local("Show both markets", "顯示香港及台灣");
  const summary = local(
    `Tile size shows each strategy’s share of ${films.length} films with coded titles in both markets.`, `方格大小代表各策略佔片數的比例，以港、台片名均有策略編碼的 ${films.length} 部電影計算。`
  );
  const comparisonNote = local(
    `Both shares use the same ${films.length} films with box-office data in Hong Kong and Taiwan. When a strategy’s share of revenue is larger than its share of films, those films earned more per film than the local sample average. Tile size shows the revenue share.`,
    `兩個佔比都用同一批在港、台有票房數據的 ${films.length} 部電影。如果票房佔比高於片數佔比，代表該組電影平均每部票房高於當地樣本平均。方格大小代表票房佔比。`
  );
  const takeaway = markets.map(market => {
    const { shares } = primary.distribution[market];
    if (compare) {
      const revenue = plotMeasure.distribution[market].shares;
      const difference = key => revenue[key] - shares[key];
      const key = shownKeys.reduce((best, current) => Math.abs(difference(current)) > Math.abs(difference(best)) ? current : best);
      if (percentage.format(shares[key]) === percentage.format(revenue[key])) {
        return local(`In ${t(market)}, the shares of films and revenue are similar for the strategies shown.`,
          `${t(market)}目前顯示的譯法，片數佔比與票房佔比相近。`);
      }
      const name = strategyName(key);
      const filmShare = percentage.format(shares[key]);
      const grossShare = percentage.format(revenue[key]);
      const direction = difference(key) > 0 ? local("more", "高於") : local("less", "低於");
      return local(`In ${t(market)}, films using ${name.toLowerCase()} made up ${filmShare} of the sample and earned ${grossShare} of its box office. They earned ${direction} per film than the sample average.`,
        `在${t(market)}，採用${name}的電影佔樣本片數的 ${filmShare}，以及票房的 ${grossShare}。這組電影的平均票房${direction}當地樣本平均。`);
    }
    const largest = shownKeys.reduce((best, key) => shares[key] > shares[best] ? key : best);
    const share = percentage.format(shares[largest]);
    return local(`${strategyName(largest)} was the most common strategy in ${t(market)} (${share}).`,
        `${t(market)}最常用的是${strategyName(largest)}（${share}）。`);
  }).join(" ");
  const metricLabel = compare ? local("Share of films and box office by strategy", "各譯法的片數與票房佔比") : titleLabel;
  const plots = `<div class="share-plots" data-market-count="${markets.length}">${markets.map(market =>
    renderMarketTreemap(plotMeasure, market, shownKeys, percentage)).join("")}</div>`;
  const cell = (market, strategy) => {
    const { values, shares } = primary.distribution[market];
    const value = values[strategy];
    const share = percentage.format(shares[strategy]);
    let detail = shareDetail(primary, market, strategy, percentage);
    let content = `${share} <small>${value}</small>`;
    if (compare) {
      const grossShare = percentage.format(plotMeasure.distribution[market].shares[strategy]);
      detail = `${titleLabel} ${share} · ${grossLabel} ${grossShare}`;
      content = `<span>${local("Films", "片數")} ${share}</span><span>${local("Box office", "票房")} ${grossShare}</span>`;
    }
    const label = `${t(market)} · ${strategyName(strategy)} · ${detail}`;
    return `<td><button class="share-value" data-share="${market}/${strategy}" aria-pressed="${shareSelection(market, strategy)}"
      aria-label="${esc(label)}" ${value ? "" : "disabled"}>${content}</button></td>`;
  };
  $("#share-chart").innerHTML = `<div class="share-layout${compare ? " share-comparison" : ""}">
    ${compare ? `<p class="coverage-note">${comparisonNote}</p>` : ""}
    ${takeaway ? `<p class="graph-takeaway share-takeaway">${esc(takeaway)}</p>` : ""}
    ${compare ? "" : `<p class="coverage-note">${summary}</p>`}${coverage}${plots}
    <div class="share-details">
      <table class="share-table" aria-label="${metricLabel}">
        <thead><tr><th scope="col">${local("Strategy", "策略")}</th>${markets.map(market => `<th scope="col">${t(market)}</th>`).join("")}</tr></thead>
        <tbody>${shownKeys.map(key => `<tr><th scope="row"><span class="share-swatch" style="--strategy-color:${STRATEGY_COLORS[key]}" aria-hidden="true"></span>${strategySearchLink(key)}</th>
          ${markets.map(market => cell(market, key)).join("")}</tr>`).join("")}</tbody>
      </table>
      ${state.market === "both" ? "" : `<button class="button ghost tiny" data-share="both/all">${bothLabel}</button>`}
    </div>
  </div>`;
}

function bindTreemapControls() {
  $("#share-metric").addEventListener("change", event => {
    state.shareMetric = event.target.value;
    renderStrategyTreemap();
    syncUrl();
  });
  const chart = $("#share-chart");
  chart.addEventListener("click", event => {
    const button = event.target.closest("[data-share]");
    if (!button) return;
    const [market, strategy] = button.dataset.share.split("/");
    const sameSelection = state.market === market && state.strategy === strategy && !state.performancePath && !state.crossover;
    setMarketFilter(sameSelection && strategy === "all" ? "both" : market);
    state.strategy = sameSelection ? "all" : strategy;
    state.performancePath = "";
    state.page = 1;
    controlsFromState();
    update();
    $$("[data-share]", chart).find(item => item.dataset.share === button.dataset.share && item.classList.contains("strategy-tile") === button.classList.contains("strategy-tile"))?.focus({ preventScroll: true });
  });
}
