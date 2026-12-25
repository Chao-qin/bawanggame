package main

import (
	"testing"
	"time"
)

func TestHeartbeatDisconnectsClientsThatDoNotPong(t *testing.T) {
	env := newTestEnv(t, Config{PingInterval: 100 * time.Millisecond, PongWait: 400 * time.Millisecond})

	healthy := env.socket("/__lobby")
	requireField(t, healthy.message(), "t", "lobby")
	time.Sleep(600 * time.Millisecond)
	requireTrue(t, !healthy.isClosed(), "auto-pong client should stay connected across heartbeat intervals")
	healthy.send(map[string]any{"t": "ping"})
	requireField(t, healthy.message(), "t", "pong")

	silent := env.socketWithPong("/__lobby", false)
	requireField(t, silent.message(), "t", "lobby")
	silent.waitClosed()

	host := env.socketWithPong("/__play?mode=create&name=Host", false)
	host.send(map[string]any{"t": "auth", "pass": ""})
	hostHi := host.message()
	code := hostHi["room"].(string)
	requireField(t, host.message(), "t", "peers")
	host.waitClosed()

	late := env.socket("/__play?mode=join&room=" + code + "&name=Late")
	late.send(map[string]any{"t": "auth", "pass": ""})
	requireJSON(t, late.message(), map[string]any{"t": "err", "msg": "join"})
	late.waitClosed()
}

func TestNormalizeConfigHeartbeatDefaults(t *testing.T) {
	cfg := normalizeConfig(Config{Logger: testLogger()})
	if cfg.PingInterval != 30*time.Second || cfg.PongWait != 60*time.Second {
		t.Fatalf("unexpected heartbeat defaults: ping=%v pong=%v", cfg.PingInterval, cfg.PongWait)
	}
	custom := normalizeConfig(Config{PingInterval: time.Second, Logger: testLogger()})
	if custom.PongWait != 2*time.Second {
		t.Fatalf("pong wait should default to twice the ping interval, got %v", custom.PongWait)
	}
}
