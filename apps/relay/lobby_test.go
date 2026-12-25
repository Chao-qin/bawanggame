package main

import (
	"strings"
	"testing"
	"time"
)

func findPublicRoom(t *testing.T, message map[string]any, code string) map[string]any {
	t.Helper()
	rooms, ok := message["rooms"].([]any)
	if !ok {
		t.Fatalf("lobby message has no rooms array: %#v", message)
	}
	for _, item := range rooms {
		room, ok := item.(map[string]any)
		if ok && room["id"] == code {
			return room
		}
	}
	return nil
}

func TestLobbyListsPublicOpenRoomsUpdatesLiveAndHidesSecrets(t *testing.T) {
	env := newTestEnv(t, Config{})
	secretHost, secretHi, _ := createRoom(t, env, "SecretHost", map[string]any{
		"t": "auth", "pass": "9999", "gameId": "secret.swf",
	})
	secretCode := secretHi["room"].(string)
	_ = secretHost

	lobby := env.socket("/__lobby")
	initial := lobby.message()
	requireField(t, initial, "t", "lobby")
	requireField(t, initial, "v", 1)
	requireField(t, initial, "rooms", []any{})
	requireField(t, initial, "counts", map[string]any{"rooms": 0, "players": 0, "stream": 0, "openSeats": 0})
	hiddenPayload := jsonString(t, initial)
	requireTrue(t, !strings.Contains(hiddenPayload, secretCode), "private room code leaked in lobby: %s", hiddenPayload)
	requireTrue(t, !strings.Contains(hiddenPayload, "9999"), "private room password leaked in lobby: %s", hiddenPayload)
	requireTrue(t, !strings.Contains(hiddenPayload, "127.0.0.1"), "server address leaked in lobby: %s", hiddenPayload)
	requireTrue(t, !strings.Contains(hiddenPayload, "pass"), "password field leaked in lobby: %s", hiddenPayload)

	lobby.send(map[string]any{"t": "ping"})
	requireField(t, lobby.message(), "t", "pong")

	streamHost, streamHi, _ := createRoom(t, env, "StreamHost", map[string]any{
		"t": "auth", "pass": "", "gameId": "demo.swf", "gameName": "  Demo Game  ",
	})
	code := streamHi["room"].(string)
	streamed := lobby.nextLobby(func(message map[string]any) bool {
		return findPublicRoom(t, message, code) != nil
	})
	streamRoom := findPublicRoom(t, streamed, code)
	requireField(t, streamRoom, "mode", "stream")
	requireField(t, streamRoom, "id", code)
	requireField(t, streamRoom, "count", 1)
	requireField(t, streamRoom, "max", 4)
	requireField(t, streamRoom, "pending", 0)
	requireField(t, streamRoom, "game", "demo.swf")
	requireField(t, streamRoom, "gameName", "Demo Game")
	requireField(t, streamRoom, "players", []any{map[string]any{"name": "StreamHost", "role": "host"}})
	_, createdAtNumber := streamRoom["createdAt"].(float64)
	requireTrue(t, createdAtNumber, "createdAt must be a finite number")
	requireField(t, streamed, "counts", map[string]any{"rooms": 1, "players": 1, "stream": 1, "openSeats": 3})
	streamedPayload := jsonString(t, streamed)
	requireTrue(t, !strings.Contains(streamedPayload, "pass"), "lobby leaked password fields: %s", streamedPayload)
	requireTrue(t, !strings.Contains(streamedPayload, "__bt"), "lobby leaked bt routes: %s", streamedPayload)

	streamGuest := env.socket("/__play?mode=join&room=" + code + "&name=StreamGuest")
	streamGuest.send(map[string]any{"t": "auth", "pass": ""})
	requireField(t, streamGuest.message(), "t", "wait")
	request := streamHost.message()
	requireField(t, request, "t", "joinreq")
	pending := lobby.nextLobby(func(message map[string]any) bool {
		room := findPublicRoom(t, message, code)
		return room != nil && room["pending"] == float64(1)
	})
	requireField(t, findPublicRoom(t, pending, code), "count", 1)

	streamHost.send(map[string]any{"t": "approve", "id": request["id"]})
	requireField(t, streamGuest.message(), "t", "hi")
	requireField(t, streamHost.message(), "n", 2)
	requireField(t, streamGuest.message(), "n", 2)
	approved := lobby.nextLobby(func(message map[string]any) bool {
		room := findPublicRoom(t, message, code)
		return room != nil && room["count"] == float64(2)
	})
	approvedRoom := findPublicRoom(t, approved, code)
	requireField(t, approvedRoom, "count", 2)
	requireField(t, approvedRoom, "pending", 0)
	requireField(t, approvedRoom, "players", []any{
		map[string]any{"name": "StreamHost", "role": "host"},
		map[string]any{"name": "StreamGuest", "role": "guest"},
	})

	streamHost.close()
	streamHost.waitClosed()
	closed := lobby.nextLobby(func(message map[string]any) bool {
		return findPublicRoom(t, message, code) == nil
	})
	requireField(t, closed, "rooms", []any{})
	requireField(t, closed, "counts", map[string]any{"rooms": 0, "players": 0, "stream": 0, "openSeats": 0})
}

func TestLobbyHidesFullRoomWhileKeepingOtherPublicRooms(t *testing.T) {
	env := newTestEnv(t, Config{})
	lobby := env.socket("/__lobby")
	requireField(t, lobby.message(), "t", "lobby")

	openHost, openHi, _ := createRoom(t, env, "OpenHost", map[string]any{
		"t": "auth", "pass": "", "gameId": "open.swf", "gameName": "Open Game",
	})
	openCode := openHi["room"].(string)
	fullHost, fullHi, _ := createRoom(t, env, "FullHost", map[string]any{
		"t": "auth", "pass": "", "gameId": "full.swf",
	})
	fullCode := fullHi["room"].(string)
	_ = openHost
	lobby.nextLobby(func(message map[string]any) bool {
		rooms, _ := message["rooms"].([]any)
		return len(rooms) == 2
	})

	for index := 0; index < 3; index++ {
		guest := env.socket("/__play?mode=join&room=" + fullCode + "&name=Guest" + string(rune('0'+index)))
		guest.send(map[string]any{"t": "auth", "pass": ""})
		requireField(t, guest.message(), "t", "wait")
		request := fullHost.message()
		fullHost.send(map[string]any{"t": "approve", "id": request["id"]})
		requireField(t, guest.message(), "t", "hi")
		requireField(t, fullHost.message(), "t", "peers")
		requireField(t, guest.message(), "t", "peers")
	}

	full := lobby.nextLobby(func(message map[string]any) bool {
		return findPublicRoom(t, message, fullCode) == nil
	})
	requireField(t, full, "rooms", []any{
		map[string]any{
			"mode": "stream", "id": openCode, "count": 1, "max": 4, "pending": 0,
			"game": "open.swf", "gameName": "Open Game",
			"players":   []any{map[string]any{"name": "OpenHost", "role": "host"}},
			"createdAt": findPublicRoom(t, full, openCode)["createdAt"],
		},
	})
	requireField(t, full, "counts", map[string]any{"rooms": 1, "players": 1, "stream": 1, "openSeats": 3})
	requireTrue(t, !strings.Contains(jsonString(t, full), fullCode), "full room code leaked in lobby")
}

func TestLobbyClosesMalformedTrafficWithoutAffectingDirectory(t *testing.T) {
	env := newTestEnv(t, Config{})
	lobby := env.socket("/__lobby")
	requireField(t, lobby.message(), "t", "lobby")
	lobby.send(map[string]any{"t": "ping"})
	requireField(t, lobby.message(), "t", "pong")

	broken := env.socket("/__lobby")
	requireField(t, broken.message(), "t", "lobby")
	broken.sendRaw([]byte("not-json"))
	broken.waitClosed()

	validPrimitive := env.socket("/__lobby")
	requireField(t, validPrimitive.message(), "t", "lobby")
	validPrimitive.sendRaw([]byte(`"hello"`))
	validPrimitive.send(map[string]any{"t": "ping"})
	requireField(t, validPrimitive.message(), "t", "pong")
	requireTrue(t, !validPrimitive.isClosed(), "valid non-object lobby JSON should be ignored")

	oversized := env.socket("/__lobby")
	requireField(t, oversized.message(), "t", "lobby")
	oversized.sendRaw([]byte(strings.Repeat("x", 1025)))
	oversized.waitClosed()

	healthy := env.socket("/__lobby")
	healthySnapshot := healthy.message()
	requireField(t, healthySnapshot, "t", "lobby")
	requireField(t, healthySnapshot, "v", 1)
	requireField(t, healthySnapshot, "rooms", []any{})
	requireField(t, healthySnapshot, "counts", map[string]any{"rooms": 0, "players": 0, "stream": 0, "openSeats": 0})
}

func TestLobbyPingThrottle(t *testing.T) {
	env := newTestEnv(t, Config{})
	lobby := env.socket("/__lobby")
	requireField(t, lobby.message(), "t", "lobby")
	lobby.send(map[string]any{"t": "ping"})
	requireField(t, lobby.message(), "t", "pong")
	lobby.send(map[string]any{"t": "ping"})
	lobby.expectNoMessage(120 * time.Millisecond)
	time.Sleep(1000 * time.Millisecond)
	lobby.send(map[string]any{"t": "ping"})
	requireField(t, lobby.message(), "t", "pong")
}
