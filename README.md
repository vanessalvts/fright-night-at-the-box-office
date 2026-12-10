# Fright Night at the Box Office

A bilingual corpus explorer for 500 original English horror and related titles and their Chinese translations in Hong Kong and Taiwan. Open the explorer, learning report, codebook, and verification journal from the site.

## Run locally

From this directory, run `python3 -m http.server 8765 --bind 127.0.0.1` and open `http://127.0.0.1:8765/`. The site is static and uses no external runtime dependencies.

## Data and reproducibility

The base corpus sampled 500 of 630 documented IMDb and Wikidata candidates using seed `20261119`. The English-original screen retains 276 baseline films. After adding 25 qualifying records from the candidate pool, I added 199 more with English originals corroborated by IMDb Basics and Wikidata. The completed title corpus contains 500 films. All 500 films have draft strategy codes for both markets, and 105 have positive USD pairs. Each of the 199 additions carries a source link for the English, Hong Kong, and Taiwan titles. The explorer joins current evidence by IMDb ID. The screen, its evidence basis and each decision are recorded in [the audit CSV](data/english-original-screen.csv). To reproduce the screen, save the original corpus with `git show HEAD:data/corpus.json` (use the pre-screen commit if the revision is already committed), then run `python3 scripts/screen_english_originals.py BASELINE_JSON IMDB_BASICS_GZ SNAPSHOT_DATE`.

- `data/market-evidence.csv` has one draft semantic code per market, including archived rows from the 500-film baseline under the four-strategy [codebook](Codebook.md).
- `data/four-strategy-review.csv` records the case-level decisions in the four-strategy revision. The old creative-retitling label maps to transcreation for titles whose coding decision carries forward.
- `data/subgenre-tags.txt` has ten horror subgenre tags and three overlapping adjacent genre tags, with multiple tags permitted per film.
- `data/territorial-grosses.csv` stores reported Box Office Mojo USD amounts. The generated overlay links each figure to its title summary. The comparison charts use these reported USD figures.
- `data/population.json` stores annual 1 July population estimates for Hong Kong and Taiwan from UN World Population Prospects 2024. The per-million view divides reported grosses by the population in each film’s catalogue year. Values from 2024 are medium projections.
- The scatter plot and box-office tiers use the films with positive USD grosses in both Hong Kong and Taiwan. Each market’s percentile runs from 0 to 100, with ties assigned their average rank. The highest and lowest groups use thresholds of 80 and 20. Filters leave those ranks fixed. The treemap compares strategy shares by title count or by reported box office.
- `data/official-local-grosses.csv` contains native-currency matches from the [Taiwan national box-office API](https://data.gov.tw/dataset/94224) and the [Hong Kong Film Development Fund dataset](https://data.gov.hk/en-data/dataset/hk-cstb-cstb_ccida-hkboxoffice-for-fdf-projects). `python3 scripts/match_local_box_office.py TAIWAN_JSON HONG_KONG_CSV` regenerates this file from those downloaded snapshots.
- `data/hk-first-run-grosses.csv` contains independently matched first-run HKD figures from [Hong Kong Film Development Council yearbooks](https://www.fdc.gov.hk/en/publications.php), with per-row report links and release dates.
- The explorer's CSV export combines visible markets and filtered rows. Official local-currency records retain their currency and source.

The completed 15-title strategy worksheet is stored beside the site checkout at `../horror-title-atlas-review/domestication-pilot.csv`. The evidence build reads that local file before writing the strategy verification flags.

Run `python3 scripts/build_market_evidence.py` after updating evidence and `python3 scripts/verify_corpus.py` to check the base corpus. The journal samples 50 of the 500 eligible films with seed `20261205` and exports personal findings for incorporation into the corrected corpus. Browser-local journal entries alone do not change the corpus verification flag.

Review the [IMDb data terms](https://developer.imdb.com/non-commercial-datasets/), the [Box Office Mojo conditions](https://www.boxofficemojo.com/conditions/), and the [Wikidata licensing policy](https://www.wikidata.org/wiki/Wikidata:Licensing) before redistribution.

The explorer shows Mainland China reference titles in the both-market view. It uses Chinese-script IMDb aliases with region `CN`, explicit Wikidata `zh-cn` labels, and film catalogue entries, in that order. The [catalogue CSV](data/mainland-catalogue-titles.csv) records the film ID, credited source, direct link, and retrieval date. Most of the Douban entries were matched by IMDb ID and checked against release years using a [Douban data export](https://huggingface.co/datasets/YUEMING2/douban_movie_info). Other catalogue entries were checked against the film’s original title or other identifying credits. A catalogue entry shows how a film is listed in that source. Confirming a theatrical release requires separate evidence. All strategy coding and box-office analysis cover Hong Kong and Taiwan.

To regenerate, run `python3 -B scripts/build_mainland_titles.py AKAS_GZIP SNAPSHOT_DATE --wikidata-labels ENTITY_JSON`. The optional Wikidata JSON maps IMDb IDs to the corresponding entity records.
