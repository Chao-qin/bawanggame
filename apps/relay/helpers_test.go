package main

import (
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

type testEnv struct {
	t        *testing.T
	server   *Server
	wsBase   string
	httpBase string
	clients  []*testClient
}

type testClient struct {
	t        *testing.T
	conn     *websocket.Conn
	msgs     chan map[string]any
	bins     chan []byte
	closed   chan struct{}
	closeOne sync.Once
	writeMu  sync.Mutex
}

func newTestEnv(t *testing.T, cfg Config) *testEnv {
	t.Helper()
	if cfg.Logger == nil {
		cfg.Logger = slog.New(slog.NewTextHandler(io.Discard, nil))
	}
	srv := NewServer(cfg)
	if err := srv.start("127.0.0.1:0"); err != nil {
		t.Fatalf("start relay: %v", err)
	}
	addr := srv.address()
	env := &testEnv{
		t:        t,
		server:   srv,
		wsBase:   "ws://" + addr,
		httpBase: "http://" + addr,
	}
	t.Cleanup(func() {
		for _, client := range env.clients {
			client.terminate()
		}
		srv.close()
	})
	return env
}

func (e *testEnv) socket(path string) *testClient {
	return e.socketWithPong(path, true)
}

func (e *testEnv) socketWithPong(path string, respondPong bool) *testClient {
	e.t.Helper()
	dialer := websocket.Dialer{HandshakeTimeout: 5 * time.Second}
	conn, response, err := dialer.Dial(e.wsBase+path, nil)
	if err != nil {
		status := ""
		if response != nil {
			status = fmt.Sprintf(" (status %s)", response.Status)
		}
		e.t.Fatalf("dial %s: %v%s", path, err, status)
	}
	client := &testClient{
		t:      e.t,
		conn:   conn,
		msgs:   make(chan map[string]any, 4096),
		bins:   make(chan []byte, 256),
		closed: make(chan struct{}),
	}
	if !respondPong {
		conn.SetPingHandler(func(string) error { return nil })
	}
	e.clients = append(e.clients, client)
	go client.readLoop()
	return client
}

func (c *testClient) markClosed() {
	c.closeOne.Do(func() { close(c.closed) })
}

func (c *testClient) readLoop() {
	defer c.markClosed()
	for {
		messageType, data, err := c.conn.ReadMessage()
		if err != nil {
			return
		}
		switch messageType {
		case websocket.TextMessage:
			var message map[string]any
			if err := json.Unmarshal(data, &message); err != nil {
				continue
			}
			c.msgs <- message
		case websocket.BinaryMessage:
			copied := append([]byte(nil), data...)
			c.bins <- copied
		}
	}
}

func (c *testClient) send(message any) {
	c.t.Helper()
	payload, err := json.Marshal(message)
	if err != nil {
		c.t.Fatalf("encode message: %v", err)
	}
	c.sendRaw(payload)
}

func (c *testClient) trySend(message any) bool {
	payload, err := json.Marshal(message)
	if err != nil {
		return false
	}
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	return c.conn.WriteMessage(websocket.TextMessage, payload) == nil
}

func (c *testClient) sendRaw(payload []byte) {
	c.t.Helper()
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	if err := c.conn.WriteMessage(websocket.TextMessage, payload); err != nil {
		c.t.Fatalf("write text: %v", err)
	}
}

func (c *testClient) sendBinary(data []byte) {
	c.t.Helper()
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	if err := c.conn.WriteMessage(websocket.BinaryMessage, data); err != nil {
		c.t.Fatalf("write binary: %v", err)
	}
}

func (c *testClient) message() map[string]any {
	c.t.Helper()
	timer := time.NewTimer(5 * time.Second)
	defer timer.Stop()
	for {
		select {
		case message := <-c.msgs:
			return message
		case <-c.closed:
			select {
			case message := <-c.msgs:
				return message
			default:
				c.t.Fatalf("connection closed while waiting for a message")
			}
		case <-timer.C:
			c.t.Fatalf("timed out waiting for a message")
		}
	}
}

func (c *testClient) binary() []byte {
	c.t.Helper()
	timer := time.NewTimer(5 * time.Second)
	defer timer.Stop()
	for {
		select {
		case data := <-c.bins:
			return data
		case <-c.closed:
			select {
			case data := <-c.bins:
				return data
			default:
				c.t.Fatalf("connection closed while waiting for a binary frame")
			}
		case <-timer.C:
			c.t.Fatalf("timed out waiting for a binary frame")
		}
	}
}

func (c *testClient) expectNoMessage(delay time.Duration) {
	c.t.Helper()
	select {
	case message := <-c.msgs:
		c.t.Fatalf("unexpected message: %#v", message)
	case <-time.After(delay):
	}
}

func (c *testClient) expectNoBinary(delay time.Duration) {
	c.t.Helper()
	select {
	case data := <-c.bins:
		c.t.Fatalf("unexpected binary frame (%d bytes)", len(data))
	case <-time.After(delay):
	}
}

func (c *testClient) waitClosed() {
	c.t.Helper()
	select {
	case <-c.closed:
	case <-time.After(5 * time.Second):
		c.t.Fatalf("timed out waiting for the connection to close")
	}
}

func (c *testClient) isClosed() bool {
	select {
	case <-c.closed:
		return true
	default:
		return false
	}
}

func (c *testClient) close() {
	_ = c.conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.CloseNormalClosure, ""), time.Now().Add(time.Second))
	_ = c.conn.Close()
}

func (c *testClient) terminate() {
	_ = c.conn.Close()
}

func (c *testClient) nextLobby(predicate func(map[string]any) bool) map[string]any {
	c.t.Helper()
	for {
		message := c.message()
		if message["t"] == "lobby" && predicate(message) {
			return message
		}
	}
}

func (e *testEnv) healthzStatus() int {
	e.t.Helper()
	response, err := http.Get(e.httpBase + "/healthz")
	if err != nil {
		e.t.Fatalf("healthz request: %v", err)
	}
	defer response.Body.Close()
	return response.StatusCode
}

func requireJSON(t *testing.T, got any, want any) {
	t.Helper()
	gotBytes, err := json.Marshal(got)
	if err != nil {
		t.Fatalf("encode got value: %v", err)
	}
	wantBytes, err := json.Marshal(want)
	if err != nil {
		t.Fatalf("encode want value: %v", err)
	}
	if string(gotBytes) != string(wantBytes) {
		t.Fatalf("JSON mismatch:\n got: %s\nwant: %s", gotBytes, wantBytes)
	}
}

func requireField(t *testing.T, message map[string]any, key string, want any) {
	t.Helper()
	got, ok := message[key]
	if !ok {
		t.Fatalf("message has no field %q: %#v", key, message)
	}
	requireJSON(t, got, want)
}

func requireTrue(t *testing.T, condition bool, format string, args ...any) {
	t.Helper()
	if !condition {
		t.Fatalf(format, args...)
	}
}

func jsonString(t *testing.T, value any) string {
	t.Helper()
	encoded, err := json.Marshal(value)
	if err != nil {
		t.Fatalf("encode JSON string: %v", err)
	}
	return string(encoded)
}

func testLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(io.Discard, nil))
}
