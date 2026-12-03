package metrics

import (
	"context"
	"fmt"
	"os"
	"runtime"
	"strconv"
	"syscall"
	"time"

	laravel "go.laravel.com"
	"go.laravel.com/db"
	"go.laravel.com/inertia"
	"go.laravel.com/web"
)

var startedAt = time.Now()

type RuntimeInfo struct {
	Framework       string  `json:"framework"`
	Language        string  `json:"language"`
	LanguageVersion string  `json:"language_version"`
	LaravelVersion  string  `json:"laravel_version"`
	OS              string  `json:"os"`
	Arch            string  `json:"arch"`
	CPUCores        int     `json:"cpu_cores"`
	Allocator       string  `json:"allocator"`
	PID             int     `json:"pid"`
	UptimeSec       float64 `json:"uptime_sec"`
}

type RequestMetrics struct {
	DurationMs float64 `json:"duration_ms"`
	CPUUserMs  float64 `json:"cpu_user_ms"`
	CPUSysMs   float64 `json:"cpu_sys_ms"`
	CPUTotalMs float64 `json:"cpu_total_ms"`
}

type MemoryMetrics struct {
	RSSMB    float64 `json:"rss_mb"`
	HeapMB   float64 `json:"heap_mb"`
	PeakMB   float64 `json:"peak_mb"`
	GCCycles uint32  `json:"gc_cycles"`
}

type ProcessMetrics struct {
	CPUUserTotalMs         float64 `json:"cpu_user_total_ms"`
	CPUSysTotalMs          float64 `json:"cpu_sys_total_ms"`
	ConcurrencyUnits       int     `json:"concurrency_units"`
	ConcurrencyLabel       string  `json:"concurrency_label"`
	VoluntaryCtxSwitches   int64   `json:"voluntary_ctx_switches"`
	InvoluntaryCtxSwitches int64   `json:"involuntary_ctx_switches"`
	MinorPageFaults        int64   `json:"minor_page_faults"`
	MajorPageFaults        int64   `json:"major_page_faults"`
}

type DatabaseMetrics struct {
	Connected bool    `json:"connected"`
	Driver    string  `json:"driver"`
	PingMs    float64 `json:"ping_ms"`
	UserCount int64   `json:"user_count"`
	Error     string  `json:"error,omitempty"`
}

type Snapshot struct {
	Runtime   RuntimeInfo     `json:"runtime"`
	Request   RequestMetrics  `json:"request"`
	Memory    MemoryMetrics   `json:"memory"`
	Process   ProcessMetrics  `json:"process"`
	Database  DatabaseMetrics `json:"database"`
	Timestamp string          `json:"timestamp"`
}

type WorkloadItem struct {
	ID       int      `json:"id"`
	Slug     string   `json:"slug"`
	Score    float64  `json:"score"`
	Checksum int64    `json:"checksum"`
	Tags     []string `json:"tags"`
}

type WorkloadSummary struct {
	Items     int     `json:"items"`
	Work      int     `json:"work"`
	DBOK      bool    `json:"db_ok"`
	DBError   string  `json:"db_error,omitempty"`
	DBMs      float64 `json:"db_ms"`
	ComputeMs float64 `json:"compute_ms"`
	UserCount int64   `json:"user_count"`
	Checksum  int64   `json:"checksum"`
}

type BenchmarkResponse struct {
	Snapshot
	Workload WorkloadSummary `json:"workload"`
	Items    []WorkloadItem  `json:"items"`
}

type rusageSample struct {
	userUs int64
	sysUs  int64
	rssMB  float64
	nvcsw  int64
	nivcsw int64
	minflt int64
	majflt int64
}

func sampleRusage() rusageSample {
	var ru syscall.Rusage
	if err := syscall.Getrusage(syscall.RUSAGE_SELF, &ru); err != nil {
		return rusageSample{}
	}
	rssBytes := float64(ru.Maxrss)
	if runtime.GOOS != "darwin" {
		rssBytes *= 1024
	}
	return rusageSample{
		userUs: ru.Utime.Sec*1_000_000 + int64(ru.Utime.Usec),
		sysUs:  ru.Stime.Sec*1_000_000 + int64(ru.Stime.Usec),
		rssMB:  round2(rssBytes / (1024 * 1024)),
		nvcsw:  ru.Nvcsw,
		nivcsw: ru.Nivcsw,
		minflt: ru.Minflt,
		majflt: ru.Majflt,
	}
}

func round2(v float64) float64 {
	return float64(int64(v*100+0.5)) / 100
}

func round3(v float64) float64 {
	return float64(int64(v*1000+0.5)) / 1000
}

func probeDatabase(ctx context.Context) DatabaseMetrics {
	start := time.Now()
	count, err := db.Table("users").Count(ctx)
	pingMs := round3(float64(time.Since(start).Microseconds()) / 1000)
	if err != nil {
		return DatabaseMetrics{
			Connected: false,
			Driver:    "postgres",
			PingMs:    pingMs,
			UserCount: 0,
			Error:     err.Error(),
		}
	}
	return DatabaseMetrics{
		Connected: true,
		Driver:    "postgres",
		PingMs:    pingMs,
		UserCount: int64(count),
	}
}

func buildSnapshot(durationMs, cpuUserMs, cpuSysMs float64, dbMetrics DatabaseMetrics) Snapshot {
	ru := sampleRusage()
	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)

	heapMB := round2(float64(ms.HeapAlloc) / (1024 * 1024))
	peakMB := round2(float64(ms.Sys) / (1024 * 1024))
	rssMB := ru.rssMB
	if rssMB == 0 {
		rssMB = peakMB
	}

	return Snapshot{
		Runtime: RuntimeInfo{
			Framework:       "laravel-go",
			Language:        "Go",
			LanguageVersion: runtime.Version(),
			LaravelVersion:  laravel.Version,
			OS:              runtime.GOOS,
			Arch:            runtime.GOARCH,
			CPUCores:        runtime.NumCPU(),
			Allocator:       "go-gc",
			PID:             os.Getpid(),
			UptimeSec:       round2(time.Since(startedAt).Seconds()),
		},
		Request: RequestMetrics{
			DurationMs: round3(durationMs),
			CPUUserMs:  round3(cpuUserMs),
			CPUSysMs:   round3(cpuSysMs),
			CPUTotalMs: round3(cpuUserMs + cpuSysMs),
		},
		Memory: MemoryMetrics{
			RSSMB:    rssMB,
			HeapMB:   heapMB,
			PeakMB:   peakMB,
			GCCycles: ms.NumGC,
		},
		Process: ProcessMetrics{
			CPUUserTotalMs:         round2(float64(ru.userUs) / 1000),
			CPUSysTotalMs:          round2(float64(ru.sysUs) / 1000),
			ConcurrencyUnits:       runtime.NumGoroutine(),
			ConcurrencyLabel:       "goroutines",
			VoluntaryCtxSwitches:   ru.nvcsw,
			InvoluntaryCtxSwitches: ru.nivcsw,
			MinorPageFaults:        ru.minflt,
			MajorPageFaults:        ru.majflt,
		},
		Database:  dbMetrics,
		Timestamp: time.Now().UTC().Format(time.RFC3339Nano),
	}
}

func QuickSnapshot(r *web.Request) Snapshot {
	return buildSnapshot(0, 0, 0, probeDatabase(r))
}

// Middleware records request timing, CPU, and memory headers on every HTTP response.
type Middleware struct{}

func (Middleware) Handle(r *web.Request, next web.Next) *web.Response {
	start := time.Now()
	ruBefore := sampleRusage()

	res := next(r)

	durationMs := float64(time.Since(start).Microseconds()) / 1000
	ruAfter := sampleRusage()
	cpuUserMs := float64(ruAfter.userUs-ruBefore.userUs) / 1000
	cpuSysMs := float64(ruAfter.sysUs-ruBefore.sysUs) / 1000
	if cpuUserMs < 0 {
		cpuUserMs = 0
	}
	if cpuSysMs < 0 {
		cpuSysMs = 0
	}

	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)
	heapMB := float64(ms.HeapAlloc) / (1024 * 1024)
	rssMB := ruAfter.rssMB
	if rssMB == 0 {
		rssMB = float64(ms.Sys) / (1024 * 1024)
	}

	res.Header.Set("Server-Timing", fmt.Sprintf("app;dur=%.3f", durationMs))
	res.Header.Set("X-Runtime-Name", "laravel-go")
	res.Header.Set("X-Request-Time-Ms", fmt.Sprintf("%.3f", durationMs))
	res.Header.Set("X-Memory-Rss-Mb", fmt.Sprintf("%.2f", rssMB))
	res.Header.Set("X-Memory-Heap-Mb", fmt.Sprintf("%.2f", heapMB))
	res.Header.Set("X-Cpu-Time-Ms", fmt.Sprintf("%.3f", cpuUserMs+cpuSysMs))

	return res
}

func Show(r *web.Request) *web.Response {
	start := time.Now()
	ruBefore := sampleRusage()
	dbMetrics := probeDatabase(r)
	ruAfter := sampleRusage()
	durationMs := float64(time.Since(start).Microseconds()) / 1000
	cpuUserMs := float64(ruAfter.userUs-ruBefore.userUs) / 1000
	cpuSysMs := float64(ruAfter.sysUs-ruBefore.sysUs) / 1000
	return web.JSON(buildSnapshot(durationMs, cpuUserMs, cpuSysMs, dbMetrics))
}

func Page(r *web.Request) *web.Response {
	return inertia.Render("Benchmark", inertia.Props{"laravelVersion": laravel.Version})
}

func clampInt(val, min, max int) int {
	if val < min {
		return min
	}
	if val > max {
		return max
	}
	return val
}

func parseQueryInt(r *web.Request, key string, fallback, min, max int) int {
	raw := r.URL.Query().Get(key)
	if raw == "" {
		return fallback
	}
	parsed, err := strconv.Atoi(raw)
	if err != nil {
		return fallback
	}
	return clampInt(parsed, min, max)
}

func Benchmark(r *web.Request) *web.Response {
	itemsCount := parseQueryInt(r, "items", 200, 1, 2000)
	workCount := parseQueryInt(r, "work", 5000, 0, 200000)

	start := time.Now()
	ruBefore := sampleRusage()

	dbMetrics := probeDatabase(r)

	computeStart := time.Now()
	var hash int64 = 2166136261 & 0x7fffffff
	for i := 0; i < workCount; i++ {
		hash = (hash*1664525 + 1013904223 + int64(i)) & 0x7fffffff
	}
	computeMs := round3(float64(time.Since(computeStart).Microseconds()) / 1000)

	items := make([]WorkloadItem, itemsCount)
	for i := 0; i < itemsCount; i++ {
		itemHash := (hash + int64(i)*2654435761) & 0x7fffffff
		items[i] = WorkloadItem{
			ID:       i + 1,
			Slug:     fmt.Sprintf("item-%04d", i+1),
			Score:    round2(float64(itemHash%10000) / 100.0),
			Checksum: itemHash,
			Tags:     []string{"benchmark", "laravel-go", fmt.Sprintf("bucket-%d", i%10)},
		}
	}

	ruAfter := sampleRusage()
	durationMs := float64(time.Since(start).Microseconds()) / 1000
	cpuUserMs := float64(ruAfter.userUs-ruBefore.userUs) / 1000
	cpuSysMs := float64(ruAfter.sysUs-ruBefore.sysUs) / 1000
	if cpuUserMs < 0 {
		cpuUserMs = 0
	}
	if cpuSysMs < 0 {
		cpuSysMs = 0
	}

	return web.JSON(BenchmarkResponse{
		Snapshot: buildSnapshot(durationMs, cpuUserMs, cpuSysMs, dbMetrics),
		Workload: WorkloadSummary{
			Items:     itemsCount,
			Work:      workCount,
			DBOK:      dbMetrics.Connected,
			DBError:   dbMetrics.Error,
			DBMs:      dbMetrics.PingMs,
			ComputeMs: computeMs,
			UserCount: dbMetrics.UserCount,
			Checksum:  hash,
		},
		Items: items,
	})
}
