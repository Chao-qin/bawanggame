package main

import (
	"encoding/json"
	"sort"
	"strings"
	"sync"
	"time"
)

const lobbyMaxClients = 200

type lobbyJoin struct {
	conn     *wsConn
	accepted chan bool
}

type lobbyUpdate struct {
	code      string
	value     map[string]any // nil removes the public room
	broadcast bool
}

type lobbyLeave struct {
	conn *wsConn
}

type LobbyHub struct {
	srv      *Server
	joins    chan lobbyJoin
	leaves   chan lobbyLeave
	updates  chan lobbyUpdate
	done     chan struct{}
	stopOnce sync.Once
	clients  map[*wsConn]struct{}
	rooms    map[string]map[string]any
}

func newLobbyHub(srv *Server) *LobbyHub {
	return &LobbyHub{
		srv:     srv,
		joins:   make(chan lobbyJoin, 64),
		leaves:  make(chan lobbyLeave, 64),
		updates: make(chan lobbyUpdate, 4096),
		done:    make(chan struct{}),
		clients: make(map[*wsConn]struct{}),
		rooms:   make(map[string]map[string]any),
	}
}

func lobbyName(name string) string {
	cleaned := truncateRunes(strings.TrimSpace(name), 24)
	if cleaned == "" {
		return "玩家"
	}
	return cleaned
}

func (h *LobbyHub) snapshot() map[string]any {
	codes := make([]string, 0, len(h.rooms))
	for code := range h.rooms {
		codes = append(codes, code)
	}
	sort.Strings(codes)
	rooms := make([]any, 0, len(codes))
	players := 0
	openSeats := 0
	for _, code := range codes {
		room := h.rooms[code]
		rooms = append(rooms, room)
		if count, ok := room["count"].(int); ok {
			players += count
		}
		if maximum, ok := room["max"].(int); ok {
			if count, ok := room["count"].(int); ok && maximum > count {
				openSeats += maximum - count
			}
		}
	}
	return map[string]any{
		"t":     "lobby",
		"v":     1,
		"at":    time.Now().UnixMilli(),
		"rooms": rooms,
		"counts": map[string]int{
			"rooms":     len(rooms),
			"players":   players,
			"stream":    len(rooms),
			"openSeats": openSeats,
		},
	}
}

func (h *LobbyHub) broadcast() {
	if len(h.clients) == 0 {
		return
	}
	payload := encodeJSON(h.snapshot())
	for conn := range h.clients {
		if !conn.sendRawJSON(payload) {
			delete(h.clients, conn)
			conn.shutdown()
		}
	}
}

func (h *LobbyHub) run() {
	defer h.srv.wg.Done()
	for {
		select {
		case join := <-h.joins:
			if len(h.clients) >= lobbyMaxClients {
				join.accepted <- false
				continue
			}
			h.clients[join.conn] = struct{}{}
			join.conn.sendJSON(h.snapshot())
			join.accepted <- true
		case leave := <-h.leaves:
			delete(h.clients, leave.conn)
		case update := <-h.updates:
			if update.value == nil {
				delete(h.rooms, update.code)
			} else {
				h.rooms[update.code] = update.value
			}
			if update.broadcast {
				h.broadcast()
			}
		case <-h.done:
			return
		}
	}
}

func (h *LobbyHub) stop() {
	h.stopOnce.Do(func() {
		close(h.done)
	})
}

func (h *LobbyHub) update(code string, value map[string]any, broadcast bool) {
	select {
	case h.updates <- lobbyUpdate{code: code, value: value, broadcast: broadcast}:
	case <-h.done:
	}
}

func (s *Server) serveLobby(conn *wsConn) {
	defer s.untrackConn(conn)
	defer conn.shutdown()
	conn.prepareRead(1024)
	accepted := make(chan bool, 1)
	select {
	case s.lobby.joins <- lobbyJoin{conn: conn, accepted: accepted}:
	case <-s.lobby.done:
		return
	}
	if !<-accepted {
		return
	}
	defer func() {
		select {
		case s.lobby.leaves <- lobbyLeave{conn: conn}:
		case <-s.lobby.done:
		}
	}()
	var lastPingAt int64
	for {
		_, data, err := conn.ws.ReadMessage()
		if err != nil {
			break
		}
		if len(data) > 1024 {
			break
		}
		var value any
		if err := json.Unmarshal(data, &value); err != nil {
			break
		}
		message, ok := value.(map[string]any)
		if !ok || message["t"] != "ping" {
			continue
		}
		now := nowMs()
		if now-lastPingAt < 1000 {
			continue
		}
		lastPingAt = now
		conn.sendJSON(map[string]any{"t": "pong", "at": now})
	}
}
