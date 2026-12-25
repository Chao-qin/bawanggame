package main

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/gorilla/websocket"
)

type Config struct {
	Addr         string
	PlayTTL      time.Duration
	PingInterval time.Duration
	PongWait     time.Duration
	WriteTimeout time.Duration
	Logger       *slog.Logger
}

func defaultConfig() Config {
	host := os.Getenv("RELAY_HOST")
	if host == "" {
		host = "0.0.0.0"
	}
	port := os.Getenv("RELAY_PORT")
	if port == "" {
		port = "8097"
	}
	ttl := 30 * time.Minute
	if raw := os.Getenv("PLAY_TTL_MS"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed >= 100 {
			ttl = time.Duration(parsed) * time.Millisecond
		}
	}
	interval := 30 * time.Second
	if raw := os.Getenv("RELAY_PING_MS"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed >= 10 {
			interval = time.Duration(parsed) * time.Millisecond
		}
	}
	pongWait := 2 * interval
	if raw := os.Getenv("RELAY_PONG_MS"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed >= 20 {
			pongWait = time.Duration(parsed) * time.Millisecond
		}
	}
	logger := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelInfo}))
	return Config{
		Addr:         host + ":" + port,
		PlayTTL:      ttl,
		PingInterval: interval,
		PongWait:     pongWait,
		WriteTimeout: 10 * time.Second,
		Logger:       logger,
	}
}

func normalizeConfig(cfg Config) Config {
	if cfg.PingInterval <= 0 {
		cfg.PingInterval = 30 * time.Second
	}
	if cfg.PongWait <= 0 {
		cfg.PongWait = 2 * cfg.PingInterval
	}
	if cfg.PlayTTL <= 0 {
		cfg.PlayTTL = 30 * time.Minute
	}
	if cfg.WriteTimeout <= 0 {
		cfg.WriteTimeout = 10 * time.Second
	}
	if cfg.Logger == nil {
		cfg.Logger = slog.Default()
	}
	return cfg
}

type Server struct {
	cfg      Config
	logger   *slog.Logger
	upgrader websocket.Upgrader

	roomsMu sync.RWMutex
	rooms   map[string]*PlayRoom
	closed  bool

	lobby *LobbyHub

	connsMu  sync.Mutex
	conns    map[*wsConn]struct{}
	wg       sync.WaitGroup
	httpSrv  *http.Server
	listener net.Listener
}

func NewServer(cfg Config) *Server {
	cfg = normalizeConfig(cfg)
	server := &Server{
		cfg:    cfg,
		logger: cfg.Logger,
		upgrader: websocket.Upgrader{
			ReadBufferSize:  4096,
			WriteBufferSize: 4096,
			CheckOrigin:     func(*http.Request) bool { return true },
		},
		rooms: make(map[string]*PlayRoom),
		conns: make(map[*wsConn]struct{}),
	}
	server.lobby = newLobbyHub(server)
	server.wg.Add(1)
	go server.lobby.run()
	return server
}

func (s *Server) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/__play", s.handlePlayUpgrade)
	mux.HandleFunc("/__lobby", s.handleLobbyUpgrade)
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok"))
	})
	return mux
}

func (s *Server) trackConn(conn *wsConn) {
	s.connsMu.Lock()
	s.conns[conn] = struct{}{}
	s.connsMu.Unlock()
}

func (s *Server) untrackConn(conn *wsConn) {
	s.connsMu.Lock()
	delete(s.conns, conn)
	s.connsMu.Unlock()
}

func (s *Server) createRoom(requested string, auth playAuth) (*PlayRoom, bool) {
	s.roomsMu.Lock()
	defer s.roomsMu.Unlock()
	if s.closed {
		return nil, false
	}
	code := ""
	if validRoomCode(requested) {
		if _, exists := s.rooms[requested]; exists {
			return nil, false
		}
		code = requested
	} else {
		for {
			candidate := randomPlayCode()
			if _, exists := s.rooms[candidate]; !exists {
				code = candidate
				break
			}
		}
	}
	room := newPlayRoom(s, code)
	room.inbox <- cmdAuthCreate{conn: auth.conn, auth: auth}
	s.rooms[code] = room
	s.wg.Add(1)
	go room.run()
	return room, true
}

func (s *Server) findRoom(code string) *PlayRoom {
	s.roomsMu.RLock()
	room := s.rooms[code]
	s.roomsMu.RUnlock()
	return room
}

func (s *Server) removeRoom(code string, room *PlayRoom) {
	s.roomsMu.Lock()
	if s.rooms[code] == room {
		delete(s.rooms, code)
	}
	s.roomsMu.Unlock()
}

func (s *Server) handlePlayUpgrade(w http.ResponseWriter, r *http.Request) {
	ws, err := s.upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	conn := newWSConn(s, ws)
	s.trackConn(conn)
	go conn.writePump()
	s.servePlay(conn, r)
}

func (s *Server) handleLobbyUpgrade(w http.ResponseWriter, r *http.Request) {
	ws, err := s.upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	conn := newWSConn(s, ws)
	s.trackConn(conn)
	go conn.writePump()
	s.serveLobby(conn)
}

func (s *Server) servePlay(conn *wsConn, r *http.Request) {
	defer s.untrackConn(conn)
	defer conn.shutdown()
	conn.prepareRead(1024 * 1024)
	query := r.URL.Query()
	mode := "create"
	if query.Get("mode") == "join" {
		mode = "join"
	}
	requested := strings.ToLower(strings.TrimSpace(query.Get("room")))
	name := truncateRunes(strings.TrimSpace(query.Get("name")), 24)
	if name == "" {
		name = "Player-" + randomHex(2)
	}

	var room *PlayRoom
	authed := false
	for {
		messageType, data, err := conn.ws.ReadMessage()
		if err != nil {
			break
		}
		if messageType == websocket.BinaryMessage {
			if !authed || room == nil {
				continue
			}
			copied := append([]byte(nil), data...)
			room.post(cmdBinary{conn: conn, data: copied})
			continue
		}
		if messageType != websocket.TextMessage {
			continue
		}
		if len(data) > playMaxMessage {
			break
		}
		if !authed {
			message, ok := decodeObject(data)
			if !ok || message["t"] != "auth" {
				break
			}
			auth := parsePlayAuth(message, name, conn)
			authed = true
			if mode == "create" {
				created, ok := s.createRoom(requested, auth)
				if !ok {
					conn.failAndWait("full")
					break
				}
				room = created
				continue
			}
			target := s.findRoom(requested)
			if target == nil {
				conn.failAndWait("join")
				break
			}
			if auth.probe {
				// The room actor validates the password and answers; a probe never creates a pending request.
				target.post(cmdAuthProbe{conn: conn, auth: auth})
				continue
			}
			room = target
			room.post(cmdAuthJoin{conn: conn, auth: auth})
			continue
		}
		if room == nil {
			continue
		}
		message, ok := decodeObject(data)
		if !ok {
			break
		}
		room.post(cmdMessage{conn: conn, message: message})
	}
	if room != nil {
		room.post(cmdDisconnect{conn: conn})
	}
}

func decodeObject(data []byte) (map[string]any, bool) {
	var value any
	if err := json.Unmarshal(data, &value); err != nil {
		return nil, false
	}
	object, ok := value.(map[string]any)
	if !ok {
		return nil, false
	}
	return object, true
}

func (s *Server) start(addr string) error {
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}
	s.listener = listener
	s.httpSrv = &http.Server{Handler: s.routes()}
	go func() {
		if err := s.httpSrv.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
			s.logger.Error("relay serve failed", "error", err)
		}
	}()
	return nil
}

func (s *Server) address() string {
	if s.listener == nil {
		return ""
	}
	return s.listener.Addr().String()
}

func (s *Server) close() {
	s.roomsMu.Lock()
	if s.closed {
		s.roomsMu.Unlock()
		return
	}
	s.closed = true
	rooms := make([]*PlayRoom, 0, len(s.rooms))
	for code, room := range s.rooms {
		rooms = append(rooms, room)
		delete(s.rooms, code)
	}
	s.roomsMu.Unlock()
	if s.httpSrv != nil {
		_ = s.httpSrv.Close()
	}
	for _, room := range rooms {
		room.post(cmdShutdown{})
	}
	s.lobby.stop()
	s.connsMu.Lock()
	conns := make([]*wsConn, 0, len(s.conns))
	for conn := range s.conns {
		conns = append(conns, conn)
	}
	s.connsMu.Unlock()
	for _, conn := range conns {
		conn.shutdown()
	}
	s.wg.Wait()
}

func main() {
	cfg := defaultConfig()
	server := NewServer(cfg)
	if err := server.start(cfg.Addr); err != nil {
		cfg.Logger.Error("relay listen failed", "error", err)
		os.Exit(1)
	}
	cfg.Logger.Info("relay listening", "addr", server.address())
	signals := make(chan os.Signal, 1)
	signal.Notify(signals, syscall.SIGINT, syscall.SIGTERM)
	<-signals
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if server.httpSrv != nil {
		_ = server.httpSrv.Shutdown(ctx)
	}
	server.close()
}
