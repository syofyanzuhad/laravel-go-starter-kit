import { useEffect, useState } from 'react';
import { usePage } from '@inertiajs/react';

export interface MetricsSnapshot {
    runtime: {
        framework: string;
        language: string;
        language_version: string;
        laravel_version: string;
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
    };
    process: {
        cpu_user_total_ms: number;
        cpu_sys_total_ms: number;
        concurrency_units: number;
        concurrency_label: string;
    };
    timestamp: string;
}

export default function MetricsBar() {
    const page = usePage<{ metrics?: MetricsSnapshot }>();
    const [snapshot, setSnapshot] = useState<MetricsSnapshot | null>(page.props.metrics ?? null);
    const [ttfbMs, setTtfbMs] = useState<number | null>(null);
    const [collapsed, setCollapsed] = useState(false);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (typeof performance !== 'undefined') {
            const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
            if (nav) {
                setTtfbMs(Math.round((nav.responseStart - nav.requestStart) * 100) / 100);
            }
        }
    }, []);

    const refresh = async () => {
        setLoading(true);
        try {
            const res = await fetch('/metrics');
            if (res.ok) {
                const data = (await res.json()) as MetricsSnapshot;
                setSnapshot(data);
            }
        } finally {
            setLoading(false);
        }
    };

    if (!snapshot) {
        return null;
    }

    return (
        <div className="fixed right-4 bottom-4 z-50 rounded-lg border border-neutral-800 bg-neutral-950/95 font-mono text-xs text-neutral-100 shadow-xl backdrop-blur">
            <div className="flex items-center justify-between gap-3 px-3 py-2">
                <div className="flex items-center gap-2">
                    <span className="inline-block h-2 w-2 rounded-full bg-emerald-400"></span>
                    <span className="font-semibold text-white">{snapshot.runtime.framework}</span>
                    <span className="text-neutral-400">PID {snapshot.runtime.pid}</span>
                </div>
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={refresh}
                        disabled={loading}
                        className="rounded border border-neutral-700 px-2 py-0.5 text-[11px] text-neutral-200 hover:bg-neutral-800 disabled:opacity-50"
                    >
                        {loading ? '...' : 'Refresh'}
                    </button>
                    <a
                        href="/benchmark"
                        className="rounded bg-white px-2 py-0.5 text-[11px] font-medium text-neutral-900 hover:bg-neutral-200"
                    >
                        Benchmark
                    </a>
                    <button
                        type="button"
                        onClick={() => setCollapsed((v) => !v)}
                        className="text-neutral-400 hover:text-white"
                        aria-label="Toggle metrics bar"
                    >
                        {collapsed ? '+' : '−'}
                    </button>
                </div>
            </div>
            {!collapsed && (
                <div className="grid grid-cols-5 gap-3 border-t border-neutral-800 px-3 py-2 text-[11px]">
                    <div>
                        <div className="text-neutral-400">Server</div>
                        <div className="font-semibold text-emerald-300">{snapshot.request.duration_ms.toFixed(2)} ms</div>
                    </div>
                    <div>
                        <div className="text-neutral-400">TTFB</div>
                        <div className="font-semibold text-sky-300">{ttfbMs !== null ? `${ttfbMs.toFixed(2)} ms` : '—'}</div>
                    </div>
                    <div>
                        <div className="text-neutral-400">RSS</div>
                        <div className="font-semibold text-amber-300">{snapshot.memory.rss_mb.toFixed(2)} MB</div>
                    </div>
                    <div>
                        <div className="text-neutral-400">Heap</div>
                        <div className="font-semibold text-purple-300">{snapshot.memory.heap_mb.toFixed(2)} MB</div>
                    </div>
                    <div>
                        <div className="text-neutral-400">CPU</div>
                        <div className="font-semibold text-rose-300">{snapshot.request.cpu_total_ms.toFixed(2)} ms</div>
                    </div>
                </div>
            )}
        </div>
    );
}
