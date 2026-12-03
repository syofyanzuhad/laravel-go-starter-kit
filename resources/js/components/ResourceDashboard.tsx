import { useEffect, useState } from 'react';
import { usePage } from '@inertiajs/react';

export interface DetailedMetricsSnapshot {
    runtime: {
        framework: string;
        language: string;
        language_version: string;
        laravel_version: string;
        os: string;
        arch: string;
        cpu_cores: number;
        allocator: string;
        pid: number;
        uptime_sec: number;
    };
    request: {
        duration_ms: number;
        cpu_user_ms: number;
        cpu_sys_ms: number;
        cpu_total_ms: number;
    };
    memory: {
        rss_mb: number;
        heap_mb: number;
        peak_mb: number;
        gc_cycles: number;
    };
    process: {
        cpu_user_total_ms: number;
        cpu_sys_total_ms: number;
        concurrency_units: number;
        concurrency_label: string;
        voluntary_ctx_switches: number;
        involuntary_ctx_switches: number;
        minor_page_faults: number;
        major_page_faults: number;
    };
    database: {
        connected: boolean;
        driver: string;
        ping_ms: number;
        user_count: number;
        error?: string;
    };
    timestamp: string;
}

interface BenchmarkApiResult extends DetailedMetricsSnapshot {
    workload: {
        items: number;
        work: number;
        db_ok: boolean;
        db_ms: number;
        compute_ms: number;
        user_count: number;
        checksum: number;
    };
}

interface MultiRunSummary {
    runs: number;
    mode: 'sequential' | 'parallel';
    totalWallMs: number;
    throughputRps: number;
    clientMin: number;
    clientAvg: number;
    clientP50: number;
    clientP95: number;
    clientMax: number;
    serverAvg: number;
    dbAvg: number;
    computeAvg: number;
    cpuAvg: number;
    peakRssMb: number;
    checksum: number;
    latencies: number[];
}

interface NavStats {
    ttfbMs: number;
    domInteractiveMs: number;
    loadMs: number;
    transferKb: number;
}

function percentile(sorted: number[], p: number): number {
    if (sorted.length === 0) return 0;
    const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
    return sorted[idx];
}

export default function ResourceDashboard() {
    const page = usePage<{ metrics?: DetailedMetricsSnapshot }>();
    const [snapshot, setSnapshot] = useState<DetailedMetricsSnapshot | null>(page.props.metrics ?? null);
    const [headers, setHeaders] = useState<Record<string, string>>({});
    const [navStats, setNavStats] = useState<NavStats | null>(null);
    const [autoRefresh, setAutoRefresh] = useState(false);
    const [loading, setLoading] = useState(false);

    const [runs, setRuns] = useState(10);
    const [mode, setMode] = useState<'sequential' | 'parallel'>('sequential');
    const [items, setItems] = useState(200);
    const [work, setWork] = useState(5000);
    const [runningBench, setRunningBench] = useState(false);
    const [benchSummary, setBenchSummary] = useState<MultiRunSummary | null>(null);

    const fetchMetrics = async () => {
        setLoading(true);
        try {
            const res = await fetch('/metrics');
            if (res.ok) {
                const captured: Record<string, string> = {};
                ['server-timing', 'x-runtime-name', 'x-request-time-ms', 'x-memory-rss-mb', 'x-memory-heap-mb', 'x-cpu-time-ms'].forEach((k) => {
                    const v = res.headers.get(k);
                    if (v) captured[k] = v;
                });
                setHeaders(captured);
                setSnapshot((await res.json()) as DetailedMetricsSnapshot);
            }
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (typeof performance !== 'undefined') {
            const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
            if (nav) {
                setNavStats({
                    ttfbMs: Math.round((nav.responseStart - nav.requestStart) * 100) / 100,
                    domInteractiveMs: Math.round(nav.domInteractive * 100) / 100,
                    loadMs: Math.round((nav.loadEventEnd || nav.responseEnd) * 100) / 100,
                    transferKb: Math.round((nav.transferSize / 1024) * 100) / 100,
                });
            }
        }
        void fetchMetrics();
    }, []);

    useEffect(() => {
        if (!autoRefresh) return;
        const id = setInterval(() => void fetchMetrics(), 2000);
        return () => clearInterval(id);
    }, [autoRefresh]);

    const runMultiBenchmark = async () => {
        setRunningBench(true);
        const latencies: number[] = [];
        const results: BenchmarkApiResult[] = [];
        const wallStart = performance.now();

        try {
            const executeOne = async () => {
                const t0 = performance.now();
                const res = await fetch(`/api/benchmark?items=${items}&work=${work}`);
                const data = (await res.json()) as BenchmarkApiResult;
                latencies.push(performance.now() - t0);
                results.push(data);
            };

            if (mode === 'parallel') {
                await Promise.all(Array.from({ length: runs }, () => executeOne()));
            } else {
                for (let i = 0; i < runs; i++) {
                    await executeOne();
                }
            }

            const totalWallMs = performance.now() - wallStart;
            const sorted = [...latencies].sort((a, b) => a - b);
            const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

            setBenchSummary({
                runs,
                mode,
                totalWallMs,
                throughputRps: (runs / totalWallMs) * 1000,
                clientMin: sorted[0] ?? 0,
                clientAvg: avg(latencies),
                clientP50: percentile(sorted, 50),
                clientP95: percentile(sorted, 95),
                clientMax: sorted[sorted.length - 1] ?? 0,
                serverAvg: avg(results.map((r) => r.request.duration_ms)),
                dbAvg: avg(results.map((r) => r.workload.db_ms)),
                computeAvg: avg(results.map((r) => r.workload.compute_ms)),
                cpuAvg: avg(results.map((r) => r.request.cpu_total_ms)),
                peakRssMb: Math.max(...results.map((r) => r.memory.rss_mb)),
                checksum: results[0]?.workload.checksum ?? 0,
                latencies,
            });
            if (results.length > 0) {
                setSnapshot(results[results.length - 1]);
            }
        } finally {
            setRunningBench(false);
        }
    };

    if (!snapshot) return null;

    const maxLatency = benchSummary ? Math.max(...benchSummary.latencies, 1) : 1;

    return (
        <section className="mt-6 w-full max-w-[335px] space-y-4 lg:max-w-4xl">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#e3e3e0] bg-white px-5 py-3.5 shadow-xs">
                <div className="flex flex-wrap items-center gap-2.5 text-xs">
                    <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500"></span>
                    <span className="font-mono text-sm font-semibold text-[#1b1b18]">{snapshot.runtime.framework}</span>
                    <span className="rounded bg-[#f5f5f3] px-2 py-0.5 font-mono text-[#706f6c]">{snapshot.runtime.language} {snapshot.runtime.language_version}</span>
                    <span className="rounded bg-[#f5f5f3] px-2 py-0.5 font-mono text-[#706f6c]">{snapshot.runtime.os}/{snapshot.runtime.arch} · {snapshot.runtime.cpu_cores} cores</span>
                    <span className="font-mono text-[#706f6c]">PID {snapshot.runtime.pid} · up {snapshot.runtime.uptime_sec}s</span>
                </div>
                <div className="flex items-center gap-2 text-xs">
                    <label className="flex cursor-pointer items-center gap-1.5 text-[#706f6c]">
                        <input type="checkbox" checked={autoRefresh} onChange={(e) => setAutoRefresh(e.target.checked)} className="rounded" />
                        Auto (2s)
                    </label>
                    <button
                        type="button"
                        onClick={() => void fetchMetrics()}
                        disabled={loading}
                        className="rounded border border-[#e3e3e0] px-2.5 py-1 font-medium text-[#1b1b18] hover:bg-[#f5f5f3] disabled:opacity-50"
                    >
                        {loading ? '...' : 'Refresh'}
                    </button>
                    <a href="/metrics" target="_blank" className="rounded border border-[#e3e3e0] px-2.5 py-1 font-medium text-[#1b1b18] hover:bg-[#f5f5f3]">
                        JSON
                    </a>
                    <a href="/benchmark" className="rounded bg-[#1b1b18] px-2.5 py-1 font-medium text-white hover:bg-black">
                        Full Page
                    </a>
                </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-[#e3e3e0] bg-white p-4">
                    <div className="text-[11px] font-medium tracking-wide text-[#706f6c] uppercase">Server Execution</div>
                    <div className="mt-1 font-mono text-2xl font-semibold">{snapshot.request.duration_ms.toFixed(3)} ms</div>
                    <div className="mt-1 font-mono text-[11px] text-[#706f6c]">
                        CPU: {snapshot.request.cpu_total_ms.toFixed(3)} ms (u:{snapshot.request.cpu_user_ms.toFixed(2)} / s:{snapshot.request.cpu_sys_ms.toFixed(2)})
                    </div>
                </div>
                <div className="rounded-lg border border-[#e3e3e0] bg-white p-4">
                    <div className="text-[11px] font-medium tracking-wide text-[#706f6c] uppercase">Browser Navigation</div>
                    <div className="mt-1 font-mono text-2xl font-semibold">{navStats ? `${navStats.ttfbMs.toFixed(2)} ms` : '—'}</div>
                    <div className="mt-1 font-mono text-[11px] text-[#706f6c]">
                        {navStats ? `DOM: ${navStats.domInteractiveMs}ms · Load: ${navStats.loadMs}ms · ${navStats.transferKb}KB` : 'Measuring...'}
                    </div>
                </div>
                <div className="rounded-lg border border-[#e3e3e0] bg-white p-4">
                    <div className="text-[11px] font-medium tracking-wide text-[#706f6c] uppercase">Memory Footprint</div>
                    <div className="mt-1 font-mono text-2xl font-semibold">{snapshot.memory.rss_mb.toFixed(2)} MB</div>
                    <div className="mt-1 font-mono text-[11px] text-[#706f6c]">
                        Heap: {snapshot.memory.heap_mb.toFixed(2)}MB · {snapshot.runtime.allocator} · GC: {snapshot.memory.gc_cycles}
                    </div>
                </div>
                <div className="rounded-lg border border-[#e3e3e0] bg-white p-4">
                    <div className="text-[11px] font-medium tracking-wide text-[#706f6c] uppercase">Database ({snapshot.database.driver})</div>
                    <div className="mt-1 flex items-center gap-2 font-mono text-2xl font-semibold">
                        <span className={`inline-block h-2.5 w-2.5 rounded-full ${snapshot.database.connected ? 'bg-emerald-500' : 'bg-rose-500'}`}></span>
                        {snapshot.database.connected ? `${snapshot.database.ping_ms.toFixed(2)} ms` : 'Offline'}
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-[#706f6c]">
                        {snapshot.database.connected ? `users count: ${snapshot.database.user_count}` : snapshot.database.error ?? 'Connection failed'}
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <div className="rounded-lg border border-[#e3e3e0] bg-white p-4">
                    <div className="mb-2 text-xs font-semibold text-[#1b1b18]">OS &amp; Process Telemetry</div>
                    <div className="grid grid-cols-2 gap-y-1.5 font-mono text-[11px]">
                        <span className="text-[#706f6c]">Process CPU (User / Sys)</span>
                        <span className="text-right">{snapshot.process.cpu_user_total_ms.toFixed(2)} / {snapshot.process.cpu_sys_total_ms.toFixed(2)} ms</span>
                        <span className="text-[#706f6c]">{snapshot.process.concurrency_label}</span>
                        <span className="text-right">{snapshot.process.concurrency_units}</span>
                        <span className="text-[#706f6c]">Context Switches (Vol / Invol)</span>
                        <span className="text-right">{snapshot.process.voluntary_ctx_switches} / {snapshot.process.involuntary_ctx_switches}</span>
                        <span className="text-[#706f6c]">Page Faults (Minor / Major)</span>
                        <span className="text-right">{snapshot.process.minor_page_faults} / {snapshot.process.major_page_faults}</span>
                    </div>
                </div>
                <div className="rounded-lg border border-[#e3e3e0] bg-white p-4">
                    <div className="mb-2 text-xs font-semibold text-[#1b1b18]">HTTP Response Headers (/metrics)</div>
                    <div className="grid grid-cols-2 gap-y-1.5 font-mono text-[11px]">
                        {Object.keys(headers).length === 0 ? (
                            <span className="col-span-2 text-[#706f6c]">Click Refresh to inspect live headers...</span>
                        ) : (
                            Object.entries(headers).map(([k, v]) => (
                                <div key={k} className="contents">
                                    <span className="text-[#706f6c]">{k}</span>
                                    <span className="truncate text-right">{v}</span>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            </div>

            <div className="rounded-lg border border-[#e3e3e0] bg-white p-5">
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                        <div className="text-sm font-semibold text-[#1b1b18]">Inline Multi-Run Benchmark</div>
                        <div className="text-xs text-[#706f6c]">Standardized DB + CPU + JSON workload across all 3 frameworks</div>
                    </div>
                    <div className="flex flex-wrap items-end gap-2 text-xs">
                        <div>
                            <label className="mb-1 block text-[11px] text-[#706f6c]">Runs</label>
                            <select value={runs} onChange={(e) => setRuns(Number(e.target.value))} className="rounded border border-[#e3e3e0] px-2 py-1">
                                <option value={10}>10</option>
                                <option value={25}>25</option>
                                <option value={50}>50</option>
                            </select>
                        </div>
                        <div>
                            <label className="mb-1 block text-[11px] text-[#706f6c]">Mode</label>
                            <select value={mode} onChange={(e) => setMode(e.target.value as 'sequential' | 'parallel')} className="rounded border border-[#e3e3e0] px-2 py-1">
                                <option value="sequential">Sequential</option>
                                <option value="parallel">Parallel</option>
                            </select>
                        </div>
                        <div>
                            <label className="mb-1 block text-[11px] text-[#706f6c]">Items</label>
                            <input type="number" min={1} max={2000} value={items} onChange={(e) => setItems(Number(e.target.value))} className="w-20 rounded border border-[#e3e3e0] px-2 py-1" />
                        </div>
                        <div>
                            <label className="mb-1 block text-[11px] text-[#706f6c]">Work</label>
                            <input type="number" min={0} max={200000} value={work} onChange={(e) => setWork(Number(e.target.value))} className="w-24 rounded border border-[#e3e3e0] px-2 py-1" />
                        </div>
                        <button
                            type="button"
                            onClick={() => void runMultiBenchmark()}
                            disabled={runningBench}
                            className="rounded bg-[#1b1b18] px-4 py-1.5 font-medium text-white hover:bg-black disabled:opacity-50"
                        >
                            {runningBench ? 'Running...' : 'Run Benchmark'}
                        </button>
                    </div>
                </div>

                {benchSummary && (
                    <div className="mt-4 space-y-3 border-t border-[#e3e3e0] pt-4">
                        <div className="grid grid-cols-2 gap-3 font-mono text-xs sm:grid-cols-4 lg:grid-cols-6">
                            <div><div className="text-[10px] text-[#706f6c]">Throughput</div><div className="font-semibold">{benchSummary.throughputRps.toFixed(1)} req/s</div></div>
                            <div><div className="text-[10px] text-[#706f6c]">Client Avg</div><div className="font-semibold">{benchSummary.clientAvg.toFixed(2)} ms</div></div>
                            <div><div className="text-[10px] text-[#706f6c]">P50 / P95</div><div className="font-semibold">{benchSummary.clientP50.toFixed(2)} / {benchSummary.clientP95.toFixed(2)} ms</div></div>
                            <div><div className="text-[10px] text-[#706f6c]">Server Avg</div><div className="font-semibold">{benchSummary.serverAvg.toFixed(3)} ms</div></div>
                            <div><div className="text-[10px] text-[#706f6c]">DB / Compute</div><div className="font-semibold">{benchSummary.dbAvg.toFixed(2)} / {benchSummary.computeAvg.toFixed(2)} ms</div></div>
                            <div><div className="text-[10px] text-[#706f6c]">Peak RSS</div><div className="font-semibold">{benchSummary.peakRssMb.toFixed(2)} MB</div></div>
                        </div>
                        <div className="flex h-12 items-end gap-1 rounded bg-[#f8f8f6] p-2">
                            {benchSummary.latencies.map((lat, idx) => (
                                <div
                                    key={idx}
                                    title={`Run ${idx + 1}: ${lat.toFixed(2)} ms`}
                                    className="flex-1 rounded-t bg-[#1b1b18]/80 transition-all hover:bg-[#1b1b18]"
                                    style={{ height: `${Math.max(10, Math.round((lat / maxLatency) * 100))}%` }}
                                />
                            ))}
                        </div>
                        <div className="font-mono text-[11px] text-[#706f6c]">
                            Checksum: {benchSummary.checksum} · Min: {benchSummary.clientMin.toFixed(2)}ms · Max: {benchSummary.clientMax.toFixed(2)}ms · Avg CPU: {benchSummary.cpuAvg.toFixed(3)}ms
                        </div>
                    </div>
                )}
            </div>
        </section>
    );
}
