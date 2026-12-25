package main

import (
	"bytes"
	"regexp"
	"strings"
	"testing"
	"time"
)

func createRoom(t *testing.T, env *testEnv, name string, auth map[string]any) (*testClient, map[string]any, map[string]any) {
	t.Helper()
	host := env.socket("/__play?mode=create&name=" + name)
	host.send(auth)
	hi := host.message()
	peers := host.message()
	return host, hi, peers
}

func joinAndApprove(t *testing.T, env *testEnv, host *testClient, code, name string, auth map[string]any) (*testClient, map[string]any, map[string]any, map[string]any) {
	t.Helper()
	guest := env.socket("/__play?mode=join&room=" + code + "&name=" + name)
	guest.send(auth)
	wait := guest.message()
	request := host.message()
	host.send(map[string]any{"t": "approve", "id": request["id"]})
	guestHi := guest.message()
	hostPeers := host.message()
	guestPeers := guest.message()
	return guest, guestHi, wait, map[string]any{"request": request, "hostPeers": hostPeers, "guestPeers": guestPeers}
}

func TestCreatesRoomApprovesGuestAndHostKick(t *testing.T) {
	env := newTestEnv(t, Config{})
	host, hi, peers := createRoom(t, env, "Host", map[string]any{"t": "auth", "pass": "1234", "gameId": "game-1"})
	requireField(t, hi, "t", "hi")
	requireField(t, hi, "role", "host")
	requireField(t, hi, "gameId", "game-1")
	code := hi["room"].(string)
	requireTrue(t, regexp.MustCompile(`^[a-z0-9]{6}$`).MatchString(code), "unexpected room code %q", code)
	requireField(t, peers, "t", "peers")
	requireField(t, peers, "n", 1)

	guest, guestHi, wait, extra := joinAndApprove(t, env, host, code, "Guest", map[string]any{"t": "auth", "pass": "1234"})
	requireField(t, wait, "t", "wait")
	request := extra["request"].(map[string]any)
	requireField(t, request, "t", "joinreq")
	requireField(t, request, "name", "Guest")
	requireField(t, guestHi, "t", "hi")
	requireField(t, guestHi, "role", "guest")
	requireField(t, guestHi, "room", code)
	requireField(t, extra["hostPeers"].(map[string]any), "n", 2)
	requireField(t, extra["guestPeers"].(map[string]any), "n", 2)
	guestID := guestHi["id"].(string)

	host.send(map[string]any{"t": "kick", "id": guestID})
	requireJSON(t, guest.message(), map[string]any{"t": "err", "msg": "kicked"})
	guest.waitClosed()
	peers = host.message()
	requireField(t, peers, "t", "peers")
	requireField(t, peers, "n", 1)
	requireTrue(t, !host.isClosed(), "host connection must stay open after kicking a guest")
}

func TestRelaysWebRTCSignalingInBothDirections(t *testing.T) {
	env := newTestEnv(t, Config{})
	host, hostHi, _ := createRoom(t, env, "Host", map[string]any{"t": "auth", "pass": ""})
	code := hostHi["room"].(string)
	guest, guestHi, _, _ := joinAndApprove(t, env, host, code, "Guest", map[string]any{"t": "auth", "pass": ""})

	guest.send(map[string]any{"t": "sig", "to": "", "payload": map[string]any{"type": "answer", "sdp": "guest-answer"}})
	requireJSON(t, host.message(), map[string]any{
		"t": "sig", "from": guestHi["id"], "payload": map[string]any{"type": "answer", "sdp": "guest-answer"},
	})
	host.send(map[string]any{"t": "sig", "to": guestHi["id"], "payload": map[string]any{"type": "offer", "sdp": "host-offer"}})
	requireJSON(t, guest.message(), map[string]any{
		"t": "sig", "from": hostHi["id"], "payload": map[string]any{"type": "offer", "sdp": "host-offer"},
	})

	guest.send(map[string]any{"t": "sig", "to": hostHi["id"], "payload": strings.Repeat("x", 33*1024)})
	host.expectNoMessage(80 * time.Millisecond)
}

func TestRejectsWrongPasswordAndClosesRoomWithHost(t *testing.T) {
	env := newTestEnv(t, Config{})
	host, hostHi, _ := createRoom(t, env, "Host", map[string]any{"t": "auth", "pass": "1234"})
	code := hostHi["room"].(string)

	wrong := env.socket("/__play?mode=join&room=" + code + "&name=Wrong")
	wrong.send(map[string]any{"t": "auth", "pass": "0000"})
	requireJSON(t, wrong.message(), map[string]any{"t": "err", "msg": "join"})
	wrong.waitClosed()

	late := env.socket("/__play?mode=join&room=" + code + "&name=Late")
	late.send(map[string]any{"t": "auth", "pass": "1234"})
	requireField(t, late.message(), "t", "wait")
	host.close()
	host.waitClosed()
	requireJSON(t, late.message(), map[string]any{"t": "err", "msg": "closed"})
	late.waitClosed()
}

func TestRemovesApprovedGuestWhenSocketCloses(t *testing.T) {
	env := newTestEnv(t, Config{})
	host, hostHi, _ := createRoom(t, env, "Host", map[string]any{"t": "auth", "pass": ""})
	code := hostHi["room"].(string)
	guest, _, _, _ := joinAndApprove(t, env, host, code, "Guest", map[string]any{"t": "auth", "pass": ""})

	guest.close()
	guest.waitClosed()
	requireField(t, host.message(), "n", 1)
}

func TestClosesSocketsThatDoNotAuthenticateFirst(t *testing.T) {
	env := newTestEnv(t, Config{})
	client := env.socket("/__play?mode=create&name=Host")
	client.send(map[string]any{"t": "peers", "n": 0})
	client.waitClosed()
	requireTrue(t, env.healthzStatus() == 200, "HTTP health endpoint must stay available")
}

func TestMalformedPlayTrafficAndPreAuthBinary(t *testing.T) {
	env := newTestEnv(t, Config{})
	invalid := env.socket("/__play?mode=create&name=Host")
	invalid.sendRaw([]byte("not-json"))
	invalid.waitClosed()

	array := env.socket("/__play?mode=create&name=Host")
	array.sendRaw([]byte("[]"))
	array.waitClosed()

	oversized := env.socket("/__play?mode=create&name=Host")
	oversized.sendRaw([]byte(strings.Repeat("x", playMaxMessage+100)))
	oversized.waitClosed()

	// Binary frames before authentication are ignored, matching Node, rather than closing the socket.
	ignored := env.socket("/__play?mode=create&name=Host")
	ignored.sendBinary([]byte{9, 9})
	ignored.send(map[string]any{"t": "auth", "pass": ""})
	requireField(t, ignored.message(), "t", "hi")
	requireField(t, ignored.message(), "t", "peers")
	requireTrue(t, !ignored.isClosed(), "binary before auth should be ignored")

	host, _, _ := createRoom(t, env, "Host2", map[string]any{"t": "auth", "pass": ""})
	host.sendRaw([]byte("not-json"))
	host.waitClosed()
}

func TestRefreshesRoomLifetimeOnActivity(t *testing.T) {
	env := newTestEnv(t, Config{PlayTTL: 600 * time.Millisecond})
	host, hostHi, _ := createRoom(t, env, "Host", map[string]any{"t": "auth", "pass": ""})
	code := hostHi["room"].(string)

	time.Sleep(300 * time.Millisecond)
	guest := env.socket("/__play?mode=join&room=" + code + "&name=Late")
	guest.send(map[string]any{"t": "auth", "pass": ""})
	requireField(t, guest.message(), "t", "wait")
	requireField(t, host.message(), "t", "joinreq")

	// The creation timer would have fired at 600ms; the join pushed it to ~900ms.
	time.Sleep(400 * time.Millisecond)
	requireTrue(t, !host.isClosed(), "host should stay open after activity refreshed the room lifetime")

	host.waitClosed()
}

func TestRelaysHostMediaFramesOnlyToApprovedGuests(t *testing.T) {
	env := newTestEnv(t, Config{})
	host, hostHi, _ := createRoom(t, env, "Host", map[string]any{"t": "auth", "pass": ""})
	code := hostHi["room"].(string)
	guest, _, _, _ := joinAndApprove(t, env, host, code, "Guest", map[string]any{"t": "auth", "pass": ""})

	pending := env.socket("/__play?mode=join&room=" + code + "&name=Pending")
	pending.send(map[string]any{"t": "auth", "pass": ""})
	requireField(t, pending.message(), "t", "wait")
	requireField(t, host.message(), "t", "joinreq")

	frame := []byte{1, 0xff, 0xd8, 0xff}
	host.sendBinary(frame)
	received := guest.binary()
	requireTrue(t, bytes.Equal(received, frame), "guest received %v, want %v", received, frame)
	pending.expectNoBinary(80 * time.Millisecond)

	guest.sendBinary([]byte{1, 1, 2})
	host.expectNoBinary(80 * time.Millisecond)

	tooLarge := bytes.Repeat([]byte{1}, 300*1024)
	host.sendBinary(tooLarge)
	guest.expectNoBinary(100 * time.Millisecond)

	host.sendBinary([]byte{2, 1, 2})
	host.sendBinary([]byte{1})
	guest.expectNoBinary(80 * time.Millisecond)
}

func TestRelaysGuestKeyAndPointerMessagesAndDropsInvalid(t *testing.T) {
	env := newTestEnv(t, Config{})
	host, hostHi, _ := createRoom(t, env, "Host", map[string]any{"t": "auth", "pass": ""})
	code := hostHi["room"].(string)
	guest, guestHi, _, _ := joinAndApprove(t, env, host, code, "Guest", map[string]any{"t": "auth", "pass": ""})
	guestID := guestHi["id"].(string)

	guest.send(map[string]any{"t": "key", "action": "down", "code": "KeyX"})
	requireJSON(t, host.message(), map[string]any{"t": "key", "from": guestID, "action": "down", "code": "KeyX"})

	guest.send(map[string]any{"t": "key", "action": "press", "code": "KeyX"})
	guest.send(map[string]any{"t": "key", "action": "down", "code": ""})
	host.send(map[string]any{"t": "key", "action": "down", "code": "KeyY"})
	guest.send(map[string]any{"t": "key", "action": "up", "code": "KeyX"})
	requireJSON(t, host.message(), map[string]any{"t": "key", "from": guestID, "action": "up", "code": "KeyX"})

	guest.send(map[string]any{"t": "pointer", "action": "down", "x": 0.25, "y": 0.5})
	requireJSON(t, host.message(), map[string]any{"t": "pointer", "from": guestID, "action": "down", "x": 0.25, "y": 0.5})
	guest.send(map[string]any{"t": "pointer", "action": "move", "x": 0.3, "y": 0.6})
	requireJSON(t, host.message(), map[string]any{"t": "pointer", "from": guestID, "action": "move", "x": 0.3, "y": 0.6})
	guest.send(map[string]any{"t": "pointer", "action": "up", "x": 0.25, "y": 0.5})
	requireJSON(t, host.message(), map[string]any{"t": "pointer", "from": guestID, "action": "up", "x": 0.25, "y": 0.5})
	guest.send(map[string]any{"t": "pointer", "action": "down", "x": 2, "y": 0.5})
	host.send(map[string]any{"t": "pointer", "action": "down", "x": 0.5, "y": 0.5})
	guest.send(map[string]any{"t": "key", "action": "up", "code": "KeyX"})
	requireJSON(t, host.message(), map[string]any{"t": "key", "from": guestID, "action": "up", "code": "KeyX"})
}

func TestProbeRoomModeWithoutCreatingJoinRequest(t *testing.T) {
	env := newTestEnv(t, Config{})
	content := "1|nes|fceumm|4.2.3|4.2.3|" + strings.Repeat("d", 64)
	host, hostHi, _ := createRoom(t, env, "Host", map[string]any{
		"t": "auth", "pass": "", "gameId": "input-save-demo.nes", "sync": map[string]any{"content": content},
	})
	code := hostHi["room"].(string)

	probe := env.socket("/__play?mode=join&room=" + code + "&name=Probe")
	probe.send(map[string]any{"t": "auth", "pass": "", "sync": map[string]any{"probe": true}})
	requireJSON(t, probe.message(), map[string]any{"t": "probe", "mode": "frames"})
	probe.waitClosed()
	host.expectNoMessage(100 * time.Millisecond)

	missing := env.socket("/__play?mode=join&room=zzz999&name=Probe")
	missing.send(map[string]any{"t": "auth", "pass": "", "sync": map[string]any{"probe": true}})
	requireJSON(t, missing.message(), map[string]any{"t": "err", "msg": "join"})
	missing.waitClosed()

	streamHost, streamHi, _ := createRoom(t, env, "StreamHost", map[string]any{"t": "auth", "pass": ""})
	streamProbe := env.socket("/__play?mode=join&room=" + streamHi["room"].(string) + "&name=Probe")
	streamProbe.send(map[string]any{"t": "auth", "pass": "", "sync": map[string]any{"probe": true}})
	requireJSON(t, streamProbe.message(), map[string]any{"t": "probe", "mode": "stream"})
	streamProbe.waitClosed()

	protected, protectedHi, _ := createRoom(t, env, "Protected", map[string]any{"t": "auth", "pass": "1234"})
	protectedCode := protectedHi["room"].(string)
	wrongProbe := env.socket("/__play?mode=join&room=" + protectedCode + "&name=Probe")
	wrongProbe.send(map[string]any{"t": "auth", "pass": "0000", "sync": map[string]any{"probe": true}})
	requireJSON(t, wrongProbe.message(), map[string]any{"t": "err", "msg": "join"})
	wrongProbe.waitClosed()
	rightProbe := env.socket("/__play?mode=join&room=" + protectedCode + "&name=Probe")
	rightProbe.send(map[string]any{"t": "auth", "pass": "1234", "sync": map[string]any{"probe": true}})
	requireJSON(t, rightProbe.message(), map[string]any{"t": "probe", "mode": "stream"})
	rightProbe.waitClosed()
	protected.expectNoMessage(80 * time.Millisecond)
	_ = host
	_ = streamHost
}

func TestFrameSyncRoomMatchesContentAndRelaysRounds(t *testing.T) {
	env := newTestEnv(t, Config{})
	content := "1|nes|fceumm|4.2.3|2025-06-14|" + strings.Repeat("a", 64)
	host, hostHi, _ := createRoom(t, env, "Host", map[string]any{
		"t": "auth", "pass": "", "gameId": "input-save-demo.nes", "sync": map[string]any{"content": content},
	})
	requireField(t, hostHi, "mode", "frames")
	code := hostHi["room"].(string)
	hostID := hostHi["id"].(string)
	host.send(map[string]any{"t": "start"})
	host.expectNoMessage(80 * time.Millisecond)

	streamGuest := env.socket("/__play?mode=join&room=" + code + "&name=StreamGuest")
	streamGuest.send(map[string]any{"t": "auth", "pass": ""})
	requireJSON(t, streamGuest.message(), map[string]any{"t": "err", "msg": "isframes"})
	streamGuest.waitClosed()

	wrong := env.socket("/__play?mode=join&room=" + code + "&name=Wrong")
	wrong.send(map[string]any{"t": "auth", "pass": "", "sync": map[string]any{"content": strings.Replace(content, "fceumm", "mgba", 1)}})
	requireJSON(t, wrong.message(), map[string]any{"t": "err", "msg": "mismatch"})
	wrong.waitClosed()

	guest, guestHi, _, _ := joinAndApprove(t, env, host, code, "Guest", map[string]any{
		"t": "auth", "pass": "", "sync": map[string]any{"content": content},
	})
	requireField(t, guestHi, "mode", "frames")
	guestID := guestHi["id"].(string)

	host.send(map[string]any{"t": "ready", "content": content})
	requireJSON(t, host.message(), map[string]any{"t": "sync-ready", "list": []any{hostID}})
	requireJSON(t, guest.message(), map[string]any{"t": "sync-ready", "list": []any{hostID}})
	guest.send(map[string]any{"t": "ready", "content": content})
	requireJSON(t, host.message(), map[string]any{"t": "sync-ready", "list": []any{hostID, guestID}})
	requireJSON(t, guest.message(), map[string]any{"t": "sync-ready", "list": []any{hostID, guestID}})

	host.send(map[string]any{"t": "start"})
	requireJSON(t, host.message(), map[string]any{"t": "sync-start"})
	requireJSON(t, guest.message(), map[string]any{"t": "sync-start"})

	guest.send(map[string]any{"t": "desync", "tick": 3, "round": 1})
	requireJSON(t, host.message(), map[string]any{"t": "desync", "from": guestID, "tick": 3, "round": 1})

	guest.send(map[string]any{"t": "input", "tick": 5, "mask": 3, "round": 0})
	requireJSON(t, host.message(), map[string]any{"t": "input", "from": guestID, "tick": 5, "mask": 3, "round": 0})
	host.send(map[string]any{"t": "input", "tick": 5, "mask": 0, "round": 0})
	requireJSON(t, guest.message(), map[string]any{"t": "input", "from": hostID, "tick": 5, "mask": 0, "round": 0})
	guest.send(map[string]any{"t": "hash", "tick": 5, "hash": "abcd", "len": 10, "round": 0})
	requireJSON(t, host.message(), map[string]any{"t": "hash", "from": guestID, "tick": 5, "hash": "abcd", "len": 10, "round": 0})

	host.send(map[string]any{"t": "resync", "tick": 5, "round": 1})
	requireJSON(t, guest.message(), map[string]any{"t": "resync", "from": hostID, "tick": 5, "round": 1})
	host.send(map[string]any{"t": "input", "tick": 6, "mask": 1, "round": 1})
	requireJSON(t, guest.message(), map[string]any{"t": "input", "from": hostID, "tick": 6, "mask": 1, "round": 1})

	late := env.socket("/__play?mode=join&room=" + code + "&name=Late")
	late.send(map[string]any{"t": "auth", "pass": "", "sync": map[string]any{"content": content}})
	requireJSON(t, late.message(), map[string]any{"t": "err", "msg": "started"})
	late.waitClosed()

	guest.send(map[string]any{"t": "start"})
	guest.send(map[string]any{"t": "resync", "tick": 0, "round": 9})
	guest.send(map[string]any{"t": "input", "tick": 7, "mask": 2, "round": 0})
	requireJSON(t, host.message(), map[string]any{"t": "input", "from": guestID, "tick": 7, "mask": 2, "round": 0})

	guest.close()
	guest.waitClosed()
	requireJSON(t, host.message(), map[string]any{"t": "sync-ready", "list": []any{hostID}})
	requireJSON(t, host.message(), map[string]any{"t": "sync-abort", "msg": "peer-left"})
	requireField(t, host.message(), "n", 1)
}

func TestRejectsFrameSyncClientJoiningStreamRoom(t *testing.T) {
	env := newTestEnv(t, Config{})
	_, hostHi, _ := createRoom(t, env, "StreamHost", map[string]any{"t": "auth", "pass": ""})
	requireField(t, hostHi, "mode", "stream")
	guest := env.socket("/__play?mode=join&room=" + hostHi["room"].(string) + "&name=ConsoleGuest")
	guest.send(map[string]any{"t": "auth", "pass": "", "sync": map[string]any{"content": "1|nes|fceumm|4.2.3|4.2.3|" + strings.Repeat("a", 64)}})
	requireJSON(t, guest.message(), map[string]any{"t": "err", "msg": "notframes"})
	guest.waitClosed()
}

func TestFrameSyncRoomPageCheckAndLaunch(t *testing.T) {
	env := newTestEnv(t, Config{})
	content := "1|nes|fceumm|4.2.3|4.2.3|" + strings.Repeat("c", 64)
	game := map[string]any{"kind": "libretro", "file": "input-save-demo.nes", "name": "演示 NES", "local": false, "system": "nes", "tab": "nes"}
	host, hostHi, _ := createRoom(t, env, "RoomHost", map[string]any{
		"t": "auth", "pass": "", "gameId": "input-save-demo.nes", "gameName": "演示 NES", "game": game,
		"sync": map[string]any{"content": content},
	})
	requireField(t, hostHi, "mode", "frames")
	requireJSON(t, hostHi["game"], map[string]any{
		"kind": "libretro", "file": "input-save-demo.nes", "name": "演示 NES", "local": false,
		"system": "nes", "tab": "nes", "sha256": strings.Repeat("c", 64), "storeCode": "",
	})
	code := hostHi["room"].(string)
	hostID := hostHi["id"].(string)

	wrong := env.socket("/__play?mode=join&room=" + code + "&name=WrongRoomGuest")
	wrong.send(map[string]any{"t": "auth", "pass": "", "sync": map[string]any{"room": true}})
	wrongWait := wrong.message()
	requireField(t, wrongWait, "t", "wait")
	requireField(t, wrongWait["game"].(map[string]any), "file", "input-save-demo.nes")
	wrongRequest := host.message()
	requireField(t, wrongRequest, "t", "joinreq")
	wrong.send(map[string]any{"t": "check", "content": strings.Replace(content, "fceumm", "mgba", 1)})
	requireJSON(t, wrong.message(), map[string]any{"t": "err", "msg": "mismatch"})
	requireJSON(t, host.message(), map[string]any{"t": "joinreq", "id": wrongRequest["id"], "name": "WrongRoomGuest", "cancel": true})
	wrong.waitClosed()

	guest := env.socket("/__play?mode=join&room=" + code + "&name=RoomGuest")
	guest.send(map[string]any{"t": "auth", "pass": "", "sync": map[string]any{"room": true}})
	guestWait := guest.message()
	requireField(t, guestWait, "t", "wait")
	requireField(t, guestWait["game"].(map[string]any), "file", "input-save-demo.nes")
	request := host.message()
	requireField(t, request, "t", "joinreq")
	guest.send(map[string]any{"t": "check", "content": content})
	host.send(map[string]any{"t": "approve", "id": request["id"]})
	guestHi := guest.message()
	requireField(t, guestHi, "t", "hi")
	requireField(t, guestHi, "mode", "frames")
	requireField(t, guestHi["game"].(map[string]any), "file", "input-save-demo.nes")
	requireField(t, host.message(), "n", 2)
	requireField(t, guest.message(), "n", 2)
	guestID := guestHi["id"].(string)

	host.send(map[string]any{"t": "launch"})
	requireJSON(t, host.message(), map[string]any{"t": "launch"})
	requireJSON(t, guest.message(), map[string]any{"t": "launch"})

	early := env.socket("/__play?mode=join&room=" + code + "&name=TooLate")
	early.send(map[string]any{"t": "auth", "pass": "", "sync": map[string]any{"room": true}})
	requireJSON(t, early.message(), map[string]any{"t": "err", "msg": "started"})
	early.waitClosed()

	startedProbe := env.socket("/__play?mode=join&room=" + code + "&name=Probe")
	startedProbe.send(map[string]any{"t": "auth", "pass": "", "sync": map[string]any{"probe": true}})
	requireJSON(t, startedProbe.message(), map[string]any{"t": "err", "msg": "started"})
	startedProbe.waitClosed()

	host.send(map[string]any{"t": "ready", "content": content})
	requireJSON(t, host.message(), map[string]any{"t": "sync-ready", "list": []any{hostID}})
	requireJSON(t, guest.message(), map[string]any{"t": "sync-ready", "list": []any{hostID}})
	guest.send(map[string]any{"t": "ready", "content": content})
	requireJSON(t, host.message(), map[string]any{"t": "sync-ready", "list": []any{hostID, guestID}})
	requireJSON(t, guest.message(), map[string]any{"t": "sync-ready", "list": []any{hostID, guestID}})
	host.send(map[string]any{"t": "start"})
	requireJSON(t, host.message(), map[string]any{"t": "sync-start"})
	requireJSON(t, guest.message(), map[string]any{"t": "sync-start"})
}

func TestKicksFrameSyncGuestAndAbortsStartedSession(t *testing.T) {
	env := newTestEnv(t, Config{})
	content := "1|nes|fceumm|4.2.3|4.2.3|" + strings.Repeat("b", 64)
	host, hostHi, _ := createRoom(t, env, "Host", map[string]any{
		"t": "auth", "pass": "", "gameId": "input-save-demo.nes", "sync": map[string]any{"content": content},
	})
	code := hostHi["room"].(string)
	guest, guestHi, _, _ := joinAndApprove(t, env, host, code, "Guest", map[string]any{
		"t": "auth", "pass": "", "sync": map[string]any{"content": content},
	})

	host.send(map[string]any{"t": "start"})
	requireJSON(t, guest.message(), map[string]any{"t": "sync-start"})
	requireJSON(t, host.message(), map[string]any{"t": "sync-start"})

	host.send(map[string]any{"t": "kick", "id": guestHi["id"]})
	requireJSON(t, guest.message(), map[string]any{"t": "err", "msg": "kicked"})
	guest.waitClosed()
	requireJSON(t, host.message(), map[string]any{"t": "sync-ready", "list": []any{}})
	requireJSON(t, host.message(), map[string]any{"t": "sync-abort", "msg": "peer-left"})
	requireField(t, host.message(), "n", 1)
}

func TestRelaysFlashFrameSyncInputEvents(t *testing.T) {
	env := newTestEnv(t, Config{})
	sha := strings.Repeat("a", 64)
	content := "1|flash|ruffle|0.8.0|xiaochao-ruffle-0.8.0-sync-1|" + sha
	host, hostHi, _ := createRoom(t, env, "Host", map[string]any{
		"t": "auth", "pass": "", "gameId": "gold-miner.swf", "gameName": "黄金矿工",
		"sync": map[string]any{"content": content},
		"game": map[string]any{"kind": "flash", "file": "gold-miner.swf", "name": "黄金矿工", "local": false, "storeCode": "1GYM-20M5-TTD3"},
	})
	requireField(t, hostHi, "mode", "frames")
	requireJSON(t, hostHi["game"], map[string]any{
		"kind": "flash", "file": "gold-miner.swf", "name": "黄金矿工", "local": false,
		"system": "", "tab": "flash", "sha256": sha, "storeCode": "1GYM-20M5-TTD3",
	})
	code := hostHi["room"].(string)

	guest := env.socket("/__play?mode=join&room=" + code + "&name=Guest")
	guest.send(map[string]any{"t": "auth", "pass": "", "sync": map[string]any{"room": true}})
	wait := guest.message()
	requireField(t, wait["game"].(map[string]any), "kind", "flash")
	requireField(t, wait["game"].(map[string]any), "storeCode", "1GYM-20M5-TTD3")
	requireField(t, wait["game"].(map[string]any), "sha256", sha)
	request := host.message()
	host.send(map[string]any{"t": "approve", "id": request["id"]})
	guestHi := guest.message()
	requireField(t, guestHi["game"].(map[string]any), "file", "gold-miner.swf")
	requireField(t, host.message(), "n", 2)
	requireField(t, guest.message(), "n", 2)
	guestID := guestHi["id"].(string)

	events := []any{
		map[string]any{"k": "key", "a": "down", "c": "KeyZ"},
		map[string]any{"k": "pointer", "a": "down", "x": 0.25, "y": 0.75, "id": 3},
	}
	guest.send(map[string]any{"t": "input", "tick": 12, "events": events, "round": 0})
	requireJSON(t, host.message(), map[string]any{"t": "input", "from": guestID, "tick": 12, "events": events, "round": 0})

	guest.send(map[string]any{"t": "input", "tick": 12, "events": []any{map[string]any{"k": "pointer", "a": "down", "x": 2, "y": 0.5, "id": 1}}, "round": 0})
	guest.send(map[string]any{"t": "input", "tick": 12, "events": []any{map[string]any{"k": "key", "a": "press", "c": "KeyZ"}}, "round": 0})
	guest.send(map[string]any{"t": "input", "tick": 12, "mask": 1, "round": 0})
	guest.send(map[string]any{"t": "input", "tick": 12, "events": []any{map[string]any{"k": "key", "a": "up", "c": "KeyZ"}}, "round": 0})
	requireJSON(t, host.message(), map[string]any{
		"t": "input", "from": guestID, "tick": 12,
		"events": []any{map[string]any{"k": "key", "a": "up", "c": "KeyZ"}}, "round": 0,
	})
}

func TestHashDoesNotConsumeInputBudgetAndThrottlingIsExplicit(t *testing.T) {
	env := newTestEnv(t, Config{})
	content := "1|nes|fceumm|4.2.3|2025-06-14|" + strings.Repeat("b", 64)
	host, hostHi, _ := createRoom(t, env, "Host", map[string]any{
		"t": "auth", "pass": "", "gameId": "input-save-demo.nes", "sync": map[string]any{"content": content},
	})
	code := hostHi["room"].(string)
	guest, guestHi, _, _ := joinAndApprove(t, env, host, code, "Guest", map[string]any{
		"t": "auth", "pass": "", "sync": map[string]any{"content": content},
	})
	requireField(t, guestHi, "mode", "frames")
	requireField(t, guestHi, "room", code)
	guestID := guestHi["id"].(string)

	for index := 0; index < 250; index++ {
		guest.send(map[string]any{"t": "hash", "tick": index, "hash": "abcd", "len": 10, "round": 0})
	}
	guest.send(map[string]any{"t": "input", "tick": 7, "mask": 1, "round": 0})
	for index := 0; index < 250; index++ {
		message := host.message()
		requireField(t, message, "t", "hash")
		requireField(t, message, "from", guestID)
		requireField(t, message, "tick", index)
	}
	requireJSON(t, host.message(), map[string]any{"t": "input", "from": guestID, "tick": 7, "mask": 1, "round": 0})

	for index := 0; index < 500; index++ {
		if !guest.trySend(map[string]any{"t": "input", "tick": 100 + index, "mask": 0, "round": 0}) {
			break
		}
	}
	requireJSON(t, guest.message(), map[string]any{"t": "err", "msg": "throttled"})
	guest.waitClosed()
	requireJSON(t, host.message(), map[string]any{"t": "input", "from": guestID, "tick": 100, "mask": 0, "round": 0})
}

func TestRequestedRoomCodeRejectCancelAndBye(t *testing.T) {
	env := newTestEnv(t, Config{})
	host := env.socket("/__play?mode=create&room=abc123&name=Host")
	host.send(map[string]any{"t": "auth", "pass": ""})
	requireField(t, host.message(), "room", "abc123")
	requireField(t, host.message(), "t", "peers")

	duplicate := env.socket("/__play?mode=create&room=abc123&name=Again")
	duplicate.send(map[string]any{"t": "auth", "pass": ""})
	requireJSON(t, duplicate.message(), map[string]any{"t": "err", "msg": "full"})
	duplicate.waitClosed()

	guest := env.socket("/__play?mode=join&room=ABC123&name=GuestA")
	guest.send(map[string]any{"t": "auth", "pass": ""})
	requireField(t, guest.message(), "t", "wait")
	request := host.message()
	requireField(t, request, "t", "joinreq")
	host.send(map[string]any{"t": "reject", "id": request["id"]})
	requireJSON(t, guest.message(), map[string]any{"t": "err", "msg": "rejected"})
	guest.waitClosed()
	host.expectNoMessage(80 * time.Millisecond)

	pending := env.socket("/__play?mode=join&room=abc123&name=GuestB")
	pending.send(map[string]any{"t": "auth", "pass": ""})
	requireField(t, pending.message(), "t", "wait")
	pendingRequest := host.message()
	pending.close()
	pending.waitClosed()
	requireJSON(t, host.message(), map[string]any{
		"t": "joinreq", "id": pendingRequest["id"], "name": "GuestB", "cancel": true,
	})

	guest3, _, _, extra := joinAndApprove(t, env, host, "abc123", "GuestC", map[string]any{"t": "auth", "pass": ""})
	_ = extra
	guest3.send(map[string]any{"t": "bye"})
	guest3.waitClosed()
	requireField(t, host.message(), "n", 1)

	waiting := env.socket("/__play?mode=join&room=abc123&name=Waiting")
	waiting.send(map[string]any{"t": "auth", "pass": ""})
	requireField(t, waiting.message(), "t", "wait")
	requireField(t, host.message(), "t", "joinreq")
	host.send(map[string]any{"t": "bye"})
	host.waitClosed()
	requireJSON(t, waiting.message(), map[string]any{"t": "err", "msg": "closed"})
	waiting.waitClosed()

	missing := env.socket("/__play?mode=join&room=abc123&name=Missing")
	missing.send(map[string]any{"t": "auth", "pass": ""})
	requireJSON(t, missing.message(), map[string]any{"t": "err", "msg": "join"})
	missing.waitClosed()
}

func TestRoomLimitsReturnFullAndThrottled(t *testing.T) {
	env := newTestEnv(t, Config{})
	host := env.socket("/__play?mode=create&room=full24&name=Host")
	host.send(map[string]any{"t": "auth", "pass": "", "gameId": "full.swf"})
	requireField(t, host.message(), "room", "full24")
	requireField(t, host.message(), "t", "peers")

	for index := 0; index < 3; index++ {
		guest := env.socket("/__play?mode=join&room=full24&name=Guest" + string(rune('0'+index)))
		guest.send(map[string]any{"t": "auth", "pass": ""})
		requireField(t, guest.message(), "t", "wait")
		request := host.message()
		host.send(map[string]any{"t": "approve", "id": request["id"]})
		requireField(t, guest.message(), "t", "hi")
		requireField(t, host.message(), "n", index+2)
		requireField(t, guest.message(), "n", index+2)
	}

	late := env.socket("/__play?mode=join&room=full24&name=Guest4")
	late.send(map[string]any{"t": "auth", "pass": ""})
	requireJSON(t, late.message(), map[string]any{"t": "err", "msg": "full"})
	late.waitClosed()

	probe := env.socket("/__play?mode=join&room=full24&name=Probe")
	probe.send(map[string]any{"t": "auth", "pass": "", "sync": map[string]any{"probe": true}})
	requireJSON(t, probe.message(), map[string]any{"t": "err", "msg": "full"})
	probe.waitClosed()

	pendingHost := env.socket("/__play?mode=create&room=wait24&name=PendingHost")
	pendingHost.send(map[string]any{"t": "auth", "pass": ""})
	requireField(t, pendingHost.message(), "room", "wait24")
	requireField(t, pendingHost.message(), "t", "peers")
	for index := 0; index < 3; index++ {
		guest := env.socket("/__play?mode=join&room=wait24&name=Pending" + string(rune('0'+index)))
		guest.send(map[string]any{"t": "auth", "pass": ""})
		requireField(t, guest.message(), "t", "wait")
		requireField(t, pendingHost.message(), "t", "joinreq")
	}
	overPending := env.socket("/__play?mode=join&room=wait24&name=Pending4")
	overPending.send(map[string]any{"t": "auth", "pass": ""})
	requireJSON(t, overPending.message(), map[string]any{"t": "err", "msg": "throttled"})
	overPending.waitClosed()
}
