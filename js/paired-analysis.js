const WITHIN_FILM_STRATEGIES = ["literal", "explicitation", "transcreation"];
const WITHIN_FILM_RESAMPLES = 1500;
const withinFilmScenarios = new Map();
let withinFilmCorpus;

function pairedFilmRanks(films, measure) {
  const hkRanks = rankMarketGrosses(films, "hk", measure);
  const twRanks = rankMarketGrosses(films, "tw", measure);
  return films.map(row => ({ row, hkRank: hkRanks.get(row.imdb_id), twRank: twRanks.get(row.imdb_id) }));
}

function withinFilmObservations(ranks) {
  return ranks.flatMap(({ row, hkRank, twRank }) => {
    const hk = strategyFor(row, "hk");
    const tw = strategyFor(row, "tw");
    if (![hk, tw].every(code => WITHIN_FILM_STRATEGIES.includes(code))) return [];
    const difference = code => Number(tw === code) - Number(hk === code);
    return [[difference("explicitation"), difference("transcreation"), twRank - hkRank]];
  });
}

function fitWithinFilmRanks(observations) {
  if (observations.length < 4) return null;
  // Centering fits a market intercept. The two slopes compare each strategy with literal translation.
  const means = observations[0].map((_, i) =>
    observations.reduce((sum, row) => sum + row[i], 0) / observations.length);
  let expVar = 0, transVar = 0, cross = 0, expRank = 0, transRank = 0;
  for (const [exp, trans, rank] of observations) {
    const x = exp - means[0];
    const z = trans - means[1];
    const y = rank - means[2];
    expVar += x * x;
    transVar += z * z;
    cross += x * z;
    expRank += x * y;
    transRank += z * y;
  }
  const determinant = expVar * transVar - cross * cross;
  if (determinant <= 1e-9) return null;
  return [(transVar * expRank - cross * transRank) / determinant, (expVar * transRank - cross * expRank) / determinant];
}

function withinFilmRankAnalysis(rows, scenario) {
  const measure = scenario === "reported" ? grossFor : grossPerMillion;
  const films = rows.filter(row => hasPairedPositiveGrosses(row) &&
    (scenario !== "horror-tagged" || hasHorrorTag(row)) &&
    MARKETS.every(market => measure(row, market) > 0));
  const ranks = pairedFilmRanks(films, measure);
  const observations = withinFilmObservations(ranks);
  const outcome = fitWithinFilmRanks(observations);
  const result = {
    ranks,
    ranked: ranks.length,
    modeled: observations.length,
    different: observations.filter(([exp, trans]) => exp || trans).length,
    estimates: []
  };
  if (!outcome) return result;

  const draws = [[], []];
  const random = mulberry32(20261210);
  for (let i = 0; i < WITHIN_FILM_RESAMPLES; i++) {
    // Resample whole films and rerank in both markets so the two local grosses always stay paired.
    const sample = films.map(() => films[Math.floor(random() * films.length)]);
    const fit = fitWithinFilmRanks(withinFilmObservations(pairedFilmRanks(sample, measure)));
    fit?.forEach((value, index) => draws[index].push(value));
  }
  if (!draws[0].length) return result;
  result.estimates = outcome.map((value, i) => {
    const sorted = draws[i].sort((a, b) => a - b);
    const quantile = fraction => {
      const position = fraction * (sorted.length - 1);
      const floor = Math.floor(position);
      return sorted[floor] + (position - floor) * (sorted[Math.ceil(position)] - sorted[floor]);
    };
    return {
      key: WITHIN_FILM_STRATEGIES[i + 1],
      value,
      low: quantile(0.025),
      high: quantile(0.975)
    };
  });
  return result;
}

const intervalIncludesZero = ({ low, high }) => low <= 0 && high >= 0;

function getWithinFilmResult(scenario) {
  if (withinFilmCorpus !== state.all) {
    withinFilmScenarios.clear();
    withinFilmCorpus = state.all;
  }
  if (!withinFilmScenarios.has(scenario)) {
    withinFilmScenarios.set(scenario, withinFilmRankAnalysis(state.all, scenario));
  }
  return withinFilmScenarios.get(scenario);
}

function renderResearchAnswer() {
  if (!state.all.length) return;
  const primary = getWithinFilmResult("per-capita");
  const headline = $("#research-answer-headline");
  const evidence = $("#research-answer-evidence");
  const scope = $("#research-answer-scope");
  if (!headline || !evidence || !scope || !primary.estimates.length) return;
  const uncertain = primary.estimates.every(intervalIncludesZero);
  headline.textContent = uncertain
    ? local("Plot Twist… No Clear Box-Office Winner", "片名各出奇招，票房未分勝負")
    : local("Some strategies rank differently in the paired sample", "在兩地都有票房數據的電影中，部分譯法的票房排名有差異");
  evidence.textContent = uncertain ? local(
    `I compared the same ${primary.ranked} films across Hong Kong and Taiwan. Literal translation, explicitation and transcreation showed no consistent advantage in box-office rank.`,
    `比較港、台都有票房數據的 ${primary.ranked} 部電影後，未見直譯、顯化或創譯有穩定的票房排名優勢。`
  ) : local(
    `The comparison ranks the same ${primary.ranked} films in both markets and uses literal translation as the reference for explicitation and transcreation.`,
    `比較把同一批 ${primary.ranked} 部電影在兩地分別排名，再以直譯為基準，比較顯化和創譯。`
  );
  scope.textContent = local(
    "Only two titles in each market used transliteration, and no films with domesticated titles had box-office figures in both markets.",
    "配對樣本中，香港和台灣各只有兩個音譯片名；歸化則沒有兩地均有票房的個案。"
  );
}

const pairedStrategyKey = ({ row }) => `${strategyFor(row, "hk")}/${strategyFor(row, "tw")}`;
const pairedStrategyLabel = key => key.split("/").map(strategy => strategyName(strategy)).join(" → ");
const rankGap = ({ hkRank, twRank }) => twRank - hkRank;

function rankDirection(point) {
  const gap = rankGap(point);
  return gap > 0 ? "tw" : gap < 0 ? "hk" : "tie";
}

function countRankDirections(ranks) {
  const counts = { hk: 0, tw: 0, tie: 0 };
  for (const point of ranks) counts[rankDirection(point)]++;
  return counts;
}

function renderPairedScatter(ranks, selectedPair, selected, number) {
  const x = rank => 75 + 3.6 * rank;
  const y = rank => 380 - 3.6 * rank;
  const ticks = [0, 25, 50, 75, 100].map(rank => `
    <path d="M ${x(rank)} 20 V 380 M 75 ${y(rank)} H 435"/>
    <text x="${x(rank)}" y="400" text-anchor="middle">${rank}</text>
    <text x="64" y="${y(rank) + 5}" text-anchor="end">${rank}</text>`).join("");
  const activePoints = new Set(selected);
  const otherDots = ranks.filter(point => !activePoints.has(point)).map(({ hkRank, twRank }) =>
    `<circle class="paired-context-dot" cx="${x(hkRank)}" cy="${y(twRank)}" r="3" aria-hidden="true"/>`).join("");
  const dots = selected.map(point => {
    const { row, hkRank, twRank } = point;
    const direction = rankDirection(point);
    const film = `${row.source_text} (${row.year})`;
    const description = local(
      `${film}. Hong Kong: ${row.hk_title}, ${strategyName(strategyFor(row, "hk"))}, rank ${number.format(hkRank)}. Taiwan: ${row.tw_title}, ${strategyName(strategyFor(row, "tw"))}, rank ${number.format(twRank)}.`,
      `${film}。香港《${row.hk_title}》，${strategyName(strategyFor(row, "hk"))}，排名 ${number.format(hkRank)}。台灣《${row.tw_title}》，${strategyName(strategyFor(row, "tw"))}，排名 ${number.format(twRank)}。`
    );
    return `<a class="paired-rank-dot ${direction}" href="${esc(sitePageUrl("explore.html", { q: row.imdb_id }, "#film-titles"))}"
      aria-label="${esc(description)}">
      <title>${esc(description)}</title>
      <circle cx="${x(hkRank)}" cy="${y(twRank)}" r="4.6"/>
    </a>`;
  }).join("");
  const counts = countRankDirections(selected);
  const names = {
    hk: local("Hong Kong higher", "香港排名較高"),
    tie: local("Same rank", "兩地同排名"),
    tw: local("Taiwan higher", "台灣排名較高")
  };
  const sample = selectedPair === "all"
    ? local(`Showing all ${ranks.length} films with box-office figures in both markets.`, `顯示全部 ${ranks.length} 部在港、台都有票房數據的電影。`)
    : local(`The selected strategies match ${selected.length} of ${ranks.length} films.`, `${ranks.length} 部電影中，有 ${selected.length} 部採用所選的譯法組合。`);
  return `
    <figure class="paired-rank-figure" aria-labelledby="paired-chart-caption">
      <figcaption id="paired-chart-caption">${local("Where does the same film rank higher?", "同一部電影在哪個市場排名較高？")}</figcaption>
      <p class="paired-chart-instructions">${local(
        "Each dot is a film. Above the diagonal, Taiwan ranks higher. Below it, Hong Kong ranks higher.",
        "每點代表一部電影。斜線上方代表台灣排名較高，下方代表香港排名較高。")}</p>
      <p class="paired-sample" aria-live="polite">${esc(sample)}</p>
      <div class="paired-rank-counts" aria-label="${local("Rank counts", "排名片數")}">
        ${["hk", "tie", "tw"].map(key => `<div class="${key}"><strong>${counts[key]}</strong><span>${names[key]}</span></div>`).join("")}
      </div>
      <svg class="paired-scatter" viewBox="0 0 477 438" role="group" aria-labelledby="paired-chart-caption">
        <path class="tw-area" d="M 75 20 H 435 L 75 380 Z"/>
        <path class="hk-area" d="M 75 380 H 435 V 20 Z"/>
        <g class="paired-grid" aria-hidden="true">${ticks}</g>
        <path class="paired-diagonal" d="M 75 380 L 435 20" aria-hidden="true"/>
        <g class="paired-axis-labels" aria-hidden="true">
          <text x="255" y="430" text-anchor="middle">${local("Hong Kong box-office percentile", "香港票房百分位")}</text>
          <text x="19" y="200" text-anchor="middle" transform="rotate(-90 19 200)">${local("Taiwan box-office percentile", "台灣票房百分位")}</text>
        </g>
        ${otherDots}${dots}
      </svg>
      <p class="coverage-note">${otherDots ? local("Gray dots show the other films. ", "灰點代表其他電影。") : ""}${local(
        "A higher percentile means a higher rank. Select a coloured dot to open its film in Explore.",
        "百分位越高，排名越高。點選彩色圓點可在探索頁查看該部電影。")}</p>
    </figure>`;
}

function renderWithinFilmRanks() {
  const chart = $("#paired-rank-results");
  if (!chart || !state.all.length) return;
  const scenario = $("#paired-rank-scenario").value;
  const pair = $("#paired-rank-pair");
  const { ranks, estimates } = getWithinFilmResult(scenario);
  const groups = [...Map.groupBy(ranks, pairedStrategyKey)].sort((a, b) => b[1].length - a[1].length);
  const requestedPair = pair.value || new URLSearchParams(location.search).get("rank-pair");
  const selectedPair = groups.some(([key]) => key === requestedPair) ? requestedPair : "all";
  pair.innerHTML = `<option value="all">${local(`All ${ranks.length} films`, `全部 ${ranks.length} 部電影`)}</option>` +
    groups.map(([key, films]) => `<option value="${esc(key)}">${esc(pairedStrategyLabel(key))} (${films.length})</option>`).join("");
  pair.value = selectedPair;
  pair.disabled = !ranks.length;
  const visibleGroups = selectedPair === "all" ? groups : groups.filter(([key]) => key === selectedPair);
  const selected = visibleGroups.flatMap(([, films]) => films);
  const number = new Intl.NumberFormat(document.documentElement.lang, { maximumFractionDigits: 1 });
  chart.innerHTML = ranks.length
    ? renderPairedScatter(ranks, selectedPair, selected, number)
    : `<p class="coverage-note">${local("These filters match no films with comparable box-office figures.", "目前沒有符合條件且有可比較票房的電影。")}</p>`;

  $("#same-film-ranks tbody").innerHTML = visibleGroups.map(([key, films]) => {
    const counts = countRankDirections(films);
    return `<tr><th scope="row"><a href="${esc(sitePageUrl("explore.html", { pair: key }, "#film-titles"))}">${esc(pairedStrategyLabel(key))}</a></th>
      <td>${films.length}</td><td>${counts.hk}</td><td>${counts.tie}</td><td>${counts.tw}</td></tr>`;
  }).join("");

  const model = $("#paired-model-results");
  if (!estimates.length) {
    model.textContent = local("There are too few films here to estimate whether strategy and box-office rank are related.", "可比較的電影太少，無法估算譯法與票房排名有甚麼關係。");
    return;
  }
  model.innerHTML = `<p>${local("How each strategy compared with literal translation in this sample.", "在這個樣本中，各策略與直譯的比較。")}</p>
    <ul>${estimates.map(estimate => {
      const result = intervalIncludesZero(estimate)
        ? local("No clear difference in rank", "未見明確排名差異")
        : estimate.low > 0 ? local("Tended to rank higher", "排名傾向較高") : local("Tended to rank lower", "排名傾向較低");
      return `<li>${strategySearchLink(estimate.key)} · ${result}</li>`;
    }).join("")}</ul>`;
}

function renderRankOutcomeHeatmap() {
  const target = $("#rank-outcome-heatmap");
  target.hidden = state.market !== "both";
  if (target.hidden) return;

  const comparable = state.all.filter(row => hasPairedPositiveGrosses(row) && hasComparisonGross(row));
  const visibleIds = new Set(state.rows.map(row => row.imdb_id));
  const ranks = pairedFilmRanks(comparable, comparisonGross).filter(({ row }) => {
    const hk = strategyFor(row, "hk");
    const tw = strategyFor(row, "tw");
    return visibleIds.has(row.imdb_id) && hk !== tw && WITHIN_FILM_STRATEGIES.includes(hk) && WITHIN_FILM_STRATEGIES.includes(tw);
  });
  const groups = [...Map.groupBy(ranks, pairedStrategyKey)].sort((a, b) => b[1].length - a[1].length);
  const heading = local("When Hong Kong and Taiwan use different strategies, which is linked to a higher box-office rank?", "兩地譯法不同時，哪種譯法對應較高的票房排名？");
  if (!groups.length) {
    target.innerHTML = `<figure class="rank-outcome-figure"><figcaption>${heading}</figcaption><p class="empty-chart">${local(
      "No films in this view have both comparable box-office figures and different common strategies in the two markets.", "目前沒有符合篩選、兩地都有可比較票房，而且採用不同常見譯法的電影。")}</p></figure>`;
    return;
  }

  const [largestKey, largest] = groups[0];
  const [hkStrategy, twStrategy] = largestKey.split("/").map(key => strategyName(key));
  const outcome = countRankDirections(largest);
  const nearSplit = Math.min(outcome.hk, outcome.tw) >= .4 * largest.length;
  const example = nearSplit ? local(
    `Of the ${largest.length} films that used ${hkStrategy.toLowerCase()} in Hong Kong and ${twStrategy.toLowerCase()} in Taiwan, ${outcome.hk} ranked higher in Hong Kong and ${outcome.tw} ranked higher in Taiwan${outcome.tie ? `, with ${outcome.tie} tied` : ""}. The split is nearly even, so this pairing shows little sign of a ranking advantage in either market.`,
    `${largest.length} 部電影在香港用${hkStrategy}、在台灣用${twStrategy}。其中 ${outcome.hk} 部在香港排名較高，${outcome.tw} 部在台灣排名較高${outcome.tie ? `，另有 ${outcome.tie} 部排名相同` : ""}。兩邊的片數相近，未見哪一地有明顯優勢。`
  ) : "";
  const nextSize = groups[1]?.[1].length;
  const coverage = nextSize ? local(
    `Each other strategy pairing has at most ${nextSize} films, so its results may depend on just a few titles.`,
    `其他譯法組合每組最多只有 ${nextSize} 部電影，個別電影就可能左右結果。`
  ) : "";
  const columns = [
    ["hk", local("HK higher", "香港較高")], ["tie", local("Tied", "同排名")], ["tw", local("Taiwan higher", "台灣較高")]
  ];
  target.innerHTML = `<figure class="rank-outcome-figure" aria-labelledby="rank-outcome-caption">
    <figcaption id="rank-outcome-caption">${heading}</figcaption>
    ${example || coverage ? `<p class="graph-takeaway">${esc([example, coverage].filter(Boolean).join(" "))}</p>` : ""}
    <div class="table-wrap"><table class="rank-heatmap-table" aria-labelledby="rank-outcome-caption">
      <thead><tr><th scope="col">${local("HK → Taiwan strategy", "香港 → 台灣譯法")}</th>
        ${columns.map(([, label]) => `<th scope="col">${label}</th>`).join("")}
        <th scope="col">${local("Films", "片數")}</th></tr></thead>
      <tbody>${groups.map(([key, films]) => {
        const counts = countRankDirections(films);
        return `<tr><th scope="row"><button type="button" data-crossover="${esc(key)}" aria-pressed="${state.crossover === key}">${esc(pairedStrategyLabel(key))}</button></th>
          ${columns.map(([market]) => `<td class="rank-heatmap-cell ${market}" style="--heat:${counts[market] ? 12 + 46 * counts[market] / films.length : 0}%">${counts[market]}</td>`).join("")}
          <td>${films.length}</td></tr>`;
      }).join("")}</tbody></table></div>
    <p class="coverage-note">${local(
      `Based on ${grossMeasureLabel()}. Ranks use the full paired sample. Read each strategy pair Hong Kong first, Taiwan second. Stronger colour means a larger share of that row. Select a pair to see all matching titles in the corpus, including films with no paired grosses.`,
      `以${grossMeasureLabel()}計算，排名以完整配對樣本為準。每組先列香港譯法，再列台灣譯法。顏色越深代表該結果在組內越常見。點選配對可查看語料中符合該配對的電影，包括缺少配對票房的電影。`
    )}</p>
  </figure>`;
}
