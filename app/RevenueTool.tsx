"use client";

import { ChangeEvent, useEffect, useRef, useState } from "react";

const metricKeys = [
  "现金", "微信", "支付宝", "美团外卖", "淘宝闪购", "京东外卖",
  "抖音外卖", "美团团购", "抖音团购", "快手团购", "其它外卖", "其他收入",
] as const;

type MetricKey = (typeof metricKeys)[number];
type Metrics = Record<MetricKey, number>;

type Store = {
  region: string;
  storeName: string;
  storeId: string | null;
  source: "钉钉" | "日流水";
  dateStr: string;
  wechatValid?: boolean;
  reportedTotal?: string;
  invalidAmounts?: string[];
  metrics: Metrics;
  total: number;
};

type OutputMode = "excel" | "image" | "both";

type StoreComparison = { daily: Store; cashier: Store[]; result: Store };

const abnormalThresholds = {
  营业额: 100000,
  美团外卖: 20000,
  淘宝闪购: 20000,
  京东外卖: 5000,
  抖音外卖: 2000,
  美团团购: 5000,
  抖音团购: 20000,
  快手团购: 5000,
  其它外卖: 2000,
  其他收入: 2000,
} as const;

type AbnormalMetric = keyof typeof abnormalThresholds;

type ImageResult = {
  url: string;
  filename: string;
  width: number;
  height: number;
  dpi: number | null;
  blob: Blob;
};

const abnormalMetricLabels: Record<AbnormalMetric, string> = {
  营业额: "营业额",
  美团外卖: "美团外卖",
  淘宝闪购: "淘宝闪购",
  京东外卖: "京东外卖",
  抖音外卖: "抖音外卖",
  美团团购: "美团团购",
  抖音团购: "抖音团购",
  快手团购: "快手",
  其它外卖: "其它外卖",
  其他收入: "其它收入",
};

const regionOrder = [
  "福建区", "河源区", "雷州区", "梅州区", "茂名区",
  "南油区", "阳江区", "阳茂区", "湛江区", "肇庆区",
];

const emptyMetrics = (): Metrics => ({
  现金: 0, 微信: 0, 支付宝: 0, 美团外卖: 0, 淘宝闪购: 0, 京东外卖: 0,
  抖音外卖: 0, 美团团购: 0, 抖音团购: 0, 快手团购: 0, 其它外卖: 0, 其他收入: 0,
});

function amountText(value: unknown) {
  return String(value ?? "").trim().replace(/(\d)[\s\p{P}\p{S}]+$/u, "$1");
}

const toNum = (value: unknown) => {
  const number = Number(amountText(value).replace(/,/g, ""));
  return Number.isFinite(number) ? number : 0;
};

const calcTotal = (metrics: Metrics) => metricKeys.reduce((sum, key) => sum + metrics[key], 0);

const extractStoreId = (value: unknown) => {
  const matched = String(value ?? "").match(/[A-Z]{2,3}\d{3}[A-Z]?/);
  return matched ? matched[0] : null;
};

const cleanStoreName = (value: unknown) => String(value ?? "")
  .trim()
  .replace(/\s*[-]?\s*[A-Z]{2,3}\d{3}[A-Z]?\s*$/, "")
  .replace(/[（(]停业[)）]/g, "")
  .replace(/\.$/, "")
  .trim();

const normalizeId = (id: string | null) => id?.replace(/X$/, "") ?? null;
const normalizeName = (name: string) => name.trim().replace(/店$/, "");

const formatSourceDate = (value: unknown) => {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");
    return `${value.getFullYear()}-${month}-${day}`;
  }
  if (typeof value === "number" && value >= 20000 && value <= 80000) {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000);
    if (!Number.isNaN(date.getTime())) {
      const month = String(date.getUTCMonth() + 1).padStart(2, "0");
      const day = String(date.getUTCDate()).padStart(2, "0");
      return `${date.getUTCFullYear()}-${month}-${day}`;
    }
  }
  const text = String(value ?? "").trim();
  const fullDate = text.match(/(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (fullDate) {
    return `${fullDate[1]}-${String(Number(fullDate[2])).padStart(2, "0")}-${String(Number(fullDate[3])).padStart(2, "0")}`;
  }
  const monthDay = text.match(/(\d{1,2})月(\d{1,2})日?/);
  if (monthDay) return `${Number(monthDay[1])}月${Number(monthDay[2])}日`;
  return text;
};

function extractDateFromCashierFilename(filename: string) {
  const separated = filename.match(/(20\d{2})[-_.年](\d{1,2})[-_.月](\d{1,2})/);
  const compact = filename.match(/(20\d{2})(\d{2})(\d{2})/);
  const matched = separated ?? compact;
  if (!matched) return "";
  const year = Number(matched[1]);
  const month = Number(matched[2]);
  const day = Number(matched[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return "";
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function readDingding(rows: unknown[][]): Store[] {
  const stores: Store[] = [];
  const hasDouyinDelivery = rows.slice(0, 2).some((row) => row.some((cell) => String(cell ?? "").trim() === "抖音外卖"));
  const shiftedColumn = (legacyIndex: number) => legacyIndex + (hasDouyinDelivery ? 1 : 0);
  for (let r = 2; r < rows.length; r += 1) {
    const row = rows[r] ?? [];
    if (!String(row[0] ?? "").trim()) continue;
    const region = String(row[8] ?? "").trim();
    let storeField = "";
    for (let column = 9; column < 19; column += 1) {
      const candidate = String(row[column] ?? "").trim();
      if (candidate && candidate !== "-" && candidate !== "nan" && candidate !== "None") {
        storeField = candidate;
        break;
      }
    }
    if (!storeField) continue;
    const parts = storeField.split(/\s+/, 2);
    const storeName = parts.length === 2 ? parts[1].trim() : storeField;
    const metrics = emptyMetrics();
    metrics.现金 = toNum(row[21]);
    metrics.微信 = toNum(row[22]);
    metrics.支付宝 = toNum(row[23]);
    metrics.美团外卖 = toNum(row[24]);
    metrics.淘宝闪购 = toNum(row[25]);
    metrics.京东外卖 = toNum(row[26]);
    metrics.抖音外卖 = hasDouyinDelivery ? toNum(row[27]) : 0;
    metrics.美团团购 = toNum(row[shiftedColumn(27)]);
    metrics.抖音团购 = toNum(row[shiftedColumn(28)]);
    metrics.快手团购 = toNum(row[shiftedColumn(29)]);
    metrics.其它外卖 = toNum(row[shiftedColumn(32)]) + toNum(row[shiftedColumn(35)]) + toNum(row[shiftedColumn(38)]);
    metrics.其他收入 = toNum(row[shiftedColumn(41)]) + toNum(row[shiftedColumn(44)]) + toNum(row[shiftedColumn(47)]) + toNum(row[shiftedColumn(50)]);
    const amountColumns = [
      ...Array.from({ length: shiftedColumn(29) - 20 }, (_, i) => i + 21),
      ...[32, 35, 38, 41, 44, 47, 50].map(shiftedColumn),
    ];
    const invalidAmounts: string[] = [];
    for (const column of amountColumns) {
      const raw = String(row[column] ?? "").trim();
      if (!raw || ["-", "nan", "None"].includes(raw) || Number.isFinite(Number(amountText(raw).replace(/,/g, "")))) continue;
      const label = rows[0]?.[column] || rows[1]?.[column] || `第 ${column + 1} 列`;
      invalidAmounts.push(`${label}填入“${raw}”，读取时按 0 元处理。`);
    }
    stores.push({
      region,
      storeName,
      storeId: extractStoreId(storeField),
      source: "钉钉",
      dateStr: formatSourceDate(row[4]),
      wechatValid: validWechatAmount(row[22]),
      reportedTotal: amountText(row[20]),
      invalidAmounts,
      metrics,
      total: calcTotal(metrics),
    });
  }
  if (!stores.length) throw new Error("收银记录表内容为空，或没有可识别的门店记录。请重新选择有数据的收银记录表；未生成任何结果。");
  return stores;
}

const dailyHeaderBaseline = ["序号", "区域", "门店ID", "门店", "应收金额", "实收金额", "手机实收", "收银实收", "交易单数", "均单消费", "桌台数", "桌单价", "人数", "客单价", "优惠金额", "储值金额", "退单数", "退单金额", "现金", "现金充值", "储值卡", "微信", "微信充值", "支付宝", "支付宝充值", "实体卡", "抖音团购", "抖音代金券", "快手团购", "快手代金券", "微信补", "支付宝补", "商家联盟(闽北)", "味觉平台(闽北)", "好口福(闽北)", "本地外卖", "美团团购r", "文轩餐饮(周宁)", "本地团购", "抖音团购r", "现金劵(佳惠)", "宁德膳圆(屏南)", "美团外卖r", "饿了么r", "快手团购r", "紫金外卖", "美团代金券r", "水益方餐卡(屏南店)", "淘宝闪购", "淘宝闪购收入", "美团外卖", "美团外卖收入", "抖音外卖", "抖音外卖收入", "京东外卖", "京东外卖收入", "免单单数", "免单金额", "自外卖营业额", "自外卖订单数"];

function inspectDailyHeaders(rows: unknown[][]): string[] {
  const actual = (rows[0] ?? []).map((value) => String(value ?? "").trim());
  const missing = dailyHeaderBaseline.filter((name) => !actual.includes(name));
  if (!missing.length) return [];
  const added = actual.filter((name) => name && !dailyHeaderBaseline.includes(name));
  return [
    ...missing.map((name) => `第一行表头“${name}”已删除或改名，请核对。`),
    ...(added.length ? [`同时发现新的名称：${added.join("、")}。不会自动猜测它们对应的金额列。`] : []),
    "请确认表头变化不影响本次统计；未识别的金额列按 0 读取，并按既定规则匹配收银记录。若金额列改名，请取消并修正表头后再生成。",
  ];
}

function readDaily(rows: unknown[][]): Store[] {
  // Export columns can move when a payment channel is added or removed.
  // Exact names keep e.g. 美团 and 美团收入 from being confused.
  const normalizeHeader = (value: unknown) => String(value ?? "").trim();
  const headerRow = rows.findIndex((row) => row.some((cell) => normalizeHeader(cell) === "门店")
    && row.some((cell) => normalizeHeader(cell) === "应收金额"));
  if (headerRow < 0) throw new Error("日流水表缺少“门店”或“应收金额”表头，请选择原始日流水导出文件");
  const columns = new Map<string, number>();
  (rows[headerRow] ?? []).forEach((cell, index) => {
    const name = normalizeHeader(cell);
    if (!name) return;
    if (columns.has(name)) throw new Error(`日流水表存在重复表头“${name}”，请检查文件`);
    columns.set(name, index);
  });
  const cell = (row: unknown[], name: string) => {
    const index = columns.get(name);
    return index === undefined ? undefined : row[index];
  };
  const channel = (label: string, names: string[]) => {
    const found = names.filter((name) => columns.has(name));
    if (found.length > 1) {
      throw new Error(`日流水“${label}”同时存在多个表头：${found.join("、")}。请保留一个正确的金额列后重试，避免错取或重复统计。`);
    }
    return found[0] ?? names[0];
  };
  const meituanColumn = channel("美团外卖", ["美团", "美团外卖"]);
  const elemeColumn = channel("淘宝闪购", ["饿了么", "淘宝闪购"]);
  const jdColumn = channel("京东外卖", ["京东", "京东外卖"]);
  const stores: Store[] = [];
  for (let r = headerRow + 1; r < rows.length; r += 1) {
    const row = rows[r] ?? [];
    const storeCell = cell(row, "门店");
    if (!String(storeCell ?? "").trim()) continue;
    const region = String(cell(row, "区域") ?? "").trim();
    if (region === "停业门店" || region === "Test" || toNum(cell(row, "应收金额")) === 0) continue;
    const metrics = emptyMetrics();
    metrics.现金 = toNum(cell(row, "现金"));
    metrics.微信 = toNum(cell(row, "微信"));
    metrics.支付宝 = toNum(cell(row, "支付宝"));
    metrics.美团外卖 = toNum(cell(row, meituanColumn));
    metrics.淘宝闪购 = toNum(cell(row, elemeColumn));
    metrics.京东外卖 = toNum(cell(row, jdColumn));
    // Match exact aliases, never 抖音收入. Prefer the explicit header even at zero.
    metrics.抖音外卖 = toNum(cell(row, columns.has("抖音外卖") ? "抖音外卖" : "抖音"));
    metrics.美团团购 = toNum(cell(row, "美团团购r"));
    metrics.抖音团购 = toNum(cell(row, "抖音团购"));
    metrics.快手团购 = toNum(cell(row, "快手团购"));
    metrics.其它外卖 = toNum(cell(row, "本地外卖"));
    stores.push({
      region,
      storeName: cleanStoreName(storeCell),
      storeId: extractStoreId(storeCell),
      source: "日流水",
      dateStr: "",
      wechatValid: validWechatAmount(cell(row, "微信")),
      metrics,
      total: calcTotal(metrics),
    });
  }
  if (!stores.length) throw new Error("日流水表没有可统计的有效门店记录，请检查文件；未生成任何结果。");
  return stores;
}

function findMatch(store: Store, byId: Map<string, Store>, byName: Map<string, Store>) {
  const id = normalizeId(store.storeId);
  return (id ? byId.get(id) : undefined)
    ?? byName.get(store.storeName)
    ?? byName.get(normalizeName(store.storeName));
}

function mergeStores(dingding: Store[], daily: Store[]) {
  const changes: string[] = [];
  const dailyById = new Map<string, Store>();
  const dailyByName = new Map<string, Store>();
  daily.forEach((store) => {
    const id = normalizeId(store.storeId);
    if (id) dailyById.set(id, store);
    dailyByName.set(store.storeName, store);
    dailyByName.set(normalizeName(store.storeName), store);
  });

  const groups = new Map<string, Store[]>();
  dingding.forEach((store) => {
    const key = normalizeId(store.storeId) ?? `name:${store.storeName}`;
    groups.set(key, [...(groups.get(key) ?? []), store]);
  });
  const deduped: Store[] = [];
  groups.forEach((items) => {
    if (items.length === 1) {
      deduped.push(items[0]);
      return;
    }
    const dailyMatch = items.map((item) => findMatch(item, dailyById, dailyByName)).find(Boolean);
    const sorted = [...items].sort((a, b) => dailyMatch
      ? Math.abs(a.total - dailyMatch.total) - Math.abs(b.total - dailyMatch.total)
      : b.total - a.total);
    deduped.push(sorted[0]);
  });

  const merged = daily.map((store) => ({ ...store, metrics: { ...store.metrics } }));
  const cashierByResult = new Map<Store, Store[]>();
  const mergedById = new Map<string, Store>();
  const mergedByName = new Map<string, Store>();
  merged.forEach((store) => {
    const id = normalizeId(store.storeId);
    if (id) mergedById.set(id, store);
    mergedByName.set(store.storeName, store);
    mergedByName.set(normalizeName(store.storeName), store);
  });
  const extras: Store[] = [];
  deduped.forEach((store) => {
    const matched = findMatch(store, mergedById, mergedByName);
    if (!matched) {
      extras.push(store);
      return;
    }
    const sources = cashierByResult.get(matched) ?? [];
    sources.push(store);
    cashierByResult.set(matched, sources);
    metricKeys.forEach((key) => {
      if (key === "抖音外卖") return;
      const before = matched.metrics[key];
      if (key === "美团团购") {
        const cashierAmount = store.metrics[key];
        if (cashierAmount > 0 && matched.metrics[key] <= cashierAmount * 2) {
          matched.metrics[key] = cashierAmount;
          if (before !== cashierAmount) changes.push(`${matched.storeName} · ${key}：日流水 ${before} → ${cashierAmount}（采用收银金额，日流水不超过其 2 倍）`);
        }
        return;
      }
      if (matched.metrics[key] === 0 && store.metrics[key] !== 0) matched.metrics[key] = store.metrics[key];
      if (before !== matched.metrics[key]) changes.push(`${matched.storeName} · ${key}：日流水 ${before} → ${matched.metrics[key]}（收银记录补充）`);
    });
    matched.total = calcTotal(matched.metrics);
  });
  const comparisons = merged.map((result, index) => ({ result, daily: daily[index], cashier: cashierByResult.get(result) ?? [] }));
  return { merged, comparisons, extras, changes, duplicateGroups: [...groups.values()].filter((items) => items.length > 1).length };
}

class DataValidationError extends Error {
  details: string[];
  constructor(details: string[]) { super("表格数据有问题 请检查"); this.details = details; }
}

function validWechatAmount(value: unknown) {
  const text = amountText(value).replace(/,/g, "");
  return text !== "" && /^-?\d+(\.\d+)?$/.test(text) && Number.isFinite(Number(text));
}

function validateSourceData(cashier: Store[], daily: Store[]) {
  // Validate the original amounts before deduplication, fallback filling or merging.
  const group = (stores: Store[]) => {
    const result: Store[] = [];
    const seen = new Map<string, Store>();
    stores.forEach((store) => {
      const key = normalizeId(store.storeId) ?? `name:${normalizeName(store.storeName)}`;
      const previous = seen.get(key);
      if (previous) {
        if (previous.metrics.微信 !== store.metrics.微信 || store.wechatValid === false) previous.wechatValid = false;
      } else { const copy = { ...store }; seen.set(key, copy); result.push(copy); }
    });
    return result;
  };
  const cash = group(cashier);
  const day = group(daily);
  const used = new Set<Store>();
  const details: string[] = [];
  let consistent = 0;
  const abs = (n: bigint) => n < 0n ? -n : n;
  const max = (a: bigint, b: bigint) => a > b ? a : b;
  // Millionths retain sub-cent values such as 3161.529 and make 1% boundaries exact.
  const units = (amount: number) => BigInt(Math.round(amount * 1000000));
  day.forEach((store) => {
    const id = normalizeId(store.storeId);
    const exact = id ? cash.filter((item) => normalizeId(item.storeId) === id) : [];
    const matches = exact.length ? exact : cash.filter((item) => (!id || !item.storeId) && normalizeName(item.storeName) === normalizeName(store.storeName));
    if (matches.length !== 1 || used.has(matches[0])) {
      details.push(`${store.storeName}：收银记录缺少对应门店或门店匹配不唯一`);
      return;
    }
    const other = matches[0]; used.add(other);
    const a = store.metrics.微信, b = other.metrics.微信;
    if (store.wechatValid === false || other.wechatValid === false || !Number.isSafeInteger(Math.round(a * 1000000)) || !Number.isSafeInteger(Math.round(b * 1000000))) {
      details.push(`${store.storeName}：微信金额为空、无效、重复记录冲突或超出可校验范围`); return;
    }
    const x = units(a), y = units(b), difference = abs(x - y), denominator = max(abs(x), abs(y));
    if (denominator === 0n || difference * 100n < denominator) consistent++;
    else details.push(`${store.storeName}：日流水微信 ${a}，收银微信 ${b}，差异 ${(Number(difference) / Number(denominator) * 100).toFixed(2)}%`);
  });
  if (!day.length || consistent * 100 < day.length * 80) throw new DataValidationError([
    `微信金额差异小于 1% 的门店 ${consistent}/${day.length}，一致率 ${day.length ? (consistent / day.length * 100).toFixed(2) : "0.00"}%，不足 80%`,
    ...details,
  ]);
  return { consistent, total: day.length };
}

async function parseWorkbook(file: File) {
  const XLSX = await import("xlsx");
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array", cellDates: true });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  return XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: null }) as unknown[][];
}

function displayDateFrom(rawDate: string) {
  const matched = rawDate.match(/(?:\d{4}-)?(\d{1,2})[-月](\d{1,2})/);
  if (matched) return `${Number(matched[1])}月${Number(matched[2])}日`;
  return rawDate;
}

const amountFormatter = new Intl.NumberFormat("zh-CN", { useGrouping: false, maximumFractionDigits: 2 });
const formatAmount = (value: number) => value === 0
  ? ""
  : amountFormatter.format(value);

const formatLogAmount = (value: number) => new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 }).format(value);

function getAbnormalThreshold(store: Store, key: AbnormalMetric) {
  if (key === "其它外卖" && store.storeName === "阳西溪头店") return 5000;
  return abnormalThresholds[key];
}

function getAbnormalItems(store: Store) {
  return (Object.entries(abnormalThresholds) as [AbnormalMetric, number][])
    .map(([key]) => [key, getAbnormalThreshold(store, key)] as const)
    .filter(([key, threshold]) => (key === "营业额" ? store.total : store.metrics[key]) > threshold)
    .map(([key, threshold]) => ({
      key,
      label: abnormalMetricLabels[key],
      value: key === "营业额" ? store.total : store.metrics[key],
      threshold,
    }));
}

function isAbnormalCell(store: Store, column: number) {
  if (column === 3) return store.total > getAbnormalThreshold(store, "营业额");
  const metric = metricKeys[column - 4];
  return Boolean(metric && metric in abnormalThresholds && store.metrics[metric] > getAbnormalThreshold(store, metric as AbnormalMetric));
}

function calculateTotals(stores: Store[]) {
  const totals = emptyMetrics();
  stores.forEach((store) => metricKeys.forEach((key) => { totals[key] += store.metrics[key]; }));
  return totals;
}

function getColumnTexts(stores: Store[], totals: Metrics) {
  return [
    ["选择区", ...stores.map((store) => store.region)],
    ["门店", "合计", ...stores.map((store) => store.storeName)],
    ["营业额", formatAmount(calcTotal(totals)), ...stores.map((store) => formatAmount(store.total))],
    ...metricKeys.map((key) => [key, formatAmount(totals[key]), ...stores.map((store) => formatAmount(store.metrics[key]))]),
  ];
}

function excelTextUnits(text: string) {
  return Array.from(text).reduce((sum, character) => sum + (/[^\x00-\xff]/.test(character) ? 2 : 1), 0);
}

async function createOutput(stores: Store[], displayDate: string, filename: string) {
  const ExcelJS = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "营业额统计网页版";
  const sheet = workbook.addWorksheet("营业额统计", { views: [{ showGridLines: false }] });
  const headers = ["选择区", "门店", "营业额", ...metricKeys];
  const outputColumnCount = headers.length;
  const yellow = "FFFFFF00";
  const alertRed = "FFE53935";
  const black = "FF000000";
  const white = "FFFFFFFF";
  const border = {
    top: { style: "medium" as const, color: { argb: white } },
    left: { style: "medium" as const, color: { argb: white } },
    bottom: { style: "medium" as const, color: { argb: white } },
    right: { style: "medium" as const, color: { argb: white } },
  };
  const styleRow = (rowNumber: number, fill: string, bold = false) => {
    for (let column = 1; column <= outputColumnCount; column += 1) {
      const cell = sheet.getCell(rowNumber, column);
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
      cell.font = { name: "微软雅黑", size: 12, bold, color: { argb: black } };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = border;
    }
  };

  sheet.mergeCells(1, 1, 1, outputColumnCount);
  sheet.getCell("A1").value = `${displayDate}营业额统计`;
  styleRow(1, yellow, true);
  sheet.getCell("A1").font = { name: "微软雅黑", size: 16, bold: true, color: { argb: black } };
  sheet.getRow(1).height = 30;
  sheet.addRow(headers);
  styleRow(2, yellow, true);
  sheet.getRow(2).height = 25;

  const grouped = new Map<string, Store[]>();
  stores.forEach((store) => grouped.set(store.region, [...(grouped.get(store.region) ?? []), store]));
  grouped.forEach((items) => items.sort((a, b) => b.total - a.total));
  const regions = [...regionOrder.filter((region) => grouped.has(region)), ...[...grouped.keys()].filter((region) => !regionOrder.includes(region))];
  let currentRow = 3;
  regions.forEach((region, regionIndex) => {
    const items = grouped.get(region) ?? [];
    const start = currentRow;
    items.forEach((store) => {
      sheet.addRow([store.region, store.storeName, store.total, ...metricKeys.map((key) => store.metrics[key] || null)]);
      const baseFill = regionIndex % 2 === 0 ? "FFFCE4D6" : "FFE2F0D9";
      for (let column = 1; column <= outputColumnCount; column += 1) {
        const cell = sheet.getCell(currentRow, column);
        const abnormal = isAbnormalCell(store, column);
        const fill = abnormal ? alertRed : store.total < 2000 && column >= 2 ? yellow : baseFill;
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
        cell.font = { name: "微软雅黑", size: 12, bold: column === 1 || abnormal, color: { argb: abnormal ? white : black } };
        cell.alignment = { horizontal: column === 2 ? "left" : "center", vertical: "middle" };
        cell.border = border;
        if (column >= 3) cell.numFmt = "0.00";
      }
      sheet.getRow(currentRow).height = 18;
      currentRow += 1;
    });
    if (currentRow - 1 > start) sheet.mergeCells(start, 1, currentRow - 1, 1);
  });

  const dataEnd = currentRow - 1;
  const totalRow = sheet.addRow([null, "合计"]);
  for (let column = 3; column <= outputColumnCount; column += 1) {
    const letter = sheet.getColumn(column).letter;
    totalRow.getCell(column).value = { formula: `SUM(${letter}3:${letter}${dataEnd})` };
    totalRow.getCell(column).numFmt = "0.00";
  }
  styleRow(currentRow, yellow, true);
  sheet.getRow(currentRow).height = 25;
  currentRow += 1;

  [
    "标黄门店表示统计当日,营业额低于2000餐厅,便于关注！",
    "标红单元格表示该项金额超过异常阈值,请及时核对！",
    "制表数据来自收银记录与店长钉钉上报,仅供参考,实收数据请以财务报表为准！",
  ].forEach((note) => {
    sheet.addRow([note]);
    sheet.mergeCells(currentRow, 1, currentRow, outputColumnCount);
    styleRow(currentRow, yellow, true);
    sheet.getRow(currentRow).height = 25;
    currentRow += 1;
  });

  const totals = calculateTotals(stores);
  const columnTexts = getColumnTexts(stores, totals);
  const minimumWidths = [8, 12, 12, 10, 12, 10, 12, 12, 12, 12, 12, 12, 10, 12, 10];
  columnTexts.forEach((texts, index) => {
    const contentWidth = Math.max(...texts.map(excelTextUnits)) + 2;
    sheet.getColumn(index + 1).width = Math.max(minimumWidths[index], contentWidth);
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function pngCrc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function setPngDpi(blob: Blob, dpi: number) {
  const png = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (png.length < 33 || !signature.every((byte, index) => png[index] === byte)) return blob;

  const pixelsPerMeter = Math.round(dpi / 0.0254);
  const physicalChunk = new Uint8Array(21);
  const physicalView = new DataView(physicalChunk.buffer);
  physicalView.setUint32(0, 9);
  physicalChunk.set([112, 72, 89, 115], 4); // pHYs
  physicalView.setUint32(8, pixelsPerMeter);
  physicalView.setUint32(12, pixelsPerMeter);
  physicalChunk[16] = 1;
  physicalView.setUint32(17, pngCrc32(physicalChunk.subarray(4, 17)));

  const chunks: Uint8Array[] = [png.slice(0, 8)];
  let offset = 8;
  let inserted = false;
  while (offset + 12 <= png.length) {
    const length = view.getUint32(offset);
    const end = offset + length + 12;
    if (end > png.length) return blob;
    const type = String.fromCharCode(...png.subarray(offset + 4, offset + 8));
    if (type !== "pHYs") chunks.push(png.slice(offset, end));
    if (type === "IHDR" && !inserted) {
      chunks.push(physicalChunk);
      inserted = true;
    }
    offset = end;
  }
  if (!inserted) return blob;

  const outputLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const output = new Uint8Array(outputLength);
  let outputOffset = 0;
  chunks.forEach((chunk) => {
    output.set(chunk, outputOffset);
    outputOffset += chunk.length;
  });
  return new Blob([output], { type: "image/png" });
}

function isAppleMobileDevice() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function createHighResImage(stores: Store[], displayDate: string) {
  const grouped = new Map<string, Store[]>();
  stores.forEach((store) => grouped.set(store.region, [...(grouped.get(store.region) ?? []), store]));
  grouped.forEach((items) => items.sort((a, b) => b.total - a.total));
  const regions = [...regionOrder.filter((region) => grouped.has(region)), ...[...grouped.keys()].filter((region) => !regionOrder.includes(region))];

  // iOS 对超大 Canvas/Blob 的读取不稳定，使用不超过 4096px 的安全尺寸。
  const appleMobile = isAppleMobileDevice();
  const canvasWidth = appleMobile ? 2048 : 2698;
  const canvasHeight = appleMobile ? 4096 : 6418;
  const outputDpi = 600;
  const grid = 4;
  const titleHeight = 80;
  const headerHeight = 60;
  const totalHeight = 60;
  const noteHeight = 60;
  const noteCount = 3;
  const fontFamily = '"Microsoft YaHei", "微软雅黑", "PingFang SC", sans-serif';
  const totals = calculateTotals(stores);
  const columnTexts = getColumnTexts(stores, totals);
  const canvas = document.createElement("canvas");
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("当前浏览器无法生成图片");

  const sectionGaps = grid * (noteCount + 3);
  const rowGaps = grid * Math.max(stores.length - 1, 0);
  const rowPixels = canvasHeight
    - titleHeight
    - headerHeight
    - totalHeight
    - noteHeight * noteCount
    - sectionGaps
    - rowGaps;
  if (rowPixels < stores.length * 16) throw new Error("门店数量过多，无法在参考图尺寸内清晰排版");
  const baseRowHeight = Math.floor(rowPixels / Math.max(stores.length, 1));
  const extraRowPixels = rowPixels - baseRowHeight * stores.length;
  const rowHeights = stores.map((_, index) => baseRowHeight + (index < extraRowPixels ? 1 : 0));
  const shortestRow = rowHeights.length ? Math.min(...rowHeights) : baseRowHeight;
  const bodyFontPx = Math.max(22, Math.min(32, shortestRow - 8));
  const titleFontPx = 42;

  // 先按最长内容测量列宽，再等比铺满固定宽度，所有列线都落在整数像素上。
  context.font = `700 ${bodyFontPx}px ${fontFamily}`;
  const minimumWidths = [88, 282, 146, 130, 146, 114, 130, 130, 130, 130, 130, 130, 112, 130, 112];
  const desiredWidths = columnTexts.map((texts, index) => {
    const measured = Math.max(...texts.map((text) => context.measureText(text).width));
    return Math.max(minimumWidths[index], Math.ceil(measured + 28));
  });
  const availableWidth = canvasWidth - grid * (desiredWidths.length - 1);
  const widthScale = availableWidth / desiredWidths.reduce((sum, width) => sum + width, 0);
  const widths = desiredWidths.map((width) => Math.floor(width * widthScale));
  widths[widths.length - 1] += availableWidth - widths.reduce((sum, width) => sum + width, 0);
  context.imageSmoothingEnabled = false;
  context.fillStyle = "#FFFFFF";
  context.fillRect(0, 0, canvasWidth, canvasHeight);

  const starts: number[] = [];
  widths.reduce((x, width) => {
    starts.push(x);
    return x + width + grid;
  }, 0);
  const headers = ["选择区", "门店", "营业额", ...metricKeys];

  const setFittedFont = (text: string, maxWidth: number, preferredPx: number, bold: boolean) => {
    let fontPx = preferredPx;
    context.font = `${bold ? "700" : "400"} ${fontPx}px ${fontFamily}`;
    while (fontPx > 18 && context.measureText(text).width > maxWidth) {
      fontPx -= 1;
      context.font = `${bold ? "700" : "400"} ${fontPx}px ${fontFamily}`;
    }
    return fontPx;
  };

  const glyphCenteredBaseline = (text: string, y: number, height: number, fontPx: number) => {
    const metrics = context.measureText(text);
    const ascent = metrics.actualBoundingBoxAscent || fontPx * 0.78;
    const descent = metrics.actualBoundingBoxDescent || fontPx * 0.22;
    return Math.round(y + height / 2 + (ascent - descent) / 2);
  };

  const drawCell = (
    column: number,
    y: number,
    height: number,
    text: string,
    options: { fill: string; bold?: boolean; align?: "left" | "center"; fontPx?: number; color?: string },
  ) => {
    const x = starts[column];
    const width = widths[column];
    context.fillStyle = options.fill;
    context.fillRect(x, y, width, height);
    context.fillStyle = options.color ?? "#000000";
    const padding = 12;
    const fontPx = setFittedFont(text, width - padding * 2, Math.min(options.fontPx ?? bodyFontPx, height - 8), Boolean(options.bold));
    context.textBaseline = "alphabetic";
    context.textAlign = options.align ?? "center";
    context.save();
    context.beginPath();
    context.rect(x, y, width, height);
    context.clip();
    context.fillText(
      text,
      options.align === "left" ? x + padding : Math.round(x + width / 2),
      glyphCenteredBaseline(text, y, height, fontPx),
    );
    context.restore();
  };

  let y = 0;
  context.fillStyle = "#FFFF00";
  context.fillRect(0, y, canvasWidth, titleHeight);
  context.fillStyle = "#000000";
  context.font = `700 ${titleFontPx}px ${fontFamily}`;
  context.textAlign = "center";
  context.textBaseline = "alphabetic";
  const title = `${displayDate}营业额统计`;
  context.fillText(title, canvasWidth / 2, glyphCenteredBaseline(title, y, titleHeight, titleFontPx));
  y += titleHeight + grid;

  headers.forEach((header, column) => drawCell(column, y, headerHeight, header, { fill: "#FFFF00", bold: true }));
  y += headerHeight + grid;

  let rowIndex = 0;
  regions.forEach((region, regionIndex) => {
    const items = grouped.get(region) ?? [];
    const baseFill = regionIndex % 2 === 0 ? "#FCE4D6" : "#E2F0D9";
    const regionY = y;
    let regionHeight = 0;
    items.forEach((store, itemIndex) => {
      const rowHeight = rowHeights[rowIndex] ?? baseRowHeight;
      const lowRevenueFill = store.total < 2000 ? "#FFFF00" : baseFill;
      drawCell(1, y, rowHeight, store.storeName, { fill: lowRevenueFill, align: "left" });
      drawCell(2, y, rowHeight, formatAmount(store.total), {
        fill: store.total > abnormalThresholds.营业额 ? "#E53935" : lowRevenueFill,
        bold: store.total > abnormalThresholds.营业额,
        color: store.total > abnormalThresholds.营业额 ? "#FFFFFF" : undefined,
      });
      metricKeys.forEach((key, index) => {
        const threshold = key in abnormalThresholds ? getAbnormalThreshold(store, key as AbnormalMetric) : null;
        const abnormal = threshold !== null && store.metrics[key] > threshold;
        drawCell(index + 3, y, rowHeight, formatAmount(store.metrics[key]), {
          fill: abnormal ? "#E53935" : lowRevenueFill,
          bold: abnormal,
          color: abnormal ? "#FFFFFF" : undefined,
        });
      });
      regionHeight += rowHeight;
      if (itemIndex < items.length - 1) regionHeight += grid;
      rowIndex += 1;
      if (rowIndex < stores.length) {
        y += rowHeight + grid;
      } else {
        y += rowHeight;
      }
    });
    drawCell(0, regionY, Math.max(baseRowHeight, regionHeight), region, { fill: baseFill, bold: true });
  });

  y += grid;

  drawCell(0, y, totalHeight, "", { fill: "#FFFF00", bold: true });
  drawCell(1, y, totalHeight, "合计", { fill: "#FFFF00", bold: true });
  drawCell(2, y, totalHeight, formatAmount(calcTotal(totals)), { fill: "#FFFF00", bold: true });
  metricKeys.forEach((key, index) => drawCell(index + 3, y, totalHeight, formatAmount(totals[key]), { fill: "#FFFF00", bold: true }));
  y += totalHeight + grid;

  [
    "标黄门店表示统计当日,营业额低于2000餐厅,便于关注！",
    "标红单元格表示该项金额超过异常阈值,请及时核对！",
    "制表数据来自收银记录与店长钉钉上报,仅供参考,实收数据请以财务报表为准！",
  ].forEach((note, index) => {
    context.fillStyle = "#FFFF00";
    context.fillRect(0, y, canvasWidth, noteHeight);
    context.fillStyle = "#000000";
    const noteFontPx = setFittedFont(note, canvasWidth - 40, bodyFontPx, true);
    context.textAlign = "center";
    context.textBaseline = "alphabetic";
    context.fillText(note, canvasWidth / 2, glyphCenteredBaseline(note, y, noteHeight, noteFontPx));
    y += noteHeight + (index < noteCount - 1 ? grid : 0);
  });

  const canvasBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => result ? resolve(result) : reject(new Error("高清图片生成失败")), "image/png", 1);
  });
  canvas.width = 1;
  canvas.height = 1;

  let blob = canvasBlob;
  let dpi: number | null = null;
  if (!appleMobile) {
    try {
      blob = await setPngDpi(canvasBlob, outputDpi);
      dpi = outputDpi;
    } catch {
      // DPI 只是打印元数据；写入失败时仍保留完整 PNG，不让整个流程失败。
    }
  }
  return { blob, width: canvasWidth, height: canvasHeight, dpi };
}

function StoreLookup({ rows }: { rows: StoreComparison[] }) {
  const [index, setIndex] = useState("");
  const [query, setQuery] = useState("");
  const normalize = (name: string) => name.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
  const keyword = normalize(query);
  const matches = keyword ? rows.map(({ result }, i) => ({ result, i })).filter(({ result }) => {
    const name = normalize(result.storeName);
    const shortName = name.replace(/\([^()]*\)/g, "").replace(/店$/, "") + "店";
    return name.includes(keyword) || shortName.includes(keyword);
  }) : [];
  const selected = keyword && matches.length === 1 ? String(matches[0].i) : index;
  const entry = selected === "" ? undefined : rows[Number(selected)];
  const sources = entry ? [entry.daily, ...(entry.cashier.length ? entry.cashier : [null]), entry.result] : [];
  const amount = (n: number) => n.toLocaleString("zh-CN", { maximumFractionDigits: 6 });
  return (
    <details className="store-lookup">
      <summary>门店核对</summary>
      <label htmlFor="lookup-search">搜索门店</label>
      <input id="lookup-search" type="search" placeholder="输入门店名称" autoComplete="off" value={query}
        onChange={event => { setQuery(event.target.value); setIndex(""); }} />
      {keyword ? <>
        <p role="status" className="lookup-message">{matches.length ? `找到 ${matches.length} 家门店` : "没有找到门店，试试更短的店名"}</p>
        {matches.length > 1 && <div className="lookup-matches">
          {matches.map(({ result, i }) => <button type="button" key={i} aria-pressed={String(i) === selected}
            onClick={() => setIndex(String(i))}>{result.region} · {result.storeName}</button>)}
        </div>}
        {entry && <strong className="lookup-name">{entry.result.region} · {entry.result.storeName}</strong>}
      </> : <>
      <label htmlFor="lookup-store">选择门店</label>
      <select id="lookup-store" value={index} onChange={event => setIndex(event.target.value)}>
        <option value="">请选择门店</option>
        {rows.map(({ result }, i) => <option key={i} value={i}>{result.region} · {result.storeName}</option>)}
      </select>
      </>}
      {entry?.cashier.map((s, i) => <div className="lookup-note" key={i}>
        {s.reportedTotal && <p>收银填报总额{entry.cashier.length > 1 ? `（记录 ${i + 1}）` : ""}　{s.reportedTotal} 元</p>}
        {s.invalidAmounts?.map((line, j) => <p key={j}>{line}</p>)}
      </div>)}
      {entry && <div className="lookup-scroll">
        <table aria-label={entry.result.storeName + "金额核对"}>
          <thead><tr><th scope="col">项目（元）</th><th scope="col">日流水</th>
            {entry.cashier.length > 1 ? entry.cashier.map((_, i) => <th key={i} scope="col">收银 {i + 1}</th>) : <th scope="col">收银</th>}
            <th scope="col">统计表</th></tr></thead>
          <tbody>{metricKeys.map(key => <tr key={key} className={entry.cashier.some(s => s.metrics[key] !== entry.daily.metrics[key]) ? "diff" : undefined}>
            <th scope="row">{key}</th>{sources.map((s, i) => <td key={i}>{s ? amount(s.metrics[key]) : "—"}</td>)}
          </tr>)}</tbody>
          <tfoot><tr><th scope="row">分项合计</th>{sources.map((s, i) => <td key={i}>{s ? amount(s.total) : "—"}</td>)}</tr></tfoot>
        </table>
      </div>}
    </details>
  );
}

function FilePicker({ label, file, onChange }: { label: string; file: File | null; onChange: (file: File | null) => void }) {
  const id = `file-${label}`;
  const shortLabel = label === "钉钉记录" ? "钉" : "流";
  return (
    <label className={`file-card ${file ? "has-file" : ""}`} htmlFor={id}>
      <input id={id} type="file" accept=".xlsx,.xls,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.files?.[0] ?? null)} />
      <span className="file-icon" aria-hidden="true">{shortLabel}</span>
      <span className="file-copy">
        <strong>{label}</strong>
        {file && <small>{file.name}</small>}
      </span>
      <span className="file-action">{file ? "更换" : "选择"}</span>
    </label>
  );
}

export function RevenueTool() {
  const [heading, setHeading] = useState("");
  useEffect(() => {
    try { setHeading(localStorage.getItem("revenue-heading") || ""); } catch {}
    const update = (event: Event) => setHeading((event as CustomEvent<string>).detail);
    document.addEventListener("revenue-title", update);
    return () => document.removeEventListener("revenue-title", update);
  }, []);
  const [dingdingFile, setDingdingFile] = useState<File | null>(null);
  const [dailyFile, setDailyFile] = useState<File | null>(null);
  const [dateText, setDateText] = useState("");
  const [logs, setLogs] = useState<string[]>([]);
  const [outputMode, setOutputMode] = useState<OutputMode>("excel");
  const [working, setWorking] = useState(false);
  const [completed, setCompleted] = useState<{ rows: StoreComparison[]; regions: number } | null>(null);
  const [imageResult, setImageResult] = useState<ImageResult | null>(null);
  const cashierDateRequest = useRef(0);
  const cashierRecords = useRef<Promise<Store[]> | null>(null);
  const manualDateEdits = useRef(0);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const reviewResolver = useRef<((confirmed: boolean) => void) | null>(null);
  const running = useRef(false);
  const [review, setReview] = useState<{ title: string; lines: string[]; error: boolean } | null>(null);
  useEffect(() => {
    if (review) dialogRef.current?.showModal();
  }, [review]);
  const finishReview = (confirmed: boolean) => {
    dialogRef.current?.close();
    setReview(null);
    reviewResolver.current?.(confirmed);
    reviewResolver.current = null;
  };
  const requestReview = (title: string, lines: string[], error = false) => new Promise<boolean>((resolve) => {
    reviewResolver.current = resolve;
    setReview({ title, lines, error });
  });
  const ready = Boolean(dingdingFile && dailyFile && !working);
  useEffect(() => () => {
    if (imageResult) URL.revokeObjectURL(imageResult.url);
  }, [imageResult]);
  const clearResults = () => {
    setImageResult(null);
    setCompleted(null);
    setLogs([]);
  };

  const handleDingdingFileChange = (file: File | null) => {
    clearResults();
    const requestId = ++cashierDateRequest.current;
    setDingdingFile(file);
    cashierRecords.current = file ? parseWorkbook(file).then(readDingding) : null;
    if (!file) {
      setDateText("");
      return;
    }

    setDateText(extractDateFromCashierFilename(file.name));
    const editVersion = manualDateEdits.current;
    void (async () => {
      try {
        const cashierDate = (await cashierRecords.current)?.find((store) => store.dateStr)?.dateStr;
        if (cashierDate && requestId === cashierDateRequest.current && editVersion === manualDateEdits.current) {
          setDateText(cashierDate);
        }
      } catch {
        // 文件名日期仍可作为默认值；正式生成时会显示完整的读取错误。
      }
    })();
  };

  const handleDateTextChange = (event: ChangeEvent<HTMLInputElement>) => {
    clearResults();
    manualDateEdits.current += 1;
    setDateText(event.target.value);
  };

  const run = async () => {
    if (!dingdingFile || !dailyFile || running.current) return;
    running.current = true;
    setWorking(true);
    setCompleted(null);
    setImageResult(null);
    const nextLogs: string[] = [];
    const addLog = (message: string) => {
      nextLogs.push(message);
      setLogs([...nextLogs]);
    };
    try {
      addLog("[1/4] 正在读取钉钉记录…");
      const dingding = await (cashierRecords.current ?? parseWorkbook(dingdingFile).then(readDingding));
      addLog(`      已识别 ${dingding.length} 家门店`);
      addLog("[2/4] 正在读取日流水…");
      const dailyRows = await parseWorkbook(dailyFile);
      const reviewLines = inspectDailyHeaders(dailyRows);
      const daily = readDaily(dailyRows);
      addLog(`      已识别 ${daily.length} 家门店`);
      validateSourceData(dingding, daily);
      addLog("[3/4] 正在匹配、去重和补充数据…");
      const { merged, comparisons, extras, duplicateGroups } = mergeStores(dingding, daily);
      if (duplicateGroups) addLog(`      钉钉发现 ${duplicateGroups} 组重复门店，已自动去重`);
      if (extras.length) addLog(`      ${extras.length} 家门店仅存在于钉钉，未写入统计表`);
      const abnormalStores = merged
        .map((store) => ({ store, items: getAbnormalItems(store) }))
        .filter(({ items }) => items.length > 0);
      if (abnormalStores.length) {
        const abnormalCount = abnormalStores.reduce((sum, item) => sum + item.items.length, 0);
        addLog(`[异常提醒] 发现 ${abnormalStores.length} 家门店、${abnormalCount} 项金额超过阈值`);
        abnormalStores.forEach(({ store, items }) => {
          addLog(`[异常提醒] ${store.storeName}：${items.map((item) => `${item.label} ${formatLogAmount(item.value)}（阈值 ${formatLogAmount(item.threshold)}）`).join("；")}`);
        });
      } else {
        addLog("      异常检查通过，未发现超阈值项目");
      }
      if (reviewLines.length) {
        addLog("[待确认] 日流水第一行表头有名称变化或缺列，确认前不会生成或下载文件");
        reviewLines.forEach((line) => addLog(line));
        if (!await requestReview("日流水第一行表头有变化", reviewLines)) {
          addLog("已取消：未生成图片或 Excel，请核对文件后重新处理。");
          return;
        }
        addLog("已确认本次明细，继续生成；营业额按最终各项金额重算。");
      }
      const firstDate = dateText.trim() || dingding.find((store) => store.dateStr)?.dateStr || `${new Date().getMonth() + 1}月${new Date().getDate()}日`;
      const displayDate = displayDateFrom(firstDate);
      const safeDate = firstDate.replace(/[\\/:*?"<>|]/g, "-");
      addLog("[4/4] 正在生成统计结果…");
      if (outputMode === "image" || outputMode === "both") {
        const image = await createHighResImage(merged, displayDate);
        setImageResult({
          url: URL.createObjectURL(image.blob),
          filename: `${safeDate} 营业额统计高清图.png`,
          width: image.width,
          height: image.height,
          dpi: image.dpi,
          blob: image.blob,
        });
        addLog("      高清长图已生成，请点击保存图片");
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
      if (outputMode === "excel" || outputMode === "both") {
        await createOutput(merged, displayDate, `${safeDate} 统计表.xlsx`);
        addLog("      Excel 统计表已下载");
      }
      const regionCount = new Set(merged.map((store) => store.region)).size;
      addLog(`完成！共 ${merged.length} 家门店，${regionCount} 个区域`);
      setCompleted({ rows: comparisons, regions: regionCount });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      addLog(`处理失败：${message}`);
      if (error instanceof DataValidationError) {
        error.details.forEach((detail) => addLog(`[数据问题] ${detail}`));
        await requestReview("表格数据有问题 请检查", error.details, true);
      } else {
        await requestReview("无法生成统计结果", [message], true);
      }
    } finally {
      running.current = false;
      setWorking(false);
    }
  };

  const saveImage = async () => {
    if (!imageResult) return;
    if (!isAppleMobileDevice()) {
      downloadBlob(imageResult.blob, imageResult.filename);
      return;
    }
    const file = new File([imageResult.blob], imageResult.filename, { type: "image/png" });
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: imageResult.filename });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    downloadBlob(imageResult.blob, imageResult.filename);
  };

  return (
    <main className="app-shell">
      <dialog ref={dialogRef} className="review-dialog" aria-labelledby="review-title" onCancel={(event) => { event.preventDefault(); finishReview(false); }}>
        {review && <>
          <h2 id="review-title">{review.title}</h2>
          <p>{review.error ? "请检查并重新选择文件。" : "与已确认的日流水表头相比，发现以下名称变化或缺列。请核对后决定是否继续生成。"}</p>
          <div className="review-details"><ol>{review.lines.map((line, index) => <li key={index}>{line}</li>)}</ol></div>
          <div className="review-actions">
            <button type="button" autoFocus onClick={() => finishReview(false)}>{review.error ? "知道了" : "取消，返回检查"}</button>
            {!review.error && <button type="button" onClick={() => finishReview(true)}>确认并生成</button>}
          </div>
        </>}
      </dialog>
      <div className="ambient ambient-one" aria-hidden="true" />
      <div className="ambient ambient-two" aria-hidden="true" />
      <div className="ambient ambient-three" aria-hidden="true" />

      <header className="hero">
        <div className="hero-bar">
          <div className="hero-signature" aria-label="X-ME 晴"><strong>X-ME</strong><span aria-hidden="true">|</span><strong>晴</strong></div>
        </div>

        <div className="hero-copy">
          <h1>{heading || <>两份流水 <span className="headline-divider" aria-hidden="true">|</span> <span className="headline-accent">一键合并</span></>}</h1>
        </div>
      </header>

      <section className="tool-panel">
        <div className="panel-shine" aria-hidden="true" />
        <div className="step-heading">
          <div><h2>选择数据文件</h2></div>
          <div className={`panel-status ${ready ? "ready" : ""}`} role="status"><i aria-hidden="true" />{working ? "处理中" : ready ? "可以生成" : `已选 ${Number(!!dingdingFile) + Number(!!dailyFile)}/2`}</div>
        </div>
        <fieldset disabled={working} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <div className="file-grid">
          <FilePicker label="钉钉记录" file={dingdingFile} onChange={handleDingdingFileChange} />
          <FilePicker label="日流水表" file={dailyFile} onChange={file => { clearResults(); setDailyFile(file); }} />
        </div>

        <div className="date-field">
          <label htmlFor="stat-date">统计日期</label>
          <input id="stat-date" value={dateText} onChange={handleDateTextChange} autoComplete="off" />
        </div>

        <fieldset className="output-field">
          <legend>输出格式</legend>
          <div className="output-options">
            {([
              ["excel", "Excel 表格"],
              ["image", "高清图片"],
              ["both", "两者都要"],
            ] as const).map(([value, title]) => (
              <label key={value} className={outputMode === value ? "selected" : ""}>
                <input type="radio" name="output-mode" value={value} checked={outputMode === value} onChange={() => { clearResults(); setOutputMode(value); }} />
                <span><strong>{title}</strong></span>
                <i aria-hidden="true" />
              </label>
            ))}
          </div>
        </fieldset>

        </fieldset>

        <button className="generate-button" disabled={!ready} onClick={run}>
          {working
            ? <><span className="spinner" />正在生成统计结果…</>
            : outputMode === "excel" ? "生成并下载 Excel" : outputMode === "image" ? "生成高清图片" : "生成 Excel 和高清图片"}
        </button>

        {completed && <div className="success-banner" role="status"><span aria-hidden="true" /><div><strong>统计结果已生成</strong><small>{completed.rows.length} 家门店 · {completed.regions} 个区域</small></div></div>}

        {imageResult && (
          <div className="image-result">
            <div className="image-result-heading"><div><strong>高清长图预览</strong><small>{imageResult.width} × {imageResult.height}{imageResult.dpi ? ` · ${imageResult.dpi} DPI` : " · iPhone 兼容尺寸"} · PNG</small></div><span>已生成</span></div>
            <div className="image-preview"><img src={imageResult.url} alt={`${dateText || "当日"}营业额统计高清长图`} /></div>
            <button type="button" className="save-image-button" onClick={saveImage}>保存高清图片</button>
          </div>
        )}

        {completed && <StoreLookup rows={completed.rows} />}
        {logs.length > 0 && <div className="log-box" aria-live="polite">
          <div className="log-title"><span aria-hidden="true" />运行日志<small>实时处理状态</small></div>
          <pre>{logs.map((line, index) => <span className={`log-line ${line.startsWith("[异常提醒]") ? "alert" : ""}`} key={`${index}-${line}`}>{line}{index < logs.length - 1 ? "\n" : ""}</span>)}</pre>
        </div>}
      </section>

    </main>
  );
}

