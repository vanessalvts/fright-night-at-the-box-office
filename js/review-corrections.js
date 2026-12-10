const APPROVED_REVIEW_KEY = "fright-approved-reviews-v1";
const STRATEGY_CODEBOOK_VERSION = "domestication-v1";
const TITLE_REVIEW_MARKETS = ["en", "hk", "tw"];
const proposedTitleField = market => `proposed_${market}_title`;
const reviewTitleField = market => market === "en" ? "source_text" : market + "_title";

function approvedReviews() {
  try { return JSON.parse(localStorage.getItem(APPROVED_REVIEW_KEY) || "{}"); }
  catch { return {}; }
}

function reviewEvidenceUrl(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch { return ""; }
}

function currentStrategyApproval(row, market, approval) {
  // The restored codebook supersedes earlier four-category decisions for these titles.
  if (row[`${market}_strategy`] === "domestication" && approval?.codebookVersion !== STRATEGY_CODEBOOK_VERSION &&
      approval?.value !== "domestication") return null;
  return approval;
}

function applyApprovedReviews(rows) {
  const approved = approvedReviews();
  const titleCues = ["恐怖", "驚嚇", "惊吓", "驚悚", "惊悚", ..."恐驚惊悚鬼靈灵魔妖咒陰阴屍尸血殺杀亡骸凶厄噬怨邪魂魅怪異异"];
  const hanRuns = value => value.match(/\p{Script=Han}+/gu) ?? [];
  return rows.map(row => {
    const fix = approved[row.imdb_id];
    if (!fix) return row;
    const result = { ...row };
    if (fix.title) {
      for (const market of TITLE_REVIEW_MARKETS) {
        const proposed = fix.title.values[market];
        if (!proposed) continue;
        result[reviewTitleField(market)] = proposed;
        const source = fix.title.sources?.[market] || fix.title.source;
        if (market === "en") {
          result.original_title = result.key_term = proposed;
          if (source) result.original_title_source = source;
        } else {
          result[market + "_length"] = [...norm(proposed)].filter(char => /[\p{L}\p{N}]/u.test(char)).length;
          const hits = titleCues.filter(cue => proposed.includes(cue));
          result[market + "_horror_cue"] = hits.length > 0;
          result[market + "_cue_terms"] = hits.join(",");
          if (source) {
            result[market + "_title_source"] = source;
            result[market + "_title_provider"] = local("Source supplied by the reviewer", "核查者提供的來源");
          }
        }
      }
      result.target_text = `HK「${result.hk_title}」／TW「${result.tw_title}」`;
      result.length_gap = result.hk_length - result.tw_length;
      const tw = hanRuns(result.tw_title);
      let shared = 0;
      for (const part of hanRuns(result.hk_title)) {
        for (let i = 0; i < part.length; i++) {
          for (let end = i + shared + 1; end <= part.length; end++) {
            if (tw.some(run => run.includes(part.slice(i, end)))) shared = end - i;
          }
        }
      }
      result.shared_run = shared;
      result.human_checked = "yes";
    }
    for (const market of MARKETS) {
      const approval = currentStrategyApproval(row, market, fix.strategy?.[market]);
      if (approval) result[market + "_strategy"] = approval.value;
    }
    return result;
  });
}

function reviewImportOperations(file, sample) {
  const lines = file.replace(/^\uFEFF/, "").trimEnd().split(/\r?\n/);
  const headers = lines.shift().split("\t");
  const required = ["imdb_id", "english_title", "hk_title", "tw_title", "hk_strategy", "tw_strategy", "title_review"];
  if (!required.every(field => headers.includes(field)) || new Set(headers).size !== headers.length) return null;
  const records = [];
  for (const line of lines.filter(line => line.trim())) {
    const fields = line.split("\t");
    if (fields.length > headers.length) return null;
    records.push(Object.fromEntries(headers.map((key, i) => [key, fields[i]?.trim() || ""])));
  }
  return reviewApprovalOperations(records, sample);
}

function reviewApprovalOperations(records, sample) {
  const byId = new Map(sample.map(row => [row.imdb_id, row]));
  const approved = approvedReviews();
  const seen = new Set();
  const keysByName = new Map(Object.entries(STRATEGIES).map(([key, labels]) => [labels[0], key]));
  const operations = [];
  const skipped = [];
  const drafts = [];
  for (const record of records) {
    const row = byId.get(record.imdb_id);
    if (!row || seen.has(record.imdb_id)) return null;
    seen.add(record.imdb_id);
    const prior = approved[row.imdb_id];
    const proposed = Object.fromEntries(TITLE_REVIEW_MARKETS.map(m => [m, record[proposedTitleField(m)]?.trim() || ""]));
    const edits = TITLE_REVIEW_MARKETS.filter(m => proposed[m]);
    const draft = {
      status: ["correct", "error", "unresolved"].includes(record.title_review) ? record.title_review : "",
      note: record.title_correction_notes || record.correction_and_source || "",
      titleSource: reviewEvidenceUrl(record.title_correction_source),
      strategyNote: record.strategy_notes || "",
    };
    for (const market of TITLE_REVIEW_MARKETS) draft[proposedTitleField(market)] = proposed[market];
    for (const market of MARKETS) {
      const decision = record[market + "_strategy_review"];
      const code = keysByName.get(record[market + "_proposed_strategy"]);
      draft[market + "Strategy"] = decision === "correct" ? "correct"
        : decision === "incorrect" ? (code && code !== "uncoded" ? code : "error") : "";
      draft[market + "StrategySource"] = reviewEvidenceUrl(record[market + "_strategy_correction_source"]);
    }
    if (Object.values(draft).some(Boolean)) drafts.push({ id: row.id, values: draft });
    if (["correct", "error"].includes(record.title_review)) {
      const source = reviewEvidenceUrl(record.title_correction_source);
      const valid = edits.every(m => m === "en" ? /[A-Za-z]/.test(proposed[m]) && !/\p{Script=Han}/u.test(proposed[m]) : /\p{Script=Han}/u.test(proposed[m]));
      const stale = edits.some(m => {
        const current = row[reviewTitleField(m)];
        return current !== record[m === "en" ? "english_title" : m + "_title"] && current !== proposed[m];
      });
      if (record.title_review === "error" && (!edits.length || !source || !valid || stale)) {
        const missingSource = !source && edits.length;
        skipped.push(missingSource
          ? local(`${row.source_text} · “${edits.map(m => proposed[m]).join(" / ")}” needs a source for the corrected title.`, `${row.source_text} · 「${edits.map(m => proposed[m]).join("／")}」更正欠來源。`)
          : local(`${row.source_text} · check that the new title is valid and the original matches the current record.`, `${row.source_text} · 請確認新片名有效，而且更正前的片名與現有紀錄相符。`));
      } else if (record.title_review === "correct" && (edits.length || TITLE_REVIEW_MARKETS.some(m =>
        row[reviewTitleField(m)] !== record[m === "en" ? "english_title" : m + "_title"]))) {
        skipped.push(local(`${row.source_text} · title confirmation conflicts with the current record or a proposed edit.`, `${row.source_text} · 片名確認與現有紀錄或建議更正不符。`));
      } else if (row.human_checked !== "yes" || edits.some(m => row[reviewTitleField(m)] !== proposed[m]) ||
          (draft.note && draft.note !== prior?.title?.note)) {
        operations.push({
          kind: "title", row, values: proposed, source, note: record.title_correction_notes || record.correction_and_source || "",
          description: edits.map(m => `${m.toUpperCase()} · ${row[reviewTitleField(m)]} → ${proposed[m]}`).join(" · ") ||
            local("Confirm the three current titles", "確認三個現有片名"),
        });
      }
    }
    for (const market of MARKETS) {
      const decision = record[market + "_strategy_review"];
      if (decision !== "correct" && decision !== "incorrect") continue;
      const current = strategyFor(row, market);
      const proposedCode = decision === "correct" ? current : keysByName.get(record[market + "_proposed_strategy"]);
      if (!proposedCode || proposedCode === "uncoded" ||
          (proposedCode !== current || decision === "correct") && STRATEGIES[current][0] !== record[market + "_strategy"]) {
        skipped.push(local(`${row.source_text} · ${t(market)} choose a strategy and check that the previous strategy matches the current record.`, `${row.source_text} · ${t(market)}請選擇分類，並核對修改前的分類是否與現有紀錄相符。`));
        continue;
      }
      const suppliedSource = record[market + "_strategy_correction_source"];
      const source = reviewEvidenceUrl(suppliedSource);
      if (suppliedSource && !source) {
        skipped.push(local(`${row.source_text} · ${t(market)} strategy evidence URL is invalid.`, `${row.source_text} · ${t(market)}策略來源網址無效。`));
        continue;
      }
      const previous = prior?.strategy?.[market];
      if (previous?.value === proposedCode && previous.source === source && previous.note === draft.strategyNote) continue;
      const changed = proposedCode !== current;
      operations.push({ kind: "strategy", row, market, value: proposedCode, source, note: draft.strategyNote,
        changed: changed || Boolean(previous?.changed),
        description: changed ? `${t(market)} · ${strategyName(current)} → ${strategyName(proposedCode)}`
          : local(`${t(market)} · Confirm ${strategyName(current)}`, `${t(market)} · 確認${strategyName(current)}`) });
    }
  }
  return { operations, skipped, drafts };
}

function bindReviewImport() {
  const input = $("#review-import");
  const preview = $("#review-import-preview");
  const status = $("#review-import-status");
  const restore = $("#review-restore-notes");
  let pending = [];
  let drafts = [];
  function showPreview(result, selectAll, fromFile) {
    pending = result.operations;
    drafts = result.drafts;
    restore.hidden = !fromFile || !drafts.length;
    restore.disabled = restore.hidden;
    for (const kind of ["title", "strategy"]) {
      const list = $(`#review-import-${kind}`);
      list.innerHTML = pending.map((op, i) => op.kind !== kind ? "" : `<li>
        <label><input type="checkbox" data-approve-index="${i}" ${selectAll ? "checked" : ""}> <strong>${esc(op.row.source_text)}</strong> · ${esc(op.description)}</label>
        ${op.source ? `<a href="${esc(op.source)}" target="_blank" rel="noopener">${local("Evidence", "來源")}</a>` : ""}
        ${op.kind === "strategy" ? `<a href="${esc(sitePageUrl("codebook.html", {}, "#" + op.value))}" target="_blank" rel="noopener">${local("Codebook rule", "編碼簿規則")}</a>` : ""}
        </li>`).join("");
      $(`#review-apply-${kind}`).disabled = !list.querySelector("input:checked");
    }
    $("#review-import-skipped").textContent = result.skipped.join("\n");
    preview.hidden = !pending.length && !result.skipped.length;
    status.textContent = local(`${pending.length} proposed approvals. ${result.skipped.length} entries need more information.`, `${pending.length} 項待確認，${result.skipped.length} 項需補資料。`);
  }
  $("#review-preview-saved").addEventListener("click", () => {
    const sample = seededSample(state.all, 50, 20261205);
    showPreview(reviewApprovalOperations(reviewChecklistRecords(sample), sample), true, false);
  });
  restore.addEventListener("click", () => {
    const saved = reviewStorage();
    for (const { id, values } of drafts) {
      const entry = reviewEntry(saved, id);
      for (const [key, value] of Object.entries(values)) if (value && !entry[key]) entry[key] = value;
      saved[id] = entry;
    }
    try { localStorage.setItem("fright-review-v1", JSON.stringify(saved)); }
    catch { status.textContent = local("The browser could not save the notes.", "瀏覽器未能儲存筆記。"); return; }
    renderReview();
    restore.disabled = true;
    status.textContent = local("Imported notes into blank fields. Existing notes were kept.", "已將匯入筆記填入空白欄位，保留原有筆記。");
  });
  input.addEventListener("change", async () => {
    const file = input.files[0];
    if (!file) return;
    pending = [];
    drafts = [];
    restore.hidden = true;
    preview.hidden = true;
    status.textContent = "";
    try {
      const result = reviewImportOperations(await file.text(), seededSample(state.all, 50, 20261205));
      if (!result) throw new Error(local("Use an exported TSV from this 50-film checklist.", "請使用由這份 50 部電影清單匯出的 TSV。"));
      showPreview(result, false, true);
    } catch (error) {
      status.textContent = error.message;
    } finally { input.value = ""; }
  });
  preview.addEventListener("change", () => {
    for (const kind of ["title", "strategy"]) {
      $(`#review-apply-${kind}`).disabled = !$(`#review-import-${kind} input:checked`);
    }
  });
  for (const kind of ["title", "strategy"]) {
    $(`#review-apply-${kind}`).addEventListener("click", () => {
      const checked = $$("input:checked", $(`#review-import-${kind}`));
      const data = approvedReviews();
      const conflict = checked.some(field => {
        const op = pending[Number(field.dataset.approveIndex)];
        const fix = data[op.row.imdb_id];
        if (kind === "strategy") {
          const code = currentStrategyApproval(op.row, op.market, fix?.strategy?.[op.market])?.value;
          return code && code !== strategyFor(op.row, op.market) && code !== op.value;
        }
        return TITLE_REVIEW_MARKETS.some(market => {
          const title = fix?.title?.values[market];
          return title && title !== op.row[reviewTitleField(market)] && title !== op.values[market];
        });
      });
      if (conflict) {
        status.textContent = local("A selected record changed in another tab. Reload and import again.", "另一個分頁已更改所選紀錄。請重新載入再匯入。");
        return;
      }
      for (const field of checked) {
        const op = pending[Number(field.dataset.approveIndex)];
        const fix = data[op.row.imdb_id] ??= {};
        if (kind === "title") {
          const values = { ...fix.title?.values };
          const sources = { ...fix.title?.sources };
          for (const market of TITLE_REVIEW_MARKETS) {
            if (!op.values[market]) continue;
            values[market] = op.values[market];
            sources[market] = op.source;
          }
          fix.title = { values, sources, note: op.note };
        } else {
          (fix.strategy ??= {})[op.market] = {
            value: op.value, source: op.source, note: op.note, changed: op.changed,
            codebookVersion: STRATEGY_CODEBOOK_VERSION
          };
        }
      }
      try { localStorage.setItem(APPROVED_REVIEW_KEY, JSON.stringify(data)); }
      catch { status.textContent = local("The browser could not save the approvals.", "瀏覽器未能儲存確認記錄。"); return; }
      state.all = applyApprovedReviews(state.all);
      renderReview();
      for (const field of checked) field.closest("li").remove();
      $(`#review-apply-${kind}`).disabled = true;
      status.textContent = local(`Applied ${checked.length} approved ${kind === "title" ? "title" : "strategy"} entries in this browser.`, `已在此瀏覽器套用 ${checked.length} 筆${kind === "title" ? "片名" : "策略"}核查。`);
    });
  }
}

function renderManualReviewProgress() {
  const sample = seededSample(state.all, 50, 20261205);
  const saved = reviewStorage();
  const banner = $("#approved-review-summary");
  const approvals = approvedReviews();
  const titleCount = sample.filter(row => row.human_checked === "yes").length;
  const corrections = sample.filter(row => row.title_review_outcome === "corrected" ||
    Object.values(approvals[row.imdb_id]?.title?.values || {}).some(Boolean));
  const flagged = sample.filter(row => row.title_review_outcome === "flag_resolved" ||
    reviewEntry(saved, row.id).status === "error");
  const recorded = sample.filter(row => row.human_checked === "yes" ||
    ["correct", "error"].includes(reviewEntry(saved, row.id).status)).length;
  const reconciled = row => Boolean(row.title_review_outcome && row.human_checked === "yes") ||
    (corrections.includes(row) && TITLE_REVIEW_MARKETS.every(market => {
    const proposed = reviewEntry(saved, row.id)[proposedTitleField(market)]?.trim();
    return !proposed || proposed === row[reviewTitleField(market)];
  }));
  const pending = flagged.filter(row => !reconciled(row)).length;
  const flags = new Set([...flagged, ...corrections]).size;
  const acceptedStrategies = sample.flatMap(row => MARKETS.map(market =>
    currentStrategyApproval(row, market, approvals[row.imdb_id]?.strategy?.[market])).filter(Boolean));
  const changedCount = acceptedStrategies.filter(review => review.changed).length;
  banner.hidden = false;
  banner.textContent = local(
    `${recorded} of ${sample.length} films have been checked. ${titleCount} are marked human_checked = yes. ${flags} titles were flagged, ${corrections.length} were corrected, and ${pending} remain unresolved.` +
      (acceptedStrategies.length ? ` This browser also has ${acceptedStrategies.length} applied strategy decisions, including ${changedCount} changes.` : ""),
    `${sample.length} 部中有 ${recorded} 部已有片名判定，${titleCount} 部標為已人工核查。曾標記 ${flags} 部，已更正 ${corrections.length} 部，${pending} 部待核實。` +
      (acceptedStrategies.length ? ` 此瀏覽器另有 ${acceptedStrategies.length} 項策略判定已套用，其中 ${changedCount} 項改動原分類。` : "")
  );
  const notes = $("#approved-strategy-notes");
  const notedFilms = sample.map((row, index) => {
    const strategies = approvals[row.imdb_id]?.strategy;
    const comments = [...new Set(MARKETS.map(market => strategies?.[market]?.note).filter(note => note?.trim()))];
    if (!comments.length) return "";
    const markets = MARKETS.filter(market => strategies?.[market]).map(market => `${t(market)} · ${strategyName(strategies[market].value)}`);
    return `<li><strong>${index + 1}. ${esc(row.source_text)}</strong> · ${esc(markets.join(" / "))}
      ${comments.map(note => `<p style="white-space: pre-line">${esc(note)}</p>`).join("")}</li>`;
  }).join("");
  notes.hidden = !notedFilms;
  $("ul", notes).innerHTML = notedFilms;
}

function renderCorpusReport() {
  const rows = state.all;
  const paired = rows.filter(hasPairedPositiveGrosses);
  const keys = Object.keys(STRATEGIES).filter(key => key !== "uncoded");
  const format = new Intl.NumberFormat(document.documentElement.lang, { style: "percent", maximumFractionDigits: 1, minimumFractionDigits: 1 });
  const percent = (n, total) => total ? format.format(n / total) : "—";
  const count = (list, market, key) => list.filter(row => strategyFor(row, market) === key).length;
  const cells = list => list.map(value => `<td>${esc(value)}</td>`).join("");
  const sectionBody = id => $(`table[aria-labelledby="${id}"] tbody`);
  const strategyRow = (key, values) => `<tr><th scope="row">${esc(strategyName(key))}</th>${cells(values)}</tr>`;
  const set = (id, text) => { $(`#${id}`).textContent = text; };

  sectionBody("strategy-patterns").innerHTML = keys.map(key => strategyRow(key, MARKETS.map(market => {
    const n = count(rows, market, key);
    return `${n} (${percent(n, rows.length)})`;
  }))).join("");
  const same = rows.filter(row => row.hk_strategy === row.tw_strategy).length;
  set("report-strategy-takeaway", MARKETS.map(market => {
    const sorted = keys.map(key => [key, count(rows, market, key)]).sort((a, b) => b[1] - a[1]);
    return `${t(market)} · ${strategyName(sorted[0][0])} ${percent(sorted[0][1], rows.length)}`;
  }).join(" · "));
  set("report-pair-takeaway", local(`${same} films (${percent(same, rows.length)}) use the same strategy in both markets.`,
    `${same} 部電影（${percent(same, rows.length)}）兩地用同一策略。`));

  const leaders = MARKETS.map(market => {
    const groups = Map.groupBy(paired, row => strategyFor(row, market));
    const [leading] = keys.map(key => {
      const group = groups.get(key) ?? [];
      return { key, total: group.length, top: group.filter(row => tierFor(row, market) === "high").length };
    }).filter(group => group.total > 2)
      .sort((a, b) => b.top / b.total - a.top / a.total);
    return leading && { market, ...leading };
  });
  const topByMarket = leaders.filter(Boolean).map(({ market, key, top, total }) =>
    local(`${strategyName(key).toLowerCase()} led in ${t(market)} (${top} of ${total})`,
      `${t(market)}以${strategyName(key)}最常打入前兩成（${total} 部中有 ${top} 部）`));
  const topTakeaway = topByMarket.length ? local(
    `Among strategies with at least three films, ${topByMarket.join(" and ")}.`,
    `只比較有至少三部電影的譯法，${topByMarket.join("，")}。`
  ) : local("There are too few films to compare top 20% rates.", "電影數目太少，未能比較前兩成入榜率。");
  set("report-top-takeaway", topTakeaway);
  const [hk, tw] = leaders;
  set("report-conclusion-top", hk?.key === "transcreation" && tw?.key === "literal"
    ? local(`Among the common strategies in Taiwan, films with literal titles reached the local top 20% most often. ${tw.top === 7 ? "Seven" : tw.top} of the ${tw.total} films with literal titles made it into that group. In Hong Kong, transcreation had the highest rate, with ${hk.top} of ${hk.total} films reaching the top 20%. The rates for the three common strategies were closer in Hong Kong.`,
      `在台灣的常見譯法中，直譯組最常進入當地票房前兩成，${tw.total} 部電影中有 ${tw.top} 部入榜。在香港，創譯組的入榜率最高，${hk.total} 部中有 ${hk.top} 部進入前兩成。香港三種常見譯法的入榜率較為接近。`)
    : topTakeaway);

  const titles = measureStrategyShares(paired, keys, "titles").distribution;
  const gross = measureStrategyShares(paired, keys, "gross").distribution;
  set("report-tw-literal-share", local(
    `In Taiwan, films with literal titles made up ${format.format(titles.tw.shares.literal)} of the sample and earned ${format.format(gross.tw.shares.literal)} of its box office.`,
    `台灣用直譯片名的電影佔樣本 ${format.format(titles.tw.shares.literal)}，取得樣本票房的 ${format.format(gross.tw.shares.literal)}。`));
  set("report-transcreation-share", MARKETS.map(market => {
    const filmShare = format.format(titles[market].shares.transcreation);
    const grossShare = format.format(gross[market].shares.transcreation);
    return local(`In ${t(market)}, films with transcreated titles made up ${filmShare} of the sample and earned ${grossShare} of its box office.`,
      `${t(market)}用創譯片名的電影佔樣本 ${filmShare}，取得樣本票房的 ${grossShare}。`);
  }).join(" "));
}
