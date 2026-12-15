"use client";

import * as React from "react";
import { useTriggerAction } from "@openuidev/react-lang";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ArrowUpDown, ArrowUpRight, BarChart3, Download, Table2 } from "lucide-react";

export interface DataColumn {
  key: string;
  label: string;
  type?: "string" | "number" | "status";
}

export interface DataWorkbenchProps {
  title: string;
  sourceName?: string;
  columns: DataColumn[];
  rows: Array<Record<string, string | number | boolean | null>>;
  chartMetric?: string;
  chartCategory?: string;
  insights?: string[];
}

export function DataWorkbench({
  title,
  sourceName = "dataset.csv",
  columns = [],
  rows = [],
  chartMetric: initialMetric,
  chartCategory: initialCategory,
  insights = [],
}: DataWorkbenchProps) {
  const triggerAction = useTriggerAction();
  const numericCols = React.useMemo(
    () =>
      columns.filter(
        (c) =>
          c.type === "number" ||
          rows.some((r) => typeof r[c.key] === "number"),
      ),
    [columns, rows],
  );
  const statusCol = React.useMemo(
    () => columns.find((c) => c.type === "status" || c.key === "status"),
    [columns],
  );

  const [view, setView] = React.useState<string>("table");
  const [query, setQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("all");
  const [sortKey, setSortKey] = React.useState<string>(
    initialMetric ?? numericCols[0]?.key ?? columns[0]?.key ?? "",
  );
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("desc");
  const [chartMetric, setChartMetric] = React.useState<string>(
    initialMetric ?? numericCols[0]?.key ?? "",
  );

  const categoryKey = initialCategory ?? columns[0]?.key ?? "";

  const statusValues = React.useMemo(() => {
    if (!statusCol) return [];
    const set = new Set<string>();
    for (const r of rows) {
      const v = r[statusCol.key];
      if (v !== null && v !== undefined && String(v).trim()) set.add(String(v));
    }
    return [...set];
  }, [rows, statusCol]);

  const processedRows = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = rows.filter((row) => {
      if (statusCol && statusFilter !== "all" && String(row[statusCol.key]) !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return Object.values(row).some((val) => String(val ?? "").toLowerCase().includes(q));
    });

    if (!sortKey) return filtered;
    return [...filtered].sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (typeof av === "number" && typeof bv === "number") {
        return sortDir === "asc" ? av - bv : bv - av;
      }
      return sortDir === "asc"
        ? String(av ?? "").localeCompare(String(bv ?? ""))
        : String(bv ?? "").localeCompare(String(av ?? ""));
    });
  }, [rows, query, statusCol, statusFilter, sortKey, sortDir]);

  const numericStats = React.useMemo(() => {
    return numericCols.map((col) => {
      const vals = processedRows
        .map((r) => Number(r[col.key]))
        .filter((n) => Number.isFinite(n))
        .sort((a, b) => a - b);
      const count = vals.length;
      const sum = vals.reduce((acc, v) => acc + v, 0);
      const mean = count ? sum / count : 0;
      const min = count ? vals[0]! : 0;
      const max = count ? vals[count - 1]! : 0;
      const p95 = count ? vals[Math.min(count - 1, Math.floor(count * 0.95))]! : 0;
      return { col, count, min, max, mean, p95 };
    });
  }, [numericCols, processedRows]);

  const maxChartVal = React.useMemo(() => {
    if (!chartMetric) return 1;
    return Math.max(
      1,
      ...processedRows.map((r) => Number(r[chartMetric]) || 0),
    );
  }, [processedRows, chartMetric]);

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const handleExportCsv = () => {
    const header = columns.map((c) => c.key).join(",");
    const body = processedRows
      .map((r) => columns.map((c) => JSON.stringify(r[c.key] ?? "")).join(","))
      .join("\n");
    const blob = new Blob([`${header}\n${body}\n`], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `filtered-${sourceName.replace(/\.[^.]+$/, "")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Card className="surface-raised border-0 ring-0" data-studio="DataWorkbench">
      <CardHeader className="border-b border-border/70 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary" className="gap-1 whitespace-nowrap font-mono text-[11px]">
                <Table2 className="size-3" />
                Data Workbench
              </Badge>
              <Badge variant="outline" className="whitespace-nowrap font-mono text-[11px]">
                {sourceName}
              </Badge>
              <Badge variant="outline" className="whitespace-nowrap font-mono text-[11px] tabular-nums">
                {processedRows.length} / {rows.length} rows
              </Badge>
            </div>
            <CardTitle className="text-base">{title}</CardTitle>
            <CardDescription className="text-xs">
              Interactive sortable/filterable grid, live metric chart, and statistical column profiler.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              aria-label="Export filtered CSV"
              onClick={handleExportCsv}
            >
              <Download className="size-3.5" />
              Export CSV
            </Button>
            <Button
              size="sm"
              variant="secondary"
              aria-label="Ask Droid to investigate anomalies"
              onClick={() =>
                triggerAction(
                  `Investigate the top anomalies in ${sourceName} (currently filtered to ${processedRows.length} rows, sorted by ${sortKey} ${sortDir}).`,
                )
              }
            >
              <ArrowUpRight className="size-3.5" />
              Analyze Anomalies
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 pt-4">
        {insights.length > 0 && (
          <div className="grid gap-2 sm:grid-cols-3">
            {insights.slice(0, 3).map((insight, idx) => (
              <div
                key={idx}
                className="rounded-lg border border-border/70 bg-muted/35 px-3 py-2 text-xs leading-relaxed"
              >
                {insight}
              </div>
            ))}
          </div>
        )}

        <Tabs value={view} onValueChange={(v) => setView(v ?? "table")} aria-label="Data view mode">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <TabsList>
              <TabsTrigger value="table">
                <Table2 className="size-3.5" />
                Table
              </TabsTrigger>
              <TabsTrigger value="chart">
                <BarChart3 className="size-3.5" />
                Chart
              </TabsTrigger>
              <TabsTrigger value="profile">Profile ({numericCols.length})</TabsTrigger>
            </TabsList>

            <div className="flex flex-wrap items-center gap-2">
              <Input
                aria-label="Filter rows"
                spellCheck={false}
                autoComplete="off"
                className="h-8 w-48 text-base md:text-xs"
                placeholder="Filter rows…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {statusCol && statusValues.length > 0 && (
                <Select
                  aria-label="Status filter"
                  value={statusFilter}
                  onValueChange={(v) => setStatusFilter(v ?? "all")}
                >
                  <SelectTrigger size="sm" className="w-32" aria-label="Status filter">
                    <SelectValue placeholder="All status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All status</SelectItem>
                    {statusValues.map((val) => (
                      <SelectItem key={val} value={val}>
                        {val}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>

          <TabsContent value="table" className="mt-0">
            <div className="overflow-x-auto rounded-lg border border-border/70">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-border bg-muted/50">
                  <tr>
                    {columns.map((col) => (
                      <th key={col.key} className="px-3 py-2 font-medium text-muted-foreground">
                        <button
                          type="button"
                          onClick={() => handleSort(col.key)}
                          className="inline-flex items-center gap-1 hover:text-foreground"
                        >
                          {col.label}
                          <ArrowUpDown className="size-3 opacity-60" />
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {processedRows.slice(0, 50).map((row, idx) => (
                    <tr key={idx} className="hover:bg-muted/35">
                      {columns.map((col) => {
                        const val = row[col.key];
                        if (col.type === "status" || col.key === "status") {
                          const s = String(val ?? "").toLowerCase();
                          const variant =
                            s === "critical" || s === "error"
                              ? "destructive"
                              : s === "degraded" || s === "warning"
                                ? "secondary"
                                : "outline";
                          return (
                            <td key={col.key} className="px-3 py-2">
                              <Badge variant={variant} className="font-mono text-[10px]">
                                {String(val ?? "")}
                              </Badge>
                            </td>
                          );
                        }
                        return (
                          <td
                            key={col.key}
                            className={`px-3 py-2 ${
                              col.type === "number" ? "font-mono tabular-nums" : ""
                            }`}
                          >
                            {val === null || val === undefined ? "—" : String(val)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  {processedRows.length === 0 && (
                    <tr>
                      <td
                        colSpan={Math.max(1, columns.length)}
                        className="px-3 py-6 text-center text-muted-foreground"
                      >
                        No rows match the current filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </TabsContent>

          <TabsContent value="chart" className="mt-0 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Metric comparison by {categoryKey}
              </span>
              {numericCols.length > 0 && (
                <Select
                  aria-label="Chart metric"
                  value={chartMetric}
                  onValueChange={(v) => setChartMetric(v ?? numericCols[0]?.key ?? "")}
                >
                  <SelectTrigger size="sm" className="w-40" aria-label="Chart metric">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {numericCols.map((c) => (
                      <SelectItem key={c.key} value={c.key}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            <div className="space-y-2 rounded-lg border border-border/70 bg-muted/20 p-3">
              {processedRows.slice(0, 14).map((row, idx) => {
                const rawVal = Number(row[chartMetric]) || 0;
                const widthPct = Math.max(2, Math.round((rawVal / maxChartVal) * 100));
                const status = String(row.status ?? "").toLowerCase();
                const barTone =
                  status === "critical"
                    ? "bg-rose-500"
                    : status === "degraded" || status === "warning"
                      ? "bg-amber-500"
                      : "bg-foreground/75";
                const rowLabel = row.region
                  ? `${String(row[categoryKey] ?? "")} (${String(row.region)})`
                  : String(row[categoryKey] ?? `Row ${idx + 1}`);

                return (
                  <div key={idx} className="grid grid-cols-[180px_minmax(0,1fr)_64px] items-center gap-3">
                    <span className="truncate font-mono text-[11px]">{rowLabel}</span>
                    <div className="h-4 overflow-hidden rounded bg-muted">
                      <div
                        className={`h-full w-full origin-left rounded transition-transform duration-200 ease-out ${barTone}`}
                        style={{ transform: `scaleX(${widthPct / 100})` }}
                      />
                    </div>
                    <span className="text-right font-mono text-[11px] tabular-nums">
                      {rawVal.toLocaleString()}
                    </span>
                  </div>
                );
              })}
            </div>
          </TabsContent>

          <TabsContent value="profile" className="mt-0">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {numericStats.map((stat) => (
                <div
                  key={stat.col.key}
                  className="rounded-lg border border-border/70 bg-card p-3 space-y-1.5"
                >
                  <div className="font-mono text-xs font-semibold">{stat.col.label}</div>
                  <div className="grid grid-cols-2 gap-1 text-[11px] text-muted-foreground">
                    <span>Min: {stat.min.toFixed(1)}</span>
                    <span>Max: {stat.max.toFixed(1)}</span>
                    <span>Mean: {stat.mean.toFixed(1)}</span>
                    <span>P95: {stat.p95.toFixed(1)}</span>
                  </div>
                </div>
              ))}
            </div>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
