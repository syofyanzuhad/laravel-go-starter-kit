package feature_test

import (
	"testing"

	"app/tests"
)

func TestMetricsAndBenchmarkEndpoints(t *testing.T) {
	client := tests.New(t)

	res := client.Get("/")
	res.AssertOK()
	if res.Header.Get("X-Runtime-Name") != "laravel-go" {
		t.Fatalf("expected X-Runtime-Name=laravel-go, got %q", res.Header.Get("X-Runtime-Name"))
	}
	if res.Header.Get("Server-Timing") == "" {
		t.Fatal("expected Server-Timing header to be set")
	}

	client.GetJSON("/metrics").AssertOK()
	client.GetJSON("/api/metrics").AssertOK()
	client.GetJSON("/api/benchmark?items=10&work=100").AssertOK()
	client.Get("/benchmark").AssertOK()
}
