/**
 * 資料存取與快取層（dataService.js）
 * - 讀取 public/deathhigh/data/meta.json
 * - 按需非同步載入並快取各賽季精簡 JSON（public/deathhigh/data/S{賽季}.json）
 * - 依據當季實際資料動態提供伺服器清單與樓層上下界
 */

const DataService = (() => {
  let metaCache = null;
  const seasonCache = new Map();
  const inFlight = new Map();

  // 壓縮陣列欄位索引定義（與 scripts/build_data.py 一致）
  const COL = Object.freeze({
    SRV: 0,
    LOCAL_RANK: 1,
    TIER: 2,
    RANK: 3,
    NAME: 4,
    FLOOR: 5,
    TIME: 6,
    SEC: 7,
  });

  async function loadMeta() {
    if (metaCache) return metaCache;
    const res = await fetch("data/meta.json", { cache: "no-cache" });
    if (!res.ok) {
      throw new Error(`無法載入系統索引檔 meta.json（HTTP ${res.status}）`);
    }
    metaCache = await res.json();
    return metaCache;
  }

  function getMeta() {
    return metaCache;
  }

  async function loadSeason(season) {
    const num = Number(season);
    if (seasonCache.has(num)) {
      return seasonCache.get(num);
    }
    if (inFlight.has(num)) {
      return inFlight.get(num);
    }

    const meta = await loadMeta();
    const stat = meta.seasonStats?.[String(num)];
    const fileUrl = stat?.file || `data/S${num}.json`;
    const versionParam = meta.updatedAt ? `?v=${meta.updatedAt.replace(/\D/g, "")}` : "";

    const promise = fetch(`${fileUrl}${versionParam}`)
      .then((res) => {
        if (!res.ok) {
          throw new Error(`無法載入 S${num} 資料檔（HTTP ${res.status}）`);
        }
        return res.json();
      })
      .then((payload) => {
        const rows = Array.isArray(payload.rows) ? payload.rows : [];
        seasonCache.set(num, rows);
        inFlight.delete(num);
        return rows;
      })
      .catch((err) => {
        inFlight.delete(num);
        throw err;
      });

    inFlight.set(num, promise);
    return promise;
  }

  /**
   * 平行載入多個賽季資料，並回報進度（帶併發上限避免瀏覽器阻塞）。
   * 回傳陣列元素格式：{ season: number, rows: Array<Array> }
   */
  async function loadSeasons(seasons, onProgress) {
    const uniqueSeasons = [...new Set(seasons.map(Number))].sort((a, b) => b - a);
    const total = uniqueSeasons.length;
    if (total === 0) return [];

    // 若全部已在快取中，直接同步回傳
    const uncached = uniqueSeasons.filter((s) => !seasonCache.has(s));
    if (uncached.length === 0) {
      return uniqueSeasons.map((season) => ({
        season,
        rows: seasonCache.get(season),
      }));
    }

    let done = total - uncached.length;
    if (typeof onProgress === "function") {
      onProgress(done, total);
    }

    const concurrency = 6;
    let cursor = 0;

    async function worker() {
      while (cursor < uncached.length) {
        const idx = cursor++;
        const season = uncached[idx];
        await loadSeason(season);
        done += 1;
        if (typeof onProgress === "function") {
          onProgress(done, total);
        }
      }
    }

    const workers = Array.from(
      { length: Math.min(concurrency, uncached.length) },
      () => worker()
    );
    await Promise.all(workers);

    return uniqueSeasons.map((season) => ({
      season,
      rows: seasonCache.get(season) || [],
    }));
  }

  /**
   * 動態取得指定賽季清單實際出現過的伺服器清單（解決合服名稱變動問題）
   * 回傳 [{ id, name }]
   */
  function getServersForSeasons(seasons) {
    if (!metaCache) return [];
    const idSet = new Set();
    for (const s of seasons) {
      const stat = metaCache.seasonStats?.[String(s)];
      if (stat && Array.isArray(stat.serverIds)) {
        for (const id of stat.serverIds) {
          idSet.add(id);
        }
      }
    }
    return [...idSet]
      .sort((a, b) => a - b)
      .map((id) => ({ id, name: metaCache.servers[id] ?? "" }));
  }

  /**
   * 動態取得指定賽季清單的樓層最小／最大值與總筆數
   */
  function getStatsForSeasons(seasons) {
    if (!metaCache || !seasons.length) {
      return { minFloor: 1, maxFloor: 350, totalCount: 0 };
    }
    let minFloor = Infinity;
    let maxFloor = -Infinity;
    let totalCount = 0;

    for (const s of seasons) {
      const stat = metaCache.seasonStats?.[String(s)];
      if (!stat) continue;
      if (stat.minFloor < minFloor) minFloor = stat.minFloor;
      if (stat.maxFloor > maxFloor) maxFloor = stat.maxFloor;
      totalCount += stat.count || 0;
    }

    if (!Number.isFinite(minFloor)) minFloor = 1;
    if (!Number.isFinite(maxFloor)) maxFloor = 350;
    return { minFloor, maxFloor, totalCount };
  }

  return {
    COL,
    loadMeta,
    getMeta,
    loadSeason,
    loadSeasons,
    getServersForSeasons,
    getStatsForSeasons,
  };
})();
