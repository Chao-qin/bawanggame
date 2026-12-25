package main

import (
	"sync"
	"sync/atomic"
	"time"

	"github.com/gorilla/websocket"
)

type outKind uint8

const (
	outText outKind = iota + 1
	outBinary
	outClose
)

type outFrame struct {
	kind outKind
	data []byte
}

// wsConn is the single-writer WebSocket envelope. Every producer enqueues frames; one write pump owns all writes,
// ping frames and the final close, so a slow client can never block a room goroutine.
type wsConn struct {
	server *Server
	ws     *websocket.Conn
	send   chan outFrame
	done   chan struct{}
	once   sync.Once
	queued atomic.Int64

	// Per-connection rate budgets, matching Node's closure state in handlePlay.
	inputBucket   *tokenBucket
	keyBucket     *tokenBucket
	pointerBucket *tokenBucket
}

func newWSConn(server *Server, ws *websocket.Conn) *wsConn {
	now := nowMs()
	return &wsConn{
		server:        server,
		ws:            ws,
		send:          make(chan outFrame, 256),
		done:          make(chan struct{}),
		inputBucket:   newTokenBucket(playInputBurst, playInputRate, now),
		keyBucket:     newTokenBucket(playKeyBurst, playKeyRate, now),
		pointerBucket: newTokenBucket(playPointerBurst, playPointerRate, now),
	}
}

func (c *wsConn) shutdown() {
	c.once.Do(func() {
		close(c.done)
		if c.ws != nil {
			_ = c.ws.Close()
		}
	})
}

func (c *wsConn) isClosed() bool {
	select {
	case <-c.done:
		return true
	default:
		return false
	}
}

func (c *wsConn) tryEnqueue(frame outFrame, dropIfFull bool) bool {
	if c.isClosed() {
		return false
	}
	if !dropIfFull && frame.kind != outClose && c.queued.Load() > playSendBufferLimit {
		c.shutdown()
		return false
	}
	size := int64(len(frame.data))
	if size > 0 {
		c.queued.Add(size)
	}
	select {
	case c.send <- frame:
		return true
	case <-c.done:
		if size > 0 {
			c.queued.Add(-size)
		}
		return false
	default:
		if size > 0 {
			c.queued.Add(-size)
		}
		if !dropIfFull {
			c.shutdown()
		}
		return false
	}
}

func (c *wsConn) sendJSON(value any) bool {
	return c.tryEnqueue(outFrame{kind: outText, data: encodeJSON(value)}, false)
}

func (c *wsConn) sendRawJSON(payload []byte) bool {
	return c.tryEnqueue(outFrame{kind: outText, data: payload}, false)
}

func (c *wsConn) sendJSONAndClose(value any) {
	if c.isClosed() {
		return
	}
	if !c.tryEnqueue(outFrame{kind: outText, data: encodeJSON(value)}, false) {
		return
	}
	c.tryEnqueue(outFrame{kind: outClose}, false)
}

func (c *wsConn) sendBinary(data []byte, dropIfFull bool) bool {
	if dropIfFull && c.queued.Load() > playGuestBufferLimit {
		return false
	}
	return c.tryEnqueue(outFrame{kind: outBinary, data: data}, dropIfFull)
}

func (c *wsConn) failAndWait(message string) {
	c.sendJSONAndClose(map[string]any{"t": "err", "msg": message})
	<-c.done
}

func (c *wsConn) writePump() {
	ticker := time.NewTicker(c.server.cfg.PingInterval)
	defer ticker.Stop()
	defer c.shutdown()
	writeTimeout := c.server.cfg.WriteTimeout
	for {
		select {
		case frame := <-c.send:
			switch frame.kind {
			case outClose:
				_ = c.ws.SetWriteDeadline(time.Now().Add(writeTimeout))
				_ = c.ws.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.CloseNormalClosure, ""), time.Now().Add(writeTimeout))
				return
			case outText, outBinary:
				_ = c.ws.SetWriteDeadline(time.Now().Add(writeTimeout))
				messageType := websocket.TextMessage
				if frame.kind == outBinary {
					messageType = websocket.BinaryMessage
				}
				err := c.ws.WriteMessage(messageType, frame.data)
				if len(frame.data) > 0 {
					c.queued.Add(-int64(len(frame.data)))
				}
				if err != nil {
					return
				}
			}
		case <-ticker.C:
			_ = c.ws.SetWriteDeadline(time.Now().Add(writeTimeout))
			if err := c.ws.WriteControl(websocket.PingMessage, nil, time.Now().Add(writeTimeout)); err != nil {
				return
			}
		case <-c.done:
			return
		}
	}
}

func (c *wsConn) prepareRead(readLimit int64) {
	c.ws.SetReadLimit(readLimit)
	c.ws.SetReadDeadline(time.Now().Add(c.server.cfg.PongWait))
	c.ws.SetPongHandler(func(string) error {
		return c.ws.SetReadDeadline(time.Now().Add(c.server.cfg.PongWait))
	})
}
