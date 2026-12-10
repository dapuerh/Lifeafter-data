#!/usr/bin/env python3
"""
明日之後 - 輻射高校全服排行資料轉換腳本

功能：
1. 掃描 raw_data/ 目錄下所有 .xlsx 與 .csv 檔案。
2. Excel 僅讀取工作表名稱符合 `S + 數字`（如 S18 ~ S29）的分頁，自動忽略非資料頁。
3. CSV 支援 UTF-8 / UTF-8-SIG（並容錯 Big5/CP950/GB18030）編碼。
4. 若同一賽季存在多個新舊檔案，依 Git 最後提交時間（若無則依檔案修改時間與檔名）由舊到新合併，
   以最新資料為主並去除重複。
5. 清洗資料：補齊空玩家名為空字串、去除頭尾空白、統一整數型別、解析通關時間為秒數。
6. 按賽季輸出精簡陣列格式至 public/deathhigh/data/S{賽季}.json，並產出 public/deathhigh/data/meta.json。
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Any

import pandas as pd

# 專案路徑設定
ROOT_DIR = Path(__file__).resolve().parent.parent
RAW_DATA_DIR = ROOT_DIR / "raw_data"
OUTPUT_DATA_DIR = ROOT_DIR / "public" / "deathhigh" / "data"

# 固定 9 欄位名稱
EXPECTED_COLUMNS = [
    "區服",
    "賽季",
    "伺服器",
    "區內名次",
    "段位",
    "名次",
    "玩家名字",
    "樓層",
    "通關時間",
]

# 必要核心欄位（若缺少則略過該工作表或檔案）
CORE_COLUMNS = {
    "賽季",
    "伺服器",
    "區內名次",
    "段位",
    "名次",
    "玩家名字",
    "樓層",
    "通關時間",
}

# 預設段位排序（若資料出現新段位會自動附加於後方，不寫死限制）
PREFERRED_TIER_ORDER = [
    "皇家騎士",
    "鑽石騎士",
    "黃金騎士",
    "白銀騎士",
]

# 工作表名稱正則：S + 數字（忽略大小寫與前後空白）
SEASON_SHEET_PATTERN = re.compile(r"^S(\d+)$", re.IGNORECASE)

# 通關時間解析正則
TIME_HMS_ZH_PATTERN = re.compile(
    r"(?:(\d+)\s*(?:小時|時))?\s*(?:(\d+)\s*分)?\s*(?:(\d+(?:\.\d+)?)\s*秒)?"
)
TIME_COLON_PATTERN = re.compile(r"^(\d+):(\d{1,2})(?::(\d{1,2}(?:\.\d+)?))?$")

# 台灣時區 (UTC+8)
TZ_TAIPEI = timezone(timedelta(hours=8))


def natural_sort_key(text: str) -> list[Any]:
    """自然排序鍵，讓 S28_v2 排在 S28_v10 之前、S28_v1 之後。"""
    return [
        int(part) if part.isdigit() else part.lower()
        for part in re.split(r"(\d+)", text)
    ]


def get_file_freshness_key(file_path: Path) -> tuple[int, list[Any]]:
    """
    取得檔案的新舊排序鍵（數值越大代表越新）：
    優先使用 Git 最後提交時間（解決 GitHub Actions checkout 後 mtime 相同的問題），
    若檔案未受 Git 追蹤或環境無 Git，則退回使用檔案系統 mtime，最後以自然檔名排序破平手。
    """
    timestamp = 0
    try:
        rel_path = file_path.relative_to(ROOT_DIR).as_posix()
        res = subprocess.run(
            ["git", "log", "-1", "--format=%ct", "--", rel_path],
            cwd=ROOT_DIR,
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        out = res.stdout.strip()
        if res.returncode == 0 and out.isdigit():
            timestamp = int(out)
    except Exception:
        timestamp = 0

    if timestamp == 0:
        try:
            timestamp = int(file_path.stat().st_mtime)
        except OSError:
            timestamp = 0

    return (timestamp, natural_sort_key(file_path.relative_to(RAW_DATA_DIR).as_posix()))


def clean_str(val: Any) -> str:
    """安全清洗字串：處理空值、去除頭尾空白與換行符號，保留特殊符號。"""
    if val is None:
        return ""
    if isinstance(val, float) and pd.isna(val):
        return ""
    text = str(val)
    # 去除 BOM 與將內部換行轉為空白，避免破壞單行顯示與 CSV 格式
    text = text.replace("\ufeff", "").replace("\r\n", " ").replace("\r", " ").replace("\n", " ")
    return text.strip()


def parse_int(val: Any, default: int = 0) -> int | None:
    """將欄位值轉為整數，容錯浮點字串（如 '317.0'）、千分位逗號與 'S28' / '317層' 等格式。"""
    text = clean_str(val)
    if not text or text in {"-", "--", "N/A"}:
        return default
    # 移除常見千分位與單位
    normalized = text.replace(",", "")
    try:
        return int(float(normalized))
    except ValueError:
        m = re.search(r"-?\d+", normalized)
        if m:
            return int(m.group(0))
        return default


def parse_clear_time_to_seconds(val: Any) -> float | None:
    """
    將通關時間文字轉為秒數以供前端排序。
    支援格式：
      - '9分33秒' -> 573
      - '45秒' -> 45
      - '1小時2分3秒' / '1時2分3秒' -> 3723
      - '9分33.5秒' -> 573.5
      - '09:33' -> 573
      - '1:09:33' -> 4173
      - 純數字秒數（如 '573'）-> 573
    無法解析或空值回傳 None。
    """
    text = clean_str(val)
    if not text or text in {"-", "--", "N/A"}:
        return None

    # 1. 冒號格式 mm:ss 或 hh:mm:ss
    m_colon = TIME_COLON_PATTERN.match(text)
    if m_colon:
        p1 = int(m_colon.group(1))
        p2 = int(m_colon.group(2))
        p3 = m_colon.group(3)
        if p3 is not None:
            total = p1 * 3600 + p2 * 60 + float(p3)
        else:
            total = p1 * 60 + p2
        return int(total) if float(total).is_integer() else round(total, 2)

    # 2. 中文格式（如 9分33秒、1小時2分3秒、45秒）
    if any(unit in text for unit in ("時", "分", "秒")):
        m_zh = TIME_HMS_ZH_PATTERN.search(text)
        if m_zh and any(g is not None for g in m_zh.groups()):
            hours = int(m_zh.group(1)) if m_zh.group(1) else 0
            minutes = int(m_zh.group(2)) if m_zh.group(2) else 0
            seconds = float(m_zh.group(3)) if m_zh.group(3) else 0.0
            total = hours * 3600 + minutes * 60 + seconds
            return int(total) if float(total).is_integer() else round(total, 2)

    # 3. 純數字秒數
    try:
        num = float(text.replace(",", ""))
        if num >= 0:
            return int(num) if num.is_integer() else round(num, 2)
    except ValueError:
        pass

    return None


def normalize_dataframe(
    df: pd.DataFrame,
    source_label: str,
    source_order: int,
    fallback_season: int | None = None,
) -> pd.DataFrame | None:
    """標準化單一資料表（Excel 分頁或 CSV 檔案）的欄位與型別。"""
    if df.empty:
        print(f"  [略過] {source_label}: 資料表為空")
        return None

    # 清洗欄位名稱（去除 BOM 與頭尾空白）
    df = df.copy()
    df.columns = [clean_str(c) for c in df.columns]

    missing_core = CORE_COLUMNS - set(df.columns)
    if missing_core:
        print(f"  [警告] {source_label}: 缺少必要欄位 {sorted(missing_core)}，已略過")
        return None

    # 若無「區服」欄則補空字串
    if "區服" not in df.columns:
        df["區服"] = ""

    # 僅保留固定 9 欄位
    df = df[EXPECTED_COLUMNS].copy()

    # 字串欄位清洗
    for col in ("區服", "伺服器", "段位", "玩家名字", "通關時間"):
        df[col] = df[col].map(clean_str)

    # 整數欄位清洗
    df["賽季"] = df["賽季"].map(lambda x: parse_int(x, default=fallback_season or 0))
    df["區內名次"] = df["區內名次"].map(lambda x: parse_int(x, default=0))
    df["名次"] = df["名次"].map(lambda x: parse_int(x, default=0))
    df["樓層"] = df["樓層"].map(lambda x: parse_int(x, default=0))

    # 過濾掉明顯無效的空白列（無賽季或無伺服器且無樓層）
    valid_mask = (df["賽季"] > 0) & (df["伺服器"] != "") & (df["樓層"] > 0)
    dropped = int((~valid_mask).sum())
    if dropped > 0:
        print(f"  [清理] {source_label}: 略過 {dropped} 筆無效／空白資料列")
    df = df[valid_mask].copy()

    if df.empty:
        return None

    # 通關時間轉秒數（供前端快速排序）
    df["通關秒數"] = df["通關時間"].map(parse_clear_time_to_seconds)

    # 在同一來源內先去除完全重複列
    before_intra = len(df)
    df = df.drop_duplicates(subset=EXPECTED_COLUMNS, keep="last")
    if len(df) < before_intra:
        print(f"  [去重] {source_label}: 來源內移除 {before_intra - len(df)} 筆完全重複列")

    df["_source_order"] = source_order
    return df


def read_excel_file(file_path: Path, source_order: int) -> list[pd.DataFrame]:
    """讀取 Excel (.xlsx) 檔案中所有符合 `S + 數字` 格式的工作表。"""
    results: list[pd.DataFrame] = []
    rel_name = file_path.relative_to(RAW_DATA_DIR).as_posix()
    print(f"[讀取 Excel] {rel_name}")

    try:
        excel_file = pd.ExcelFile(file_path, engine="openpyxl")
    except Exception as exc:
        print(f"  [錯誤] 無法開啟 {rel_name}: {exc}", file=sys.stderr)
        return results

    for sheet_name in excel_file.sheet_names:
        trimmed_name = sheet_name.strip()
        match = SEASON_SHEET_PATTERN.match(trimmed_name)
        if not match:
            print(f"  [忽略非資料頁] {sheet_name}")
            continue

        season_num = int(match.group(1))
        try:
            # 使用 dtype=str + keep_default_na=False，避免玩家名字如 "NA"、"null"、"12345" 被誤判為 NaN 或浮點數
            raw_df = pd.read_excel(
                excel_file,
                sheet_name=sheet_name,
                dtype=str,
                keep_default_na=False,
            )
        except Exception as exc:
            print(f"  [錯誤] 讀取工作表 {sheet_name} 失敗: {exc}", file=sys.stderr)
            continue

        norm_df = normalize_dataframe(
            raw_df,
            source_label=f"{rel_name}::{sheet_name}",
            source_order=source_order,
            fallback_season=season_num,
        )
        if norm_df is not None:
            print(f"  [完成] 工作表 {sheet_name}: 載入 {len(norm_df):,} 筆")
            results.append(norm_df)

    return results


def read_csv_file(file_path: Path, source_order: int) -> list[pd.DataFrame]:
    """讀取 CSV 檔案（優先 UTF-8-SIG / UTF-8，並支援常見中文編碼容錯）。"""
    rel_name = file_path.relative_to(RAW_DATA_DIR).as_posix()
    print(f"[讀取 CSV] {rel_name}")

    raw_df: pd.DataFrame | None = None
    last_error: Exception | None = None

    for encoding in ("utf-8-sig", "utf-8", "cp950", "big5", "gb18030"):
        try:
            raw_df = pd.read_csv(
                file_path,
                encoding=encoding,
                dtype=str,
                keep_default_na=False,
            )
            break
        except UnicodeDecodeError as exc:
            last_error = exc
        except Exception as exc:
            last_error = exc
            break

    if raw_df is None:
        print(f"  [錯誤] 無法讀取 {rel_name}: {last_error}", file=sys.stderr)
        return []

    # 若檔名包含 S + 數字，作為賽季缺失時的備援值
    m = re.search(r"S(\d+)", file_path.stem, re.IGNORECASE)
    fallback_season = int(m.group(1)) if m else None

    norm_df = normalize_dataframe(
        raw_df,
        source_label=rel_name,
        source_order=source_order,
        fallback_season=fallback_season,
    )
    if norm_df is not None:
        print(f"  [完成] {rel_name}: 載入 {len(norm_df):,} 筆")
        return [norm_df]
    return []


def deduplicate_across_sources(combined: pd.DataFrame) -> pd.DataFrame:
    """
    跨檔案去重（已按檔案由舊到新排序，保留最新資料 keep='last'）：
    1. 先移除 9 欄完全一致的重複列。
    2. 若同一個 (賽季, 區服, 伺服器, 區內名次) 出現在多個檔案，以較新檔案的紀錄覆蓋舊檔案，
       同時保護單一檔案內若本來就存在同區內名次的並列資料不被誤刪。
    """
    total_before = len(combined)

    # 先去除 9 欄完全一致的重複列（保留最新來源）
    combined = combined.drop_duplicates(subset=EXPECTED_COLUMNS, keep="last").copy()

    # 檢查每個 (賽季, 區服, 伺服器) 是否來自多個來源檔案
    # 若某 (賽季, 區服, 伺服器, 區內名次) 在較新來源中已有資料，則移除較舊來源對應的紀錄
    has_local_rank = combined["區內名次"] > 0
    if has_local_rank.any():
        ranked_part = combined[has_local_rank].copy()
        unranked_part = combined[~has_local_rank].copy()

        # 找出每個 (賽季, 區服, 伺服器, 區內名次) 最新的 _source_order
        max_source = ranked_part.groupby(
            ["賽季", "區服", "伺服器", "區內名次"], sort=False
        )["_source_order"].transform("max")

        ranked_part = ranked_part[ranked_part["_source_order"] == max_source]
        combined = pd.concat([ranked_part, unranked_part], ignore_index=True)

    removed = total_before - len(combined)
    if removed > 0:
        print(f"[跨檔去重] 已移除 {removed:,} 筆舊版／重複資料，剩餘 {len(combined):,} 筆")
    return combined


def build_dictionaries(df: pd.DataFrame) -> tuple[list[str], list[str]]:
    """動態建立全域伺服器字典表與段位字典表。"""
    # 伺服器：依 Unicode / 筆劃自然排序，確保輸出穩定
    servers = sorted(df["伺服器"].unique().tolist(), key=natural_sort_key)

    # 段位：優先採用標準順序，任何新增段位自動附於後方
    present_tiers = set(df["段位"].unique().tolist())
    tiers = [t for t in PREFERRED_TIER_ORDER if t in present_tiers]
    extra_tiers = sorted(present_tiers - set(tiers), key=natural_sort_key)
    tiers.extend(extra_tiers)

    return servers, tiers


def cleanup_old_season_files(valid_filenames: set[str]) -> None:
    """移除 public/deathhigh/data/ 中不再存在的舊賽季 S*.json 檔案。"""
    if not OUTPUT_DATA_DIR.exists():
        return
    for old_file in OUTPUT_DATA_DIR.glob("S*.json"):
        if old_file.name not in valid_filenames:
            old_file.unlink()
            print(f"[清理舊檔] 移除 {old_file.name}")


def write_empty_meta() -> None:
    """當 raw_data/ 尚無資料時，輸出合法的空 meta.json。"""
    OUTPUT_DATA_DIR.mkdir(parents=True, exist_ok=True)
    cleanup_old_season_files(set())
    meta = {
        "updatedAt": datetime.now(TZ_TAIPEI).isoformat(timespec="seconds"),
        "totalRecords": 0,
        "seasons": [],
        "latestSeason": None,
        "servers": [],
        "tiers": list(PREFERRED_TIER_ORDER),
        "seasonStats": {},
    }
    meta_path = OUTPUT_DATA_DIR / "meta.json"
    meta_path.write_text(
        json.dumps(meta, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print(f"[完成] raw_data/ 無有效資料，已寫入空的 {meta_path.relative_to(ROOT_DIR)}")


def main() -> int:
    print("=" * 60)
    print("明日之後 - 輻射高校全服排行資料建置腳本")
    print("=" * 60)

    if not RAW_DATA_DIR.exists():
        print(f"[提示] 找不到資料夾 {RAW_DATA_DIR}，建立空白輸出。")
        write_empty_meta()
        return 0

    # 掃描 raw_data/ 內所有 .xlsx 與 .csv（排除 Excel 暫存鎖定檔 ~$* 與隱藏檔）
    source_files = [
        p
        for p in RAW_DATA_DIR.rglob("*")
        if p.is_file()
        and p.suffix.lower() in {".xlsx", ".csv"}
        and not p.name.startswith("~$")
        and not p.name.startswith(".")
    ]

    if not source_files:
        print("[提示] raw_data/ 中未發現任何 .xlsx 或 .csv 檔案。")
        write_empty_meta()
        return 0

    # 依新鮮度由舊到新排序，讓最新資料在合併去重時勝出
    source_files.sort(key=get_file_freshness_key)
    print(f"共找到 {len(source_files)} 個原始資料檔（由舊至新處理）：")
    for idx, f in enumerate(source_files, start=1):
        print(f"  {idx}. {f.relative_to(RAW_DATA_DIR).as_posix()}")

    frames: list[pd.DataFrame] = []
    for order_idx, file_path in enumerate(source_files):
        ext = file_path.suffix.lower()
        if ext == ".xlsx":
            frames.extend(read_excel_file(file_path, order_idx))
        elif ext == ".csv":
            frames.extend(read_csv_file(file_path, order_idx))

    if not frames:
        print("[警告] 所有檔案皆無有效資料列。")
        write_empty_meta()
        return 0

    combined = pd.concat(frames, ignore_index=True)
    print(f"\n[合併] 合併後共 {len(combined):,} 筆資料，開始進行去重...")
    combined = deduplicate_across_sources(combined)

    # 建立全域字典表
    servers, tiers = build_dictionaries(combined)
    server_to_id = {name: idx for idx, name in enumerate(servers)}
    tier_to_id = {name: idx for idx, name in enumerate(tiers)}

    OUTPUT_DATA_DIR.mkdir(parents=True, exist_ok=True)

    # 依賽季由新到舊排序
    seasons = sorted((int(s) for s in combined["賽季"].unique()), reverse=True)
    season_stats: dict[str, Any] = {}
    written_files: set[str] = set()

    print(f"\n[輸出] 共 {len(seasons)} 個賽季，開始拆檔輸出精簡 JSON...")
    for season in seasons:
        sdf = combined[combined["賽季"] == season].copy()

        # 預先依預設排行榜規則排序：樓層由高到低、通關時間由短到長（空值排後）、名次由小到大
        sdf["_sort_sec"] = sdf["通關秒數"].fillna(10**9)
        sdf = sdf.sort_values(
            by=["樓層", "_sort_sec", "名次", "區內名次"],
            ascending=[False, True, True, True],
            kind="mergesort",
        )

        # 壓縮陣列格式：
        # [伺服器索引, 區內名次, 段位索引, 名次, 玩家名字, 樓層, 通關時間字串, 通關時間秒數]
        rows: list[list[Any]] = []
        season_server_ids_set: set[int] = set()
        season_tier_ids_set: set[int] = set()

        for row in sdf.itertuples(index=False):
            srv_id = server_to_id[row.伺服器]
            tier_id = tier_to_id[row.段位]
            season_server_ids_set.add(srv_id)
            season_tier_ids_set.add(tier_id)

            sec_val = None if pd.isna(row.通關秒數) else row.通關秒數
            if isinstance(sec_val, float) and sec_val.is_integer():
                sec_val = int(sec_val)

            rows.append(
                [
                    srv_id,
                    int(row.區內名次),
                    tier_id,
                    int(row.名次),
                    row.玩家名字,
                    int(row.樓層),
                    row.通關時間,
                    sec_val,
                ]
            )

        filename = f"S{season}.json"
        written_files.add(filename)
        out_path = OUTPUT_DATA_DIR / filename

        payload = {
            "season": season,
            "fields": ["srv", "localRank", "tier", "rank", "name", "floor", "time", "sec"],
            "rows": rows,
        }
        out_path.write_text(
            json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )
        size_kb = out_path.stat().st_size / 1024

        min_floor = int(sdf["樓層"].min())
        max_floor = int(sdf["樓層"].max())
        season_stats[str(season)] = {
            "count": len(rows),
            "minFloor": min_floor,
            "maxFloor": max_floor,
            "serverIds": sorted(season_server_ids_set),
            "tierIds": sorted(season_tier_ids_set),
            "file": f"data/{filename}",
        }
        print(
            f"  -> {filename}: {len(rows):,} 筆 | "
            f"樓層 {min_floor}~{max_floor} | "
            f"{len(season_server_ids_set)} 個伺服器 | {size_kb:.1f} KB"
        )

    cleanup_old_season_files(written_files)

    meta = {
        "updatedAt": datetime.now(TZ_TAIPEI).isoformat(timespec="seconds"),
        "totalRecords": int(len(combined)),
        "seasons": seasons,
        "latestSeason": seasons[0] if seasons else None,
        "servers": servers,
        "tiers": tiers,
        "seasonStats": season_stats,
    }
    meta_path = OUTPUT_DATA_DIR / "meta.json"
    meta_path.write_text(
        json.dumps(meta, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    print("\n" + "=" * 60)
    print(
        f"建置完成！總計 {len(combined):,} 筆資料、{len(seasons)} 個賽季、"
        f"{len(servers)} 個不重複伺服器名稱。"
    )
    print(f"輸出位置：{OUTPUT_DATA_DIR.relative_to(ROOT_DIR)}/")
    print("=" * 60)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
