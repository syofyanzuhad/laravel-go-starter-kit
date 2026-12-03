import { useState } from 'react';
import MetricsBar, { MetricsSnapshot } from '../components/MetricsBar';

interface BenchmarkResult extends MetricsSnapshot {
    workload: {
        items: number;
        work: number;
        db_ok: boolean;
        db_error?: string;
        user_count: number;
        checksum: number;
    };
}

export default function Benchmark({ laravelVersion }: { laravelVersion: string }) {
    const [items, setItems] = useState(200);
    const [work, setWork] = useState(5000);
    const [running, setRunning] = useState(false);
    const [result, setResult] = useState<BenchmarkResult | null>(null);
    const [clientMs, setClientMs] = useState<number | null>(null);

    const runBenchmark = async () => {
        setRunning(true);
        const t0 = performance.now();
        try {
            const res = await fetch(`/api/benchmark?items=${items}&work=${work}`);
            const data = (await res.json()) as BenchmarkResult;
            setClientMs(Math.round((performance.now() - t0) * 100) / 100);
            setResult(data);
        } finally {
            setRunning(false);
        }
    };

    return (
        <div className="min-h-screen bg-[#FDFDFC] p-6 font-['Instrument_Sans',ui-sans-serif,system-ui,sans-serif] text-[#1b1b18] lg:p-10">
            <div className="mx-auto max-w-4xl space-y-6">
                <div className="flex items-center justify-between">
                    <div>
                        <h1 className="text-2xl font-semibold">Resource &amp; Workload Benchmark</h1>
                        <p className="text-sm text-[#706f6c]">Laravel Go {laravelVersion} — standardized DB + CPU + JSON payload</p>
                    </div>
                    <a href="/" className="rounded border border-[#1b1b18] px-3 py-1.5 text-sm hover:bg-[#1b1b18] hover:text-white">
                        Back Home
                    </a>
                </div>

                <div className="rounded-lg border border-[#e3e3e0] bg-white p-6 shadow-xs">
                    <div className="flex flex-wrap items-end gap-4">
                        <div>
                            <label className="mb-1 block text-xs font-medium text-[#706f6c]">JSON Items (1-2000)</label>
                            <input
                                type="number"
                                min={1}
                                max={2000}
                                value={items}
                                onChange={(e) => setItems(Number(e.target.value))}
                                className="w-36 rounded border border-[#e3e3e0] px-3 py-1.5 text-sm"
                            />
                        </div>
                        <div>
                            <label className="mb-1 block text-xs font-medium text-[#706f6c]">Compute Iterations (0-200000)</label>
                            <input
                                type="number"
                                min={0}
                                max={200000}
                                value={work}
                                onChange={(e) => setWork(Number(e.target.value))}
                                className="w-44 rounded border border-[#e3e3e0] px-3 py-1.5 text-sm"
                            />
                        </div>
                        <button
                            type="button"
                            onClick={runBenchmark}
                            disabled={running}
                            className="rounded bg-[#1b1b18] px-5 py-2 text-sm font-medium text-white hover:bg-black disabled:opacity-50"
                        >
                            {running ? 'Running...' : 'Run Benchmark'}
                        </button>
                    </div>
                </div>

                {result && (
                    <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                        <div className="rounded-lg border border-[#e3e3e0] bg-white p-4">
                            <div className="text-xs text-[#706f6c]">Server Duration</div>
                            <div className="mt-1 font-mono text-xl font-semibold">{result.request.duration_ms.toFixed(3)} ms</div>
                        </div>
                        <div className="rounded-lg border border-[#e3e3e0] bg-white p-4">
                            <div className="text-xs text-[#706f6c]">Round-Trip (Client)</div>
                            <div className="mt-1 font-mono text-xl font-semibold">{clientMs !== null ? `${clientMs.toFixed(2)} ms` : '—'}</div>
                        </div>
                        <div className="rounded-lg border border-[#e3e3e0] bg-white p-4">
                            <div className="text-xs text-[#706f6c]">RSS / Heap</div>
                            <div className="mt-1 font-mono text-xl font-semibold">
                                {result.memory.rss_mb.toFixed(2)} / {result.memory.heap_mb.toFixed(2)} MB
                            </div>
                        </div>
                        <div className="rounded-lg border border-[#e3e3e0] bg-white p-4">
                            <div className="text-xs text-[#706f6c]">CPU Time (User+Sys)</div>
                            <div className="mt-1 font-mono text-xl font-semibold">{result.request.cpu_total_ms.toFixed(3)} ms</div>
                        </div>
                        <div className="col-span-2 rounded-lg border border-[#e3e3e0] bg-white p-4 md:col-span-4">
                            <div className="text-xs text-[#706f6c]">Workload Summary</div>
                            <div className="mt-1 font-mono text-xs">
                                Runtime: {result.runtime.framework} ({result.runtime.language_version}) | DB OK: {String(result.workload.db_ok)} | Users: {result.workload.user_count} | Checksum: {result.workload.checksum} | {result.process.concurrency_label}: {result.process.concurrency_units}
                            </div>
                        </div>
                    </div>
                )}
            </div>
            <MetricsBar />
        </div>
    );
}
