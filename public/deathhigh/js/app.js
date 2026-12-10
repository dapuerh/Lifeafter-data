/**
 * 明日之後 - 輻射高校全服排行查詢系統前端主程式
 * 功能：
 *   1. 玩家名字查詢（賽季範圍、包含／完全相符、伺服器與段位篩選、排序、分頁、CSV 匯出）
 *   2. 樓層範圍查詢（單季／全季、最低～最高樓層、預設樓層降冪＋通關時間升冪排序、分頁、CSV 匯出）
 *   3. 樓層達標人數統計（滑桿與輸入框同步、即時計算達標人數與比例、動態伺服器明細表與橫向長條圖）
 */

(() => {
  const { COL } = DataService;

  // =========================================================================
  // 應用狀態
  // =========================================================================
  const state = {
    meta: null,
    activeTab: "player",

    // 功能 1：玩家名字查詢
    player: {
      mode: "contains", // "contains" | "exact"
      results: [], // Array<{ s: number, r: Array }>
      sortKey: "season",
      sortDir: "desc",
      page: 1,
      pageSize: 100,
      lastKeyword: "",
    },

    // 功能 2：樓層範圍查詢
    floor: {
      results: [], // Array<{ s: number, r: Array }>
      sortKey: "floor",
      sortDir: "desc",
      page: 1,
      pageSize: 100,
      initialized: false,
    },

    // 功能 3：樓層達標人數統計
    stats: {
      chartSort: "count", // "count" | "rate"
      tableSortKey: "qualified",
      tableSortDir: "desc",
      targetFloor: 1,
      serverRows: [], // Array<{ serverId, serverName, qualified, total, rate, share }>
      totalQualified: 0,
      totalPlayers: 0,
      maxFloor: 0,
      maxFloorCount: 0,
      initialized: false,
    },
  };

  // =========================================================================
  // DOM 參照
  // =========================================================================
  const el = {
    metaSeasons: document.getElementById("meta-seasons"),
    metaTotal: document.getElementById("meta-total"),
    metaUpdated: document.getElementById("meta-updated"),
    loadingBanner: document.getElementById("loading-banner"),
    loadingText: document.getElementById("loading-text"),
    errorBanner: document.getElementById("error-banner"),
    errorText: document.getElementById("error-text"),
    emptySystemState: document.getElementById("empty-system-state"),

    tabButtons: document.querySelectorAll(".tab-btn"),
    tabPanels: document.querySelectorAll(".tab-panel"),

    // 功能 1
    playerForm: document.getElementById("player-search-form"),
    playerKeyword: document.getElementById("player-keyword"),
    playerKeywordClear: document.getElementById("player-keyword-clear"),
    modeContains: document.getElementById("mode-contains"),
    modeExact: document.getElementById("mode-exact"),
    playerSeasonFrom: document.getElementById("player-season-from"),
    playerSeasonTo: document.getElementById("player-season-to"),
    btnPlayerAllSeasons: document.getElementById("btn-player-all-seasons"),
    btnPlayerLatestSeason: document.getElementById("btn-player-latest-season"),
    playerServer: document.getElementById("player-server"),
    playerTier: document.getElementById("player-tier"),
    btnPlayerReset: document.getElementById("btn-player-reset"),
    playerSummary: document.getElementById("player-summary"),
    playerPageSize: document.getElementById("player-page-size"),
    btnPlayerExport: document.getElementById("btn-player-export"),
    playerTable: document.getElementById("player-table"),
    playerTbody: document.getElementById("player-tbody"),
    playerPagination: document.getElementById("player-pagination"),

    // 功能 2
    floorForm: document.getElementById("floor-search-form"),
    floorSeason: document.getElementById("floor-season"),
    floorMin: document.getElementById("floor-min"),
    floorMax: document.getElementById("floor-max"),
    floorQuickPresets: document.getElementById("floor-quick-presets"),
    floorServer: document.getElementById("floor-server"),
    floorTier: document.getElementById("floor-tier"),
    btnFloorReset: document.getElementById("btn-floor-reset"),
    floorSummary: document.getElementById("floor-summary"),
    floorPageSize: document.getElementById("floor-page-size"),
    btnFloorExport: document.getElementById("btn-floor-export"),
    floorTable: document.getElementById("floor-table"),
    floorTbody: document.getElementById("floor-tbody"),
    floorPagination: document.getElementById("floor-pagination"),

    // 功能 3
    statsSeason: document.getElementById("stats-season"),
    statsFloorBounds: document.getElementById("stats-floor-bounds"),
    statsFloorInput: document.getElementById("stats-floor-input"),
    statsFloorSlider: document.getElementById("stats-floor-slider"),
    statsStepButtons: document.querySelectorAll("#panel-stats .step-btn"),
    kpiQualified: document.getElementById("kpi-qualified"),
    kpiQualifiedSub: document.getElementById("kpi-qualified-sub"),
    kpiRatio: document.getElementById("kpi-ratio"),
    kpiRatioSub: document.getElementById("kpi-ratio-sub"),
    kpiServers: document.getElementById("kpi-servers"),
    kpiServersSub: document.getElementById("kpi-servers-sub"),
    kpiMaxFloor: document.getElementById("kpi-max-floor"),
    kpiMaxFloorSub: document.getElementById("kpi-max-floor-sub"),
    chartSortCount: document.getElementById("chart-sort-count"),
    chartSortRate: document.getElementById("chart-sort-rate"),
    btnStatsExport: document.getElementById("btn-stats-export"),
    statsBarChart: document.getElementById("stats-bar-chart"),
    statsTable: document.getElementById("stats-table"),
    statsTbody: document.getElementById("stats-tbody"),
  };

  // =========================================================================
  // 通用工具函式
  // =========================================================================
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function formatNumber(n) {
    return Number(n || 0).toLocaleString("zh-Hant");
  }

  function formatDateTime(isoString) {
    if (!isoString) return "--";
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return isoString;
    const pad = (v) => String(v).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function getTierBadgeHtml(tierName) {
    const safe = escapeHtml(tierName || "-");
    let cls = "tier-other";
    if (tierName.includes("皇家")) cls = "tier-royal";
    else if (tierName.includes("鑽石")) cls = "tier-diamond";
    else if (tierName.includes("黃金")) cls = "tier-gold";
    else if (tierName.includes("白銀")) cls = "tier-silver";
    return `<span class="tier-badge ${cls}">${safe}</span>`;
  }

  function formatPlayerNameHtml(name, highlightKeyword, mode) {
    if (!name) {
      return `<span class="player-name-empty">（未命名）</span>`;
    }
    const safeName = escapeHtml(name);
    if (!highlightKeyword) return safeName;

    if (mode === "exact") {
      if (name === highlightKeyword) {
        return `<mark class="search-highlight">${safeName}</mark>`;
      }
      return safeName;
    }

    const pattern = new RegExp(`(${escapeRegExp(escapeHtml(highlightKeyword))})`, "gi");
    return safeName.replace(pattern, '<mark class="search-highlight">$1</mark>');
  }

  function showLoading(message) {
    el.loadingText.textContent = message;
    el.loadingBanner.classList.remove("hidden");
  }

  function hideLoading() {
    el.loadingBanner.classList.add("hidden");
  }

  function showError(message) {
    el.errorText.textContent = message;
    el.errorBanner.classList.remove("hidden");
  }

  function hideError() {
    el.errorBanner.classList.add("hidden");
  }

  function csvEscapeCell(val) {
    const str = val == null ? "" : String(val);
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function downloadCsv(filename, headers, rows) {
    const lines = [headers.map(csvEscapeCell).join(",")];
    for (const row of rows) {
      lines.push(row.map(csvEscapeCell).join(","));
    }
    // 加上 UTF-8 BOM 確保 Excel 直接開啟繁體中文不亂碼
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /**
   * 動態更新伺服器下拉選單（保留原選擇若該伺服器仍存在於新賽季範圍內）
   */
  function populateServerSelect(selectEl, seasons) {
    const prevValue = selectEl.value;
    const servers = DataService.getServersForSeasons(seasons);
    const frag = document.createDocumentFragment();

    const defaultOpt = document.createElement("option");
    defaultOpt.value = "";
    defaultOpt.textContent = `全部伺服器（${servers.length}）`;
    frag.appendChild(defaultOpt);

    let prevStillExists = false;
    for (const srv of servers) {
      const opt = document.createElement("option");
      opt.value = String(srv.id);
      opt.textContent = srv.name;
      if (String(srv.id) === prevValue) prevStillExists = true;
      frag.appendChild(opt);
    }

    selectEl.innerHTML = "";
    selectEl.appendChild(frag);
    selectEl.value = prevStillExists ? prevValue : "";
  }

  function populateTierSelect(selectEl) {
    const tiers = state.meta?.tiers || [];
    const frag = document.createDocumentFragment();

    const defaultOpt = document.createElement("option");
    defaultOpt.value = "";
    defaultOpt.textContent = "全部段位";
    frag.appendChild(defaultOpt);

    tiers.forEach((tierName, idx) => {
      const opt = document.createElement("option");
      opt.value = String(idx);
      opt.textContent = tierName;
      frag.appendChild(opt);
    });

    selectEl.innerHTML = "";
    selectEl.appendChild(frag);
  }

  /**
   * 排行榜資料通用比較器
   */
  function sortRankingRecords(records, sortKey, sortDir) {
    const dir = sortDir === "asc" ? 1 : -1;
    const servers = state.meta.servers;

    records.sort((a, b) => {
      let diff = 0;
      const ra = a.r;
      const rb = b.r;

      switch (sortKey) {
        case "season":
          diff = a.s - b.s;
          break;
        case "srv":
          diff = (servers[ra[COL.SRV]] || "").localeCompare(
            servers[rb[COL.SRV]] || "",
            "zh-Hant"
          );
          break;
        case "localRank":
          diff = ra[COL.LOCAL_RANK] - rb[COL.LOCAL_RANK];
          break;
        case "tier":
          diff = ra[COL.TIER] - rb[COL.TIER];
          break;
        case "rank":
          diff = ra[COL.RANK] - rb[COL.RANK];
          break;
        case "name":
          diff = (ra[COL.NAME] || "").localeCompare(rb[COL.NAME] || "", "zh-Hant");
          break;
        case "floor":
          diff = ra[COL.FLOOR] - rb[COL.FLOOR];
          break;
        case "sec": {
          // 無通關時間者一律排在最後
          const sa = ra[COL.SEC];
          const sb = rb[COL.SEC];
          if (sa == null && sb == null) diff = 0;
          else if (sa == null) return 1;
          else if (sb == null) return -1;
          else diff = sa - sb;
          break;
        }
        default:
          diff = 0;
      }

      if (diff !== 0) return diff * dir;

      // 次要破平手規則：樓層由高到低 -> 通關秒數由短到長 -> 名次由小到大 -> 賽季由新到舊
      if (ra[COL.FLOOR] !== rb[COL.FLOOR]) return rb[COL.FLOOR] - ra[COL.FLOOR];
      const sa = ra[COL.SEC] ?? 1e9;
      const sb = rb[COL.SEC] ?? 1e9;
      if (sa !== sb) return sa - sb;
      if (ra[COL.RANK] !== rb[COL.RANK]) return ra[COL.RANK] - rb[COL.RANK];
      return b.s - a.s;
    });
  }

  function updateSortHeaderClasses(tableEl, sortKey, sortDir) {
    tableEl.querySelectorAll("thead th.sortable").forEach((th) => {
      th.classList.remove("sort-asc", "sort-desc");
      if (th.dataset.sort === sortKey) {
        th.classList.add(sortDir === "asc" ? "sort-asc" : "sort-desc");
      }
    });
  }

  /**
   * 渲染排行表格的單頁資料
   */
  function renderRankingTable(tbodyEl, records, page, pageSize, highlightKeyword, mode) {
    if (!records.length) {
      tbodyEl.innerHTML = `<tr><td colspan="9" class="table-empty">查無符合條件的排行資料</td></tr>`;
      return;
    }

    const servers = state.meta.servers;
    const tiers = state.meta.tiers;
    const startIdx = (page - 1) * pageSize;
    const endIdx = Math.min(startIdx + pageSize, records.length);

    const htmlParts = new Array(endIdx - startIdx);
    for (let i = startIdx; i < endIdx; i++) {
      const item = records[i];
      const r = item.r;
      const srvName = escapeHtml(servers[r[COL.SRV]] || "-");
      const tierHtml = getTierBadgeHtml(tiers[r[COL.TIER]] || "-");
      const nameHtml = formatPlayerNameHtml(r[COL.NAME], highlightKeyword, mode);
      const timeText = escapeHtml(r[COL.TIME] || "-");

      htmlParts[i - startIdx] =
        `<tr>` +
        `<td class="col-seq mono">${i + 1}</td>` +
        `<td><span class="season-tag">S${item.s}</span></td>` +
        `<td>${srvName}</td>` +
        `<td class="num-col mono">${formatNumber(r[COL.LOCAL_RANK])}</td>` +
        `<td>${tierHtml}</td>` +
        `<td class="num-col mono">${formatNumber(r[COL.RANK])}</td>` +
        `<td class="player-name-cell" title="${escapeHtml(r[COL.NAME])}">${nameHtml}</td>` +
        `<td class="num-col floor-cell">${r[COL.FLOOR]} 層</td>` +
        `<td class="num-col time-cell">${timeText}</td>` +
        `</tr>`;
    }

    tbodyEl.innerHTML = htmlParts.join("");
  }

  /**
   * 渲染分頁控制列（支援大筆數翻頁與頁碼直接跳轉）
   */
  function renderPagination(containerEl, totalItems, currentPage, pageSize, onPageChange) {
    if (totalItems === 0) {
      containerEl.innerHTML = "";
      return;
    }

    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const safePage = Math.min(Math.max(1, currentPage), totalPages);
    const startItem = (safePage - 1) * pageSize + 1;
    const endItem = Math.min(safePage * pageSize, totalItems);

    // 計算可見頁碼視窗
    const pages = [];
    const addPage = (p) => {
      if (!pages.includes(p)) pages.push(p);
    };
    addPage(1);
    for (let p = Math.max(2, safePage - 2); p <= Math.min(totalPages - 1, safePage + 2); p++) {
      addPage(p);
    }
    if (totalPages > 1) addPage(totalPages);

    let buttonsHtml =
      `<button type="button" class="page-btn" data-page="1" ${safePage === 1 ? "disabled" : ""}>首頁</button>` +
      `<button type="button" class="page-btn" data-page="${safePage - 1}" ${safePage === 1 ? "disabled" : ""}>上一頁</button>`;

    let prev = 0;
    for (const p of pages) {
      if (prev && p - prev > 1) {
        buttonsHtml += `<span class="page-ellipsis">…</span>`;
      }
      buttonsHtml += `<button type="button" class="page-btn ${p === safePage ? "active" : ""}" data-page="${p}">${p}</button>`;
      prev = p;
    }

    buttonsHtml +=
      `<button type="button" class="page-btn" data-page="${safePage + 1}" ${safePage === totalPages ? "disabled" : ""}>下一頁</button>` +
      `<button type="button" class="page-btn" data-page="${totalPages}" ${safePage === totalPages ? "disabled" : ""}>末頁</button>`;

    containerEl.innerHTML =
      `<div class="pagination-info mono">顯示第 ${formatNumber(startItem)} ～ ${formatNumber(endItem)} 筆，共 ${formatNumber(totalItems)} 筆（第 ${safePage} / ${totalPages} 頁）</div>` +
      `<div class="pagination-controls">` +
      buttonsHtml +
      `<span class="page-jump">跳至 <input type="number" min="1" max="${totalPages}" value="${safePage}" aria-label="跳轉頁碼" /> 頁</span>` +
      `</div>`;

    containerEl.querySelectorAll(".page-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = Number(btn.dataset.page);
        if (target >= 1 && target <= totalPages && target !== safePage) {
          onPageChange(target);
        }
      });
    });

    const jumpInput = containerEl.querySelector(".page-jump input");
    if (jumpInput) {
      const doJump = () => {
        const target = Math.min(Math.max(1, parseInt(jumpInput.value, 10) || 1), totalPages);
        if (target !== safePage) {
          onPageChange(target);
        } else {
          jumpInput.value = String(safePage);
        }
      };
      jumpInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          doJump();
        }
      });
      jumpInput.addEventListener("change", doJump);
    }
  }

  // =========================================================================
  // 分頁切換
  // =========================================================================
  function switchTab(tabName) {
    state.activeTab = tabName;

    el.tabButtons.forEach((btn) => {
      const isActive = btn.dataset.tab === tabName;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-selected", String(isActive));
    });

    el.tabPanels.forEach((panel) => {
      panel.classList.toggle("active", panel.id === `panel-${tabName}`);
    });

    if (tabName === "floor" && !state.floor.initialized && state.meta?.seasons?.length) {
      state.floor.initialized = true;
      runFloorSearch();
    }
    if (tabName === "stats" && !state.stats.initialized && state.meta?.seasons?.length) {
      state.stats.initialized = true;
      runStatsCalculation();
    }
  }

  // =========================================================================
  // 功能 1：玩家名字查詢
  // =========================================================================
  function getPlayerSelectedSeasons() {
    const fromVal = Number(el.playerSeasonFrom.value);
    const toVal = Number(el.playerSeasonTo.value);
    const low = Math.min(fromVal, toVal);
    const high = Math.max(fromVal, toVal);
    return (state.meta?.seasons || []).filter((s) => s >= low && s <= high);
  }

  function syncPlayerServerDropdown() {
    const seasons = getPlayerSelectedSeasons();
    populateServerSelect(el.playerServer, seasons);
  }

  async function runPlayerSearch() {
    if (!state.meta?.seasons?.length) return;
    hideError();

    const seasons = getPlayerSelectedSeasons();
    const rawKeyword = el.playerKeyword.value.trim();
    const keywordLower = rawKeyword.toLowerCase();
    const mode = state.player.mode;
    const srvFilter = el.playerServer.value === "" ? null : Number(el.playerServer.value);
    const tierFilter = el.playerTier.value === "" ? null : Number(el.playerTier.value);

    try {
      const loaded = await DataService.loadSeasons(seasons, (done, total) => {
        showLoading(`正在載入賽季資料（${done} / ${total}）...`);
      });
      hideLoading();

      const matched = [];
      for (const { season, rows } of loaded) {
        for (let i = 0; i < rows.length; i++) {
          const r = rows[i];
          if (srvFilter !== null && r[COL.SRV] !== srvFilter) continue;
          if (tierFilter !== null && r[COL.TIER] !== tierFilter) continue;

          if (rawKeyword) {
            const playerName = r[COL.NAME] || "";
            if (mode === "exact") {
              if (playerName !== rawKeyword) continue;
            } else {
              if (!playerName.toLowerCase().includes(keywordLower)) continue;
            }
          }

          matched.push({ s: season, r });
        }
      }

      state.player.results = matched;
      state.player.lastKeyword = rawKeyword;
      state.player.page = 1;

      sortRankingRecords(state.player.results, state.player.sortKey, state.player.sortDir);
      renderPlayerResults();
    } catch (err) {
      hideLoading();
      showError(err.message || "查詢過程發生錯誤，請稍後再試。");
    }
  }

  function renderPlayerResults() {
    const { results, page, pageSize, sortKey, sortDir, lastKeyword, mode } = state.player;
    const seasons = getPlayerSelectedSeasons();
    const rangeLabel =
      seasons.length === 1
        ? `S${seasons[0]}`
        : `S${Math.min(...seasons)} ～ S${Math.max(...seasons)}（共 ${seasons.length} 季）`;

    el.playerSummary.innerHTML =
      `查詢範圍 <span class="mono">${rangeLabel}</span> · 符合條件：<strong class="mono">${formatNumber(results.length)}</strong> 筆`;

    el.btnPlayerExport.disabled = results.length === 0;
    updateSortHeaderClasses(el.playerTable, sortKey, sortDir);
    renderRankingTable(el.playerTbody, results, page, pageSize, lastKeyword, mode);
    renderPagination(el.playerPagination, results.length, page, pageSize, (nextPage) => {
      state.player.page = nextPage;
      renderPlayerResults();
      el.playerTable.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  function exportPlayerCsv() {
    const { results, lastKeyword } = state.player;
    if (!results.length) return;
    const servers = state.meta.servers;
    const tiers = state.meta.tiers;
    const headers = ["序號", "賽季", "伺服器", "區內名次", "段位", "名次", "玩家名字", "樓層", "通關時間"];
    const rows = results.map((item, idx) => {
      const r = item.r;
      return [
        idx + 1,
        `S${item.s}`,
        servers[r[COL.SRV]] || "",
        r[COL.LOCAL_RANK],
        tiers[r[COL.TIER]] || "",
        r[COL.RANK],
        r[COL.NAME],
        r[COL.FLOOR],
        r[COL.TIME],
      ];
    });
    const kwPart = lastKeyword ? `_${lastKeyword.slice(0, 16)}` : "";
    downloadCsv(`輻射高校_玩家查詢${kwPart}.csv`, headers, rows);
  }

  // =========================================================================
  // 功能 2：樓層範圍查詢
  // =========================================================================
  function getFloorSelectedSeasons() {
    const val = el.floorSeason.value;
    if (val === "ALL") return [...(state.meta?.seasons || [])];
    return [Number(val)];
  }

  function applyFloorSeasonBounds(resetRange = true) {
    const seasons = getFloorSelectedSeasons();
    const { minFloor, maxFloor } = DataService.getStatsForSeasons(seasons);

    el.floorMin.min = String(minFloor);
    el.floorMin.max = String(maxFloor);
    el.floorMax.min = String(minFloor);
    el.floorMax.max = String(maxFloor);

    if (resetRange) {
      el.floorMin.value = String(Math.max(minFloor, maxFloor - 5));
      el.floorMax.value = String(maxFloor);
    }

    populateServerSelect(el.floorServer, seasons);
  }

  async function runFloorSearch() {
    if (!state.meta?.seasons?.length) return;
    hideError();

    const seasons = getFloorSelectedSeasons();
    const bounds = DataService.getStatsForSeasons(seasons);

    let minF = parseInt(el.floorMin.value, 10);
    let maxF = parseInt(el.floorMax.value, 10);
    if (Number.isNaN(minF)) minF = bounds.minFloor;
    if (Number.isNaN(maxF)) maxF = bounds.maxFloor;
    if (minF > maxF) {
      [minF, maxF] = [maxF, minF];
      el.floorMin.value = String(minF);
      el.floorMax.value = String(maxF);
    }

    const srvFilter = el.floorServer.value === "" ? null : Number(el.floorServer.value);
    const tierFilter = el.floorTier.value === "" ? null : Number(el.floorTier.value);

    try {
      const loaded = await DataService.loadSeasons(seasons, (done, total) => {
        showLoading(`正在載入賽季資料（${done} / ${total}）...`);
      });
      hideLoading();

      const matched = [];
      for (const { season, rows } of loaded) {
        for (let i = 0; i < rows.length; i++) {
          const r = rows[i];
          const f = r[COL.FLOOR];
          if (f < minF || f > maxF) continue;
          if (srvFilter !== null && r[COL.SRV] !== srvFilter) continue;
          if (tierFilter !== null && r[COL.TIER] !== tierFilter) continue;
          matched.push({ s: season, r });
        }
      }

      state.floor.results = matched;
      state.floor.page = 1;
      sortRankingRecords(state.floor.results, state.floor.sortKey, state.floor.sortDir);
      renderFloorResults();
    } catch (err) {
      hideLoading();
      showError(err.message || "查詢樓層資料時發生錯誤。");
    }
  }

  function renderFloorResults() {
    const { results, page, pageSize, sortKey, sortDir } = state.floor;
    const seasonLabel = el.floorSeason.value === "ALL" ? "全部賽季" : `S${el.floorSeason.value}`;
    const minF = el.floorMin.value || "-";
    const maxF = el.floorMax.value || "-";

    el.floorSummary.innerHTML =
      `<span class="mono">${seasonLabel}</span> · <span class="mono">${minF} ～ ${maxF} 層</span> · 符合條件：<strong class="mono">${formatNumber(results.length)}</strong> 筆`;

    el.btnFloorExport.disabled = results.length === 0;
    updateSortHeaderClasses(el.floorTable, sortKey, sortDir);
    renderRankingTable(el.floorTbody, results, page, pageSize, "", "contains");
    renderPagination(el.floorPagination, results.length, page, pageSize, (nextPage) => {
      state.floor.page = nextPage;
      renderFloorResults();
      el.floorTable.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  function exportFloorCsv() {
    const { results } = state.floor;
    if (!results.length) return;
    const servers = state.meta.servers;
    const tiers = state.meta.tiers;
    const headers = ["序號", "賽季", "伺服器", "區內名次", "段位", "名次", "玩家名字", "樓層", "通關時間"];
    const rows = results.map((item, idx) => {
      const r = item.r;
      return [
        idx + 1,
        `S${item.s}`,
        servers[r[COL.SRV]] || "",
        r[COL.LOCAL_RANK],
        tiers[r[COL.TIER]] || "",
        r[COL.RANK],
        r[COL.NAME],
        r[COL.FLOOR],
        r[COL.TIME],
      ];
    });
    const seasonTag = el.floorSeason.value === "ALL" ? "ALL" : `S${el.floorSeason.value}`;
    downloadCsv(
      `輻射高校_樓層排行_${seasonTag}_${el.floorMin.value}-${el.floorMax.value}層.csv`,
      headers,
      rows
    );
  }

  // =========================================================================
  // 功能 3：樓層達標人數統計
  // =========================================================================
  function getStatsSelectedSeasons() {
    const val = el.statsSeason.value;
    if (val === "ALL") return [...(state.meta?.seasons || [])];
    return [Number(val)];
  }

  function syncStatsFloorControls(resetValue = true) {
    const seasons = getStatsSelectedSeasons();
    const { minFloor, maxFloor } = DataService.getStatsForSeasons(seasons);

    el.statsFloorBounds.textContent = `範圍：${minFloor} ～ ${maxFloor} 層`;
    el.statsFloorInput.min = String(minFloor);
    el.statsFloorInput.max = String(maxFloor);
    el.statsFloorSlider.min = String(minFloor);
    el.statsFloorSlider.max = String(maxFloor);

    let target = parseInt(el.statsFloorInput.value, 10);
    if (resetValue || Number.isNaN(target)) {
      // 預設為最高樓層往回 3 層（讓剛打開即能看到具代表性的達標分佈）
      target = Math.max(minFloor, maxFloor - 3);
    } else {
      target = Math.min(Math.max(minFloor, target), maxFloor);
    }

    state.stats.targetFloor = target;
    el.statsFloorInput.value = String(target);
    el.statsFloorSlider.value = String(target);
  }

  async function runStatsCalculation() {
    if (!state.meta?.seasons?.length) return;
    hideError();

    const seasons = getStatsSelectedSeasons();
    const { minFloor, maxFloor } = DataService.getStatsForSeasons(seasons);
    let targetFloor = parseInt(el.statsFloorInput.value, 10);
    if (Number.isNaN(targetFloor)) targetFloor = maxFloor;
    targetFloor = Math.min(Math.max(minFloor, targetFloor), maxFloor);
    state.stats.targetFloor = targetFloor;
    el.statsFloorInput.value = String(targetFloor);
    el.statsFloorSlider.value = String(targetFloor);

    try {
      const loaded = await DataService.loadSeasons(seasons, (done, total) => {
        showLoading(`正在載入統計資料（${done} / ${total}）...`);
      });
      hideLoading();

      // 動態初始化當季所有伺服器計數器（確保即使達標人數為 0 的伺服器也會完整顯示）
      const activeServers = DataService.getServersForSeasons(seasons);
      const serverMap = new Map();
      for (const srv of activeServers) {
        serverMap.set(srv.id, {
          serverId: srv.id,
          serverName: srv.name,
          qualified: 0,
          total: 0,
        });
      }

      let totalPlayers = 0;
      let totalQualified = 0;
      let observedMaxFloor = 0;
      let maxFloorCount = 0;

      for (const { rows } of loaded) {
        for (let i = 0; i < rows.length; i++) {
          const r = rows[i];
          const srvId = r[COL.SRV];
          const floor = r[COL.FLOOR];

          totalPlayers += 1;
          let entry = serverMap.get(srvId);
          if (!entry) {
            entry = {
              serverId: srvId,
              serverName: state.meta.servers[srvId] || `伺服器#${srvId}`,
              qualified: 0,
              total: 0,
            };
            serverMap.set(srvId, entry);
          }
          entry.total += 1;

          if (floor >= targetFloor) {
            totalQualified += 1;
            entry.qualified += 1;
          }

          if (floor > observedMaxFloor) {
            observedMaxFloor = floor;
            maxFloorCount = 1;
          } else if (floor === observedMaxFloor) {
            maxFloorCount += 1;
          }
        }
      }

      const serverRows = [...serverMap.values()].map((entry) => ({
        ...entry,
        rate: entry.total > 0 ? (entry.qualified / entry.total) * 100 : 0,
        share: totalQualified > 0 ? (entry.qualified / totalQualified) * 100 : 0,
      }));

      state.stats.serverRows = serverRows;
      state.stats.totalQualified = totalQualified;
      state.stats.totalPlayers = totalPlayers;
      state.stats.maxFloor = observedMaxFloor;
      state.stats.maxFloorCount = maxFloorCount;

      renderStatsView();
    } catch (err) {
      hideLoading();
      showError(err.message || "統計計算發生錯誤。");
    }
  }

  function renderStatsView() {
    const {
      targetFloor,
      serverRows,
      totalQualified,
      totalPlayers,
      maxFloor,
      maxFloorCount,
      chartSort,
      tableSortKey,
      tableSortDir,
    } = state.stats;

    const ratio = totalPlayers > 0 ? (totalQualified / totalPlayers) * 100 : 0;
    const qualifiedServerCount = serverRows.filter((s) => s.qualified > 0).length;

    // 更新 KPI 指標卡
    el.kpiQualified.textContent = `${formatNumber(totalQualified)} 人`;
    el.kpiQualifiedSub.textContent = `樓層 ≥ ${targetFloor} 層之全服達標總人數`;

    el.kpiRatio.textContent = `${ratio.toFixed(2)}%`;
    el.kpiRatioSub.textContent = `${formatNumber(totalQualified)} / ${formatNumber(totalPlayers)} 筆紀錄`;

    el.kpiServers.textContent = `${qualifiedServerCount} / ${serverRows.length}`;
    el.kpiServersSub.textContent = `該範圍共 ${serverRows.length} 個伺服器`;

    el.kpiMaxFloor.textContent = maxFloor > 0 ? `${maxFloor} 層` : "--";
    el.kpiMaxFloorSub.textContent = `最高樓層達標人數 ${formatNumber(maxFloorCount)} 人`;

    el.btnStatsExport.disabled = serverRows.length === 0;

    // 1. 渲染橫向長條圖
    const chartRows = [...serverRows].sort((a, b) => {
      if (chartSort === "rate") {
        if (b.rate !== a.rate) return b.rate - a.rate;
        return b.qualified - a.qualified;
      }
      if (b.qualified !== a.qualified) return b.qualified - a.qualified;
      return b.rate - a.rate;
    });

    const maxMetric = chartRows.reduce(
      (acc, r) => Math.max(acc, chartSort === "rate" ? r.rate : r.qualified),
      0
    );

    if (!chartRows.length) {
      el.statsBarChart.innerHTML = `<div class="table-empty">無伺服器資料</div>`;
    } else {
      el.statsBarChart.innerHTML = chartRows
        .map((row) => {
          const metric = chartSort === "rate" ? row.rate : row.qualified;
          const pct = maxMetric > 0 ? (metric / maxMetric) * 100 : 0;
          const widthStyle = metric > 0 ? `${Math.max(pct, 1.5).toFixed(2)}%` : "0%";
          return (
            `<div class="bar-row" data-server-id="${row.serverId}" title="點擊查看 ${escapeHtml(row.serverName)} 的達標名單">` +
            `<div class="bar-label">${escapeHtml(row.serverName)}</div>` +
            `<div class="bar-track"><div class="bar-fill ${metric === 0 ? "zero" : ""}" style="width:${widthStyle}"></div></div>` +
            `<div class="bar-value">${formatNumber(row.qualified)} 人<span class="bar-rate">(${row.rate.toFixed(2)}%)</span></div>` +
            `</div>`
          );
        })
        .join("");

      el.statsBarChart.querySelectorAll(".bar-row").forEach((barEl) => {
        barEl.addEventListener("click", () => {
          jumpToFloorQuery(Number(barEl.dataset.serverId));
        });
      });
    }

    // 2. 渲染明細表
    const tableRows = [...serverRows].sort((a, b) => {
      const dir = tableSortDir === "asc" ? 1 : -1;
      let diff = 0;
      switch (tableSortKey) {
        case "server":
          diff = a.serverName.localeCompare(b.serverName, "zh-Hant");
          break;
        case "qualified":
          diff = a.qualified - b.qualified;
          break;
        case "total":
          diff = a.total - b.total;
          break;
        case "rate":
          diff = a.rate - b.rate;
          break;
        case "share":
          diff = a.share - b.share;
          break;
        default:
          diff = 0;
      }
      if (diff !== 0) return diff * dir;
      return b.qualified - a.qualified;
    });

    updateSortHeaderClasses(el.statsTable, tableSortKey, tableSortDir);

    if (!tableRows.length) {
      el.statsTbody.innerHTML = `<tr><td colspan="7" class="table-empty">無伺服器統計資料</td></tr>`;
    } else {
      el.statsTbody.innerHTML = tableRows
        .map(
          (row, idx) =>
            `<tr>` +
            `<td class="col-seq mono">${idx + 1}</td>` +
            `<td>${escapeHtml(row.serverName)}</td>` +
            `<td class="num-col mono floor-cell">${formatNumber(row.qualified)}</td>` +
            `<td class="num-col mono">${formatNumber(row.total)}</td>` +
            `<td class="num-col mono">${row.rate.toFixed(2)}%</td>` +
            `<td class="num-col mono">${row.share.toFixed(2)}%</td>` +
            `<td class="num-col"><button type="button" class="drilldown-btn" data-server-id="${row.serverId}">查看名單</button></td>` +
            `</tr>`
        )
        .join("");

      el.statsTbody.querySelectorAll(".drilldown-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          jumpToFloorQuery(Number(btn.dataset.serverId));
        });
      });
    }
  }

  /**
   * 從統計頁面一鍵跳轉至「樓層範圍查詢」檢視該伺服器達標名單
   */
  function jumpToFloorQuery(serverId) {
    const seasonVal = el.statsSeason.value;
    const seasons = getStatsSelectedSeasons();
    const { maxFloor } = DataService.getStatsForSeasons(seasons);

    el.floorSeason.value = seasonVal;
    applyFloorSeasonBounds(false);
    el.floorMin.value = String(state.stats.targetFloor);
    el.floorMax.value = String(maxFloor);
    el.floorServer.value = String(serverId);
    el.floorTier.value = "";
    state.floor.sortKey = "floor";
    state.floor.sortDir = "desc";
    state.floor.initialized = true;

    switchTab("floor");
    window.scrollTo({ top: 0, behavior: "smooth" });
    runFloorSearch();
  }

  function exportStatsCsv() {
    const { serverRows, targetFloor } = state.stats;
    if (!serverRows.length) return;
    const sorted = [...serverRows].sort((a, b) => b.qualified - a.qualified);
    const headers = ["排名", "伺服器名稱", `達標人數(>=${targetFloor}層)`, "該服總人數", "該服達標率(%)", "佔全服達標比例(%)"];
    const rows = sorted.map((r, idx) => [
      idx + 1,
      r.serverName,
      r.qualified,
      r.total,
      r.rate.toFixed(2),
      r.share.toFixed(2),
    ]);
    const seasonTag = el.statsSeason.value === "ALL" ? "ALL" : `S${el.statsSeason.value}`;
    downloadCsv(`輻射高校_樓層達標統計_${seasonTag}_gte${targetFloor}層.csv`, headers, rows);
  }

  // =========================================================================
  // 事件綁定
  // =========================================================================
  function bindEvents() {
    // 分頁切換
    el.tabButtons.forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // ---------- 功能 1：玩家名字查詢 ----------
    el.playerForm.addEventListener("submit", (e) => {
      e.preventDefault();
      runPlayerSearch();
    });

    el.playerKeyword.addEventListener("input", () => {
      el.playerKeywordClear.classList.toggle("hidden", el.playerKeyword.value.length === 0);
    });

    el.playerKeywordClear.addEventListener("click", () => {
      el.playerKeyword.value = "";
      el.playerKeywordClear.classList.add("hidden");
      el.playerKeyword.focus();
      runPlayerSearch();
    });

    const setSearchMode = (mode) => {
      state.player.mode = mode;
      el.modeContains.classList.toggle("active", mode === "contains");
      el.modeContains.setAttribute("aria-pressed", String(mode === "contains"));
      el.modeExact.classList.toggle("active", mode === "exact");
      el.modeExact.setAttribute("aria-pressed", String(mode === "exact"));
      runPlayerSearch();
    };
    el.modeContains.addEventListener("click", () => setSearchMode("contains"));
    el.modeExact.addEventListener("click", () => setSearchMode("exact"));

    el.playerSeasonFrom.addEventListener("change", () => {
      const fromVal = Number(el.playerSeasonFrom.value);
      const toVal = Number(el.playerSeasonTo.value);
      if (fromVal > toVal) el.playerSeasonTo.value = String(fromVal);
      syncPlayerServerDropdown();
      runPlayerSearch();
    });

    el.playerSeasonTo.addEventListener("change", () => {
      const fromVal = Number(el.playerSeasonFrom.value);
      const toVal = Number(el.playerSeasonTo.value);
      if (toVal < fromVal) el.playerSeasonFrom.value = String(toVal);
      syncPlayerServerDropdown();
      runPlayerSearch();
    });

    el.btnPlayerAllSeasons.addEventListener("click", () => {
      const seasons = state.meta?.seasons || [];
      if (!seasons.length) return;
      el.playerSeasonFrom.value = String(Math.min(...seasons));
      el.playerSeasonTo.value = String(Math.max(...seasons));
      syncPlayerServerDropdown();
      runPlayerSearch();
    });

    el.btnPlayerLatestSeason.addEventListener("click", () => {
      if (!state.meta?.latestSeason) return;
      const latest = String(state.meta.latestSeason);
      el.playerSeasonFrom.value = latest;
      el.playerSeasonTo.value = latest;
      syncPlayerServerDropdown();
      runPlayerSearch();
    });

    el.playerServer.addEventListener("change", runPlayerSearch);
    el.playerTier.addEventListener("change", runPlayerSearch);

    el.btnPlayerReset.addEventListener("click", () => {
      el.playerKeyword.value = "";
      el.playerKeywordClear.classList.add("hidden");
      state.player.mode = "contains";
      el.modeContains.classList.add("active");
      el.modeContains.setAttribute("aria-pressed", "true");
      el.modeExact.classList.remove("active");
      el.modeExact.setAttribute("aria-pressed", "false");
      if (state.meta?.latestSeason) {
        const latest = String(state.meta.latestSeason);
        el.playerSeasonFrom.value = latest;
        el.playerSeasonTo.value = latest;
      }
      syncPlayerServerDropdown();
      el.playerServer.value = "";
      el.playerTier.value = "";
      state.player.sortKey = "season";
      state.player.sortDir = "desc";
      runPlayerSearch();
    });

    el.playerPageSize.addEventListener("change", () => {
      state.player.pageSize = Number(el.playerPageSize.value) || 100;
      state.player.page = 1;
      renderPlayerResults();
    });

    el.btnPlayerExport.addEventListener("click", exportPlayerCsv);

    el.playerTable.querySelectorAll("thead th.sortable").forEach((th) => {
      th.addEventListener("click", () => {
        const key = th.dataset.sort;
        if (state.player.sortKey === key) {
          state.player.sortDir = state.player.sortDir === "asc" ? "desc" : "asc";
        } else {
          state.player.sortKey = key;
          state.player.sortDir = key === "floor" || key === "season" ? "desc" : "asc";
        }
        state.player.page = 1;
        sortRankingRecords(state.player.results, state.player.sortKey, state.player.sortDir);
        renderPlayerResults();
      });
    });

    // ---------- 功能 2：樓層範圍查詢 ----------
    el.floorForm.addEventListener("submit", (e) => {
      e.preventDefault();
      runFloorSearch();
    });

    el.floorSeason.addEventListener("change", () => {
      applyFloorSeasonBounds(true);
      runFloorSearch();
    });

    el.floorQuickPresets.querySelectorAll("button[data-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const seasons = getFloorSelectedSeasons();
        const { minFloor, maxFloor } = DataService.getStatsForSeasons(seasons);
        const preset = btn.dataset.preset;
        if (preset === "top5") {
          el.floorMin.value = String(Math.max(minFloor, maxFloor - 4));
          el.floorMax.value = String(maxFloor);
        } else if (preset === "top10") {
          el.floorMin.value = String(Math.max(minFloor, maxFloor - 9));
          el.floorMax.value = String(maxFloor);
        } else {
          el.floorMin.value = String(minFloor);
          el.floorMax.value = String(maxFloor);
        }
        runFloorSearch();
      });
    });

    el.floorServer.addEventListener("change", runFloorSearch);
    el.floorTier.addEventListener("change", runFloorSearch);

    el.btnFloorReset.addEventListener("click", () => {
      if (state.meta?.latestSeason) {
        el.floorSeason.value = String(state.meta.latestSeason);
      }
      applyFloorSeasonBounds(true);
      el.floorServer.value = "";
      el.floorTier.value = "";
      state.floor.sortKey = "floor";
      state.floor.sortDir = "desc";
      runFloorSearch();
    });

    el.floorPageSize.addEventListener("change", () => {
      state.floor.pageSize = Number(el.floorPageSize.value) || 100;
      state.floor.page = 1;
      renderFloorResults();
    });

    el.btnFloorExport.addEventListener("click", exportFloorCsv);

    el.floorTable.querySelectorAll("thead th.sortable").forEach((th) => {
      th.addEventListener("click", () => {
        const key = th.dataset.sort;
        if (state.floor.sortKey === key) {
          state.floor.sortDir = state.floor.sortDir === "asc" ? "desc" : "asc";
        } else {
          state.floor.sortKey = key;
          state.floor.sortDir = key === "floor" || key === "season" ? "desc" : "asc";
        }
        state.floor.page = 1;
        sortRankingRecords(state.floor.results, state.floor.sortKey, state.floor.sortDir);
        renderFloorResults();
      });
    });

    // ---------- 功能 3：樓層達標人數統計 ----------
    el.statsSeason.addEventListener("change", () => {
      syncStatsFloorControls(true);
      runStatsCalculation();
    });

    el.statsFloorSlider.addEventListener("input", () => {
      el.statsFloorInput.value = el.statsFloorSlider.value;
      runStatsCalculation();
    });

    el.statsFloorInput.addEventListener("change", () => {
      el.statsFloorSlider.value = el.statsFloorInput.value;
      runStatsCalculation();
    });

    el.statsStepButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const delta = Number(btn.dataset.step);
        const minF = Number(el.statsFloorSlider.min);
        const maxF = Number(el.statsFloorSlider.max);
        const curr = parseInt(el.statsFloorInput.value, 10) || minF;
        const next = Math.min(Math.max(minF, curr + delta), maxF);
        el.statsFloorInput.value = String(next);
        el.statsFloorSlider.value = String(next);
        runStatsCalculation();
      });
    });

    const setChartSort = (mode) => {
      state.stats.chartSort = mode;
      el.chartSortCount.classList.toggle("active", mode === "count");
      el.chartSortCount.setAttribute("aria-pressed", String(mode === "count"));
      el.chartSortRate.classList.toggle("active", mode === "rate");
      el.chartSortRate.setAttribute("aria-pressed", String(mode === "rate"));
      renderStatsView();
    };
    el.chartSortCount.addEventListener("click", () => setChartSort("count"));
    el.chartSortRate.addEventListener("click", () => setChartSort("rate"));

    el.statsTable.querySelectorAll("thead th.sortable").forEach((th) => {
      th.addEventListener("click", () => {
        const key = th.dataset.sort;
        if (state.stats.tableSortKey === key) {
          state.stats.tableSortDir = state.stats.tableSortDir === "asc" ? "desc" : "asc";
        } else {
          state.stats.tableSortKey = key;
          state.stats.tableSortDir = key === "server" ? "asc" : "desc";
        }
        renderStatsView();
      });
    });

    el.btnStatsExport.addEventListener("click", exportStatsCsv);
  }

  // =========================================================================
  // 初始化
  // =========================================================================
  function populateSeasonControls(meta) {
    const seasonsDesc = meta.seasons || [];
    const seasonsAsc = [...seasonsDesc].reverse();
    const latest = String(meta.latestSeason);

    // 功能 1：起始～結束賽季（由舊到新排列便於選取範圍）
    el.playerSeasonFrom.innerHTML = seasonsAsc
      .map((s) => `<option value="${s}">S${s}</option>`)
      .join("");
    el.playerSeasonTo.innerHTML = seasonsAsc
      .map((s) => `<option value="${s}">S${s}</option>`)
      .join("");
    el.playerSeasonFrom.value = latest;
    el.playerSeasonTo.value = latest;

    // 功能 2 & 3：單一賽季（由新到舊）＋ 全部賽季
    const singleOrAllOptions =
      seasonsDesc
        .map((s) => {
          const cnt = meta.seasonStats?.[String(s)]?.count || 0;
          return `<option value="${s}">S${s}（${formatNumber(cnt)} 筆）</option>`;
        })
        .join("") +
      `<option value="ALL">全部賽季（${seasonsDesc.length} 季合計）</option>`;

    el.floorSeason.innerHTML = singleOrAllOptions;
    el.floorSeason.value = latest;

    el.statsSeason.innerHTML = singleOrAllOptions;
    el.statsSeason.value = latest;

    populateTierSelect(el.playerTier);
    populateTierSelect(el.floorTier);
    syncPlayerServerDropdown();
    applyFloorSeasonBounds(true);
    syncStatsFloorControls(true);
  }

  async function init() {
    bindEvents();
    showLoading("正在讀取賽季索引...");

    try {
      const meta = await DataService.loadMeta();
      state.meta = meta;
      hideLoading();

      const seasons = meta.seasons || [];
      el.metaUpdated.textContent = formatDateTime(meta.updatedAt);
      el.metaTotal.textContent = `${formatNumber(meta.totalRecords)} 筆`;

      if (!seasons.length) {
        el.metaSeasons.textContent = "0 季";
        el.emptySystemState.classList.remove("hidden");
        el.tabPanels.forEach((p) => p.classList.add("hidden"));
        return;
      }

      const oldest = Math.min(...seasons);
      const newest = Math.max(...seasons);
      el.metaSeasons.textContent =
        seasons.length === 1 ? `S${newest}` : `S${oldest}～S${newest}（${seasons.length} 季）`;

      populateSeasonControls(meta);

      // 預設載入最新賽季資料於「玩家名字查詢」
      await runPlayerSearch();
    } catch (err) {
      hideLoading();
      showError(
        `${err.message}。若為本機預覽，請先執行 python scripts/build_data.py 並透過本機 HTTP 伺服器開啟 public/。`
      );
    }
  }

  init();
})();
