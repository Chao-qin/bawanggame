package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"math"
	"regexp"
	"strings"
	"time"
)

const (
	playMaxGuests           = 3
	playMaxMessage          = 64 * 1024
	playMaxFrame            = 256 * 1024
	playMediaBytesPerSecond = 1536 * 1024
	playMediaBurst          = 2 * 1024 * 1024
	playMediaMinIntervalMs  = 20
	playSendBufferLimit     = 1024 * 1024
	playGuestBufferLimit    = 512 * 1024
	playKeyBurst            = 120
	playKeyRate             = 60
	playPointerBurst        = 240
	playPointerRate         = 120
	playInputBurst          = 480
	playInputRate           = 240
)

var (
	roomCodePattern  = regexp.MustCompile(`^[a-z0-9]{6}$`)
	keyCodePattern   = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9]{0,39}$`)
	hashPattern      = regexp.MustCompile(`(?i)^[0-9a-f]{1,80}$`)
	shaPattern       = regexp.MustCompile(`(?i)^[0-9a-f]{64}$`)
	storeCodePattern = regexp.MustCompile(`^[A-Za-z0-9-]{1,64}$`)
)

type PlayGame struct {
	Kind      string `json:"kind"`
	File      string `json:"file"`
	Name      string `json:"name"`
	Local     bool   `json:"local"`
	System    string `json:"system"`
	Tab       string `json:"tab"`
	SHA256    string `json:"sha256"`
	StoreCode string `json:"storeCode"`
}

type playAuth struct {
	conn        *wsConn
	name        string
	pass        string
	gameID      string
	gameName    string
	syncContent string
	joinRoom    bool
	probe       bool
	message     map[string]any
}

type playPeer struct {
	conn *wsConn
	id   string
	name string
	role string
}

type pendingPeer struct {
	conn *wsConn
	id   string
	name string
}

type roomCmd interface{}

type cmdAuthCreate struct {
	conn *wsConn
	auth playAuth
}

type cmdAuthJoin struct {
	conn *wsConn
	auth playAuth
}

type cmdAuthProbe struct {
	conn *wsConn
	auth playAuth
}

type cmdMessage struct {
	conn    *wsConn
	message map[string]any
}

type cmdBinary struct {
	conn *wsConn
	data []byte
}

type cmdDisconnect struct {
	conn *wsConn
}

type cmdTTL struct{}
type cmdShutdown struct{}

type PlayRoom struct {
	srv   *Server
	code  string
	done  chan struct{}
	inbox chan roomCmd

	mode        string
	syncContent string
	game        PlayGame
	launched    bool
	started     bool
	ready       map[string]bool
	readyOrder  []string
	passHash    string
	gameID      string
	gameName    string
	createdAt   int64
	host        *playPeer
	guests      map[string]*playPeer
	guestOrder  []string
	pending     map[string]*pendingPeer

	lastActive    int64
	timer         *time.Timer
	mediaTokens   float64
	mediaRefilled int64
	lastMediaAt   int64
	closed        bool
}

func newPlayRoom(srv *Server, code string) *PlayRoom {
	now := nowMs()
	return &PlayRoom{
		srv:           srv,
		code:          code,
		done:          make(chan struct{}),
		inbox:         make(chan roomCmd, 256),
		ready:         make(map[string]bool),
		guests:        make(map[string]*playPeer),
		pending:       make(map[string]*pendingPeer),
		mediaTokens:   playMediaBurst,
		mediaRefilled: now,
		lastMediaAt:   0,
	}
}

func (r *PlayRoom) post(cmd roomCmd) bool {
	if r == nil {
		return false
	}
	select {
	case r.inbox <- cmd:
		return true
	case <-r.done:
		return false
	}
}

func (r *PlayRoom) run() {
	defer r.srv.wg.Done()
	defer close(r.done)
	for {
		select {
		case cmd := <-r.inbox:
			if r.apply(cmd) {
				return
			}
		}
	}
}

func (r *PlayRoom) apply(cmd roomCmd) bool {
	switch c := cmd.(type) {
	case cmdAuthCreate:
		r.authCreate(c)
		return false
	case cmdAuthJoin:
		r.authJoin(c)
		return false
	case cmdAuthProbe:
		r.authProbe(c)
		return false
	case cmdMessage:
		r.handleMessage(c)
		return false
	case cmdBinary:
		r.handleBinary(c)
		return false
	case cmdDisconnect:
		return r.handleDisconnect(c.conn)
	case cmdTTL:
		if r.closed {
			return true
		}
		elapsed := nowMs() - r.lastActive
		ttl := r.srv.cfg.PlayTTL
		if elapsed >= ttl.Milliseconds() {
			return r.closeRoom("closed")
		}
		if r.timer != nil {
			r.timer.Stop()
		}
		remaining := ttl - time.Duration(elapsed)*time.Millisecond
		r.timer = time.AfterFunc(remaining, func() {
			r.post(cmdTTL{})
		})
		return false
	case cmdShutdown:
		return r.closeRoom("closed")
	}
	return false
}

func (r *PlayRoom) touch() {
	r.lastActive = nowMs()
	if r.timer != nil {
		r.timer.Stop()
	}
	r.timer = time.AfterFunc(r.srv.cfg.PlayTTL, func() {
		r.post(cmdTTL{})
	})
}

func (r *PlayRoom) closeRoom(message string) bool {
	if r.closed {
		return true
	}
	r.closed = true
	if r.timer != nil {
		r.timer.Stop()
		r.timer = nil
	}
	r.srv.removeRoom(r.code, r)
	r.publishLobby()
	errMessage := map[string]any{"t": "err", "msg": message}
	if r.host != nil {
		r.host.conn.sendJSONAndClose(errMessage)
	}
	for _, id := range r.guestOrder {
		if guest := r.guests[id]; guest != nil {
			guest.conn.sendJSONAndClose(errMessage)
		}
	}
	for _, pending := range r.pending {
		pending.conn.sendJSONAndClose(errMessage)
	}
	r.host = nil
	r.guests = make(map[string]*playPeer)
	r.guestOrder = nil
	r.pending = make(map[string]*pendingPeer)
	return true
}

func (r *PlayRoom) authCreate(cmd cmdAuthCreate) {
	auth := cmd.auth
	now := nowMs()
	if auth.syncContent != "" {
		r.mode = "frames"
	} else {
		r.mode = "stream"
	}
	r.syncContent = auth.syncContent
	r.game = parsePlayGame(auth.message, auth.gameID, auth.gameName, auth.syncContent)
	if auth.pass != "" {
		r.passHash = playPasswordHash(auth.pass)
	}
	r.gameID = auth.gameID
	r.gameName = auth.gameName
	r.createdAt = now
	r.lastActive = now
	r.lastMediaAt = 0
	r.mediaTokens = playMediaBurst
	r.mediaRefilled = now
	r.host = &playPeer{conn: auth.conn, id: randomHex(6), name: auth.name, role: "host"}
	hi := map[string]any{
		"t":      "hi",
		"id":     r.host.id,
		"role":   "host",
		"room":   r.code,
		"gameId": r.gameID,
		"mode":   r.mode,
		"ice":    nil,
	}
	if r.mode == "frames" {
		hi["game"] = r.game
	}
	auth.conn.sendJSON(hi)
	r.broadcastPeers()
	r.touch()
}

func (r *PlayRoom) failConn(conn *wsConn, message string) {
	conn.sendJSONAndClose(map[string]any{"t": "err", "msg": message})
}

func (r *PlayRoom) authJoin(cmd cmdAuthJoin) {
	auth := cmd.auth
	if r.closed {
		r.failConn(cmd.conn, "join")
		return
	}
	if r.passHash != "" && r.passHash != playPasswordHash(auth.pass) {
		r.failConn(cmd.conn, "join")
		return
	}
	if auth.joinRoom {
		if r.mode != "frames" {
			r.failConn(cmd.conn, "notframes")
			return
		}
		if r.launched || r.started {
			r.failConn(cmd.conn, "started")
			return
		}
	} else if r.mode == "frames" {
		if auth.syncContent == "" {
			r.failConn(cmd.conn, "isframes")
			return
		}
		if auth.syncContent != r.syncContent {
			r.failConn(cmd.conn, "mismatch")
			return
		}
		if r.launched || r.started {
			r.failConn(cmd.conn, "started")
			return
		}
	} else if auth.syncContent != "" {
		r.failConn(cmd.conn, "notframes")
		return
	}
	if len(r.guests) >= playMaxGuests {
		r.failConn(cmd.conn, "full")
		return
	}
	if len(r.pending) >= 3 {
		r.failConn(cmd.conn, "throttled")
		return
	}
	pending := &pendingPeer{conn: cmd.conn, id: randomHex(6), name: auth.name}
	r.pending[pending.id] = pending
	if r.host != nil {
		r.host.conn.sendJSON(map[string]any{"t": "joinreq", "id": pending.id, "name": pending.name})
	}
	wait := map[string]any{"t": "wait"}
	if r.mode == "frames" {
		wait["game"] = r.game
	}
	cmd.conn.sendJSON(wait)
	r.publishLobby()
	r.touch()
}

func (r *PlayRoom) authProbe(cmd cmdAuthProbe) {
	if r.closed {
		r.failConn(cmd.conn, "join")
		return
	}
	if r.passHash != "" && r.passHash != playPasswordHash(cmd.auth.pass) {
		r.failConn(cmd.conn, "join")
		return
	}
	if r.mode == "frames" && (r.launched || r.started) {
		r.failConn(cmd.conn, "started")
		return
	}
	if len(r.guests) >= playMaxGuests {
		r.failConn(cmd.conn, "full")
		return
	}
	cmd.conn.sendJSONAndClose(map[string]any{"t": "probe", "mode": r.mode})
}

func (r *PlayRoom) senderFor(conn *wsConn) *playPeer {
	if r.host != nil && r.host.conn == conn {
		return r.host
	}
	for _, id := range r.guestOrder {
		if guest := r.guests[id]; guest != nil && guest.conn == conn {
			return guest
		}
	}
	return nil
}

func (r *PlayRoom) pendingFor(conn *wsConn) *pendingPeer {
	for _, pending := range r.pending {
		if pending.conn == conn {
			return pending
		}
	}
	return nil
}

func (r *PlayRoom) syncReadyList() []string {
	present := make(map[string]bool, 1+len(r.guests))
	if r.host != nil {
		present[r.host.id] = true
	}
	for id := range r.guests {
		present[id] = true
	}
	filtered := make([]string, 0, len(r.readyOrder))
	kept := make(map[string]bool, len(r.readyOrder))
	for _, id := range r.readyOrder {
		if present[id] && r.ready[id] && !kept[id] {
			filtered = append(filtered, id)
			kept[id] = true
			continue
		}
		delete(r.ready, id)
	}
	r.readyOrder = filtered
	return append([]string{}, filtered...)
}

func (r *PlayRoom) broadcastEveryone(message any) {
	if r.host != nil {
		r.host.conn.sendJSON(message)
	}
	for _, id := range r.guestOrder {
		if guest := r.guests[id]; guest != nil {
			guest.conn.sendJSON(message)
		}
	}
}

func (r *PlayRoom) broadcastOthers(sender *playPeer, message any) {
	if r.host != nil && r.host != sender {
		r.host.conn.sendJSON(message)
	}
	for _, id := range r.guestOrder {
		if guest := r.guests[id]; guest != nil && guest != sender {
			guest.conn.sendJSON(message)
		}
	}
}

func (r *PlayRoom) broadcastPeers() {
	list := make([]any, 0, 1+len(r.guests))
	if r.host != nil {
		list = append(list, map[string]any{"id": r.host.id, "name": r.host.name, "role": "host"})
	}
	for _, id := range r.guestOrder {
		if guest := r.guests[id]; guest != nil {
			list = append(list, map[string]any{"id": guest.id, "name": guest.name, "role": "guest"})
		}
	}
	message := map[string]any{"t": "peers", "n": len(list), "list": list}
	if r.host != nil {
		r.host.conn.sendJSON(message)
	}
	for _, id := range r.guestOrder {
		if guest := r.guests[id]; guest != nil {
			guest.conn.sendJSON(message)
		}
	}
	r.publishLobby()
}

func (r *PlayRoom) publishLobby() {
	r.publishLobbyState(true)
}

func (r *PlayRoom) publishLobbyState(broadcast bool) {
	flashRoom := r.mode == "frames" && r.game.Kind == "flash"
	var value map[string]any
	if !r.closed && r.host != nil && r.passHash == "" && len(r.guests) < playMaxGuests && !r.launched && !r.started && (r.mode == "stream" || flashRoom) {
		gameName := r.gameName
		game := truncateRunes(r.gameID, 120)
		if flashRoom {
			game = truncateRunes(r.game.File, 120)
			gameName = r.game.Name
		}
		players := make([]any, 0, 1+len(r.guests))
		players = append(players, map[string]string{"name": lobbyName(r.host.name), "role": "host"})
		for _, id := range r.guestOrder {
			if guest := r.guests[id]; guest != nil {
				players = append(players, map[string]string{"name": lobbyName(guest.name), "role": "guest"})
			}
		}
		value = map[string]any{
			"mode":      "stream",
			"id":        r.code,
			"count":     1 + len(r.guests),
			"max":       1 + playMaxGuests,
			"pending":   len(r.pending),
			"createdAt": r.createdAt,
			"game":      game,
			"gameName":  gameName,
			"players":   players,
		}
	}
	r.srv.lobby.update(r.code, value, broadcast)
}

func (r *PlayRoom) removeGuestLeft(id string) {
	if _, ok := r.guests[id]; !ok {
		return
	}
	delete(r.guests, id)
	for index, value := range r.guestOrder {
		if value == id {
			r.guestOrder = append(r.guestOrder[:index], r.guestOrder[index+1:]...)
			break
		}
	}
	if r.mode == "frames" {
		delete(r.ready, id)
		r.broadcastEveryone(map[string]any{"t": "sync-ready", "list": r.syncReadyList()})
		if r.started {
			r.started = false
			r.broadcastEveryone(map[string]any{"t": "sync-abort", "msg": "peer-left"})
		}
	}
	r.broadcastPeers()
}

func (r *PlayRoom) approve(conn *wsConn, message map[string]any) {
	if r.host == nil || r.host.conn != conn {
		return
	}
	pendingID := jsString(message["id"])
	pending, ok := r.pending[pendingID]
	if !ok {
		return
	}
	delete(r.pending, pendingID)
	if r.mode == "frames" && (r.started || r.launched) {
		pending.conn.sendJSONAndClose(map[string]any{"t": "err", "msg": "started"})
		r.publishLobby()
		return
	}
	if len(r.guests) >= playMaxGuests {
		pending.conn.sendJSON(map[string]any{"t": "err", "msg": "full"})
		r.publishLobby()
		return
	}
	guest := &playPeer{conn: pending.conn, id: pending.id, name: pending.name, role: "guest"}
	r.guests[guest.id] = guest
	r.guestOrder = append(r.guestOrder, guest.id)
	hi := map[string]any{
		"t":      "hi",
		"id":     guest.id,
		"role":   "guest",
		"room":   r.code,
		"gameId": r.gameID,
		"mode":   r.mode,
		"ice":    nil,
	}
	if r.mode == "frames" {
		hi["game"] = r.game
	}
	guest.conn.sendJSON(hi)
	r.broadcastPeers()
}

func (r *PlayRoom) handleDisconnect(conn *wsConn) bool {
	if r.closed {
		return true
	}
	if r.host != nil && r.host.conn == conn {
		return r.closeRoom("closed")
	}
	cancelled := false
	var cancelledID, cancelledName string
	for id, pending := range r.pending {
		if pending.conn == conn {
			cancelledID = id
			cancelledName = pending.name
			delete(r.pending, id)
			cancelled = true
			break
		}
	}
	if cancelled {
		if r.host != nil {
			r.host.conn.sendJSON(map[string]any{"t": "joinreq", "id": cancelledID, "name": cancelledName, "cancel": true})
		}
		r.publishLobby()
	}
	for _, id := range append([]string(nil), r.guestOrder...) {
		if guest := r.guests[id]; guest != nil && guest.conn == conn {
			r.removeGuestLeft(id)
			return false
		}
	}
	return false
}

func (r *PlayRoom) handleBinary(cmd cmdBinary) {
	if r.closed {
		return
	}
	if r.host == nil || r.host.conn != cmd.conn {
		return
	}
	r.touch()
	data := cmd.data
	if len(data) <= 1 || len(data) > playMaxFrame || data[0] != 1 {
		return
	}
	now := nowMs()
	if now-r.lastMediaAt < playMediaMinIntervalMs {
		return
	}
	elapsed := now - r.mediaRefilled
	if elapsed < 0 {
		elapsed = 0
	}
	r.mediaTokens = math.Min(playMediaBurst, r.mediaTokens+(float64(elapsed)*float64(playMediaBytesPerSecond))/1000)
	r.mediaRefilled = now
	if r.mediaTokens < float64(len(data)) {
		return
	}
	r.mediaTokens -= float64(len(data))
	r.lastMediaAt = now
	for _, id := range r.guestOrder {
		if guest := r.guests[id]; guest != nil {
			guest.conn.sendBinary(data, true)
		}
	}
}

func (r *PlayRoom) handleMessage(cmd cmdMessage) {
	if r.closed {
		return
	}
	r.touch()
	conn := cmd.conn
	message := cmd.message
	messageType, _ := message["t"].(string)
	if messageType == "approve" {
		r.approve(conn, message)
		return
	}
	if r.mode == "frames" {
		if pending := r.pendingFor(conn); pending != nil && messageType == "check" {
			content, _ := stringField(message, "content")
			content = strings.TrimSpace(content)
			if content == "" || content != r.syncContent {
				delete(r.pending, pending.id)
				if r.host != nil {
					r.host.conn.sendJSON(map[string]any{"t": "joinreq", "id": pending.id, "name": pending.name, "cancel": true})
				}
				r.failConn(conn, "mismatch")
				r.publishLobby()
			}
			return
		}
		sender := r.senderFor(conn)
		if sender == nil {
			return
		}
		isHost := r.host != nil && sender.id == r.host.id
		tick, tickOK := intField(message, "tick")
		validTick := tickOK && tick >= 0 && tick <= 1_000_000_000
		round, roundOK := intFieldDefault(message, "round", 0)
		validRound := roundOK && round >= 0 && round <= 1_000_000
		switch messageType {
		case "check":
			content, _ := stringField(message, "content")
			content = strings.TrimSpace(content)
			if content != "" && content == r.syncContent {
				return
			}
			conn.sendJSONAndClose(map[string]any{"t": "err", "msg": "mismatch"})
			if !isHost {
				r.removeGuestLeft(sender.id)
			}
			return
		case "ready":
			content, _ := stringField(message, "content")
			content = strings.TrimSpace(content)
			if content == "" || content != r.syncContent {
				conn.sendJSONAndClose(map[string]any{"t": "err", "msg": "mismatch"})
				return
			}
			if r.ready[sender.id] {
				return
			}
			r.ready[sender.id] = true
			r.readyOrder = append(r.readyOrder, sender.id)
			r.broadcastEveryone(map[string]any{"t": "sync-ready", "list": r.syncReadyList()})
			return
		case "launch":
			if !isHost || r.launched || len(r.guests) < 1 {
				return
			}
			r.launched = true
			r.broadcastEveryone(map[string]any{"t": "launch"})
			r.publishLobbyState(false)
			return
		case "start":
			if !isHost || len(r.guests) < 1 {
				return
			}
			r.launched = true
			r.started = true
			r.broadcastEveryone(map[string]any{"t": "sync-start"})
			r.publishLobbyState(false)
			return
		case "input":
			if !conn.inputBucket.take(nowMs()) {
				conn.sendJSONAndClose(map[string]any{"t": "err", "msg": "throttled"})
				return
			}
			if !validTick || !validRound {
				return
			}
			if eventsValue, hasEvents := message["events"]; hasEvents {
				if r.game.Kind != "flash" {
					return
				}
				events, ok := parseFlashEvents(eventsValue)
				if !ok {
					return
				}
				r.broadcastOthers(sender, map[string]any{
					"t": "input", "from": sender.id, "tick": tick, "events": events, "round": round,
				})
				return
			}
			if r.game.Kind == "flash" {
				return
			}
			mask, maskOK := intField(message, "mask")
			if !maskOK || mask < 0 || mask > 0xffff {
				return
			}
			r.broadcastOthers(sender, map[string]any{
				"t": "input", "from": sender.id, "tick": tick, "mask": mask, "round": round,
			})
			return
		case "hash":
			hash, hashOK := stringField(message, "hash")
			length, lenOK := intField(message, "len")
			if !validTick || !hashOK || !hashPattern.MatchString(hash) || !lenOK || length < 0 || !validRound {
				return
			}
			r.broadcastOthers(sender, map[string]any{
				"t": "hash", "from": sender.id, "tick": tick, "hash": hash, "len": length, "round": round,
			})
			return
		case "desync":
			if !validTick || !validRound {
				return
			}
			r.broadcastOthers(sender, map[string]any{"t": "desync", "from": sender.id, "tick": tick, "round": round})
			return
		case "resync":
			if !isHost {
				return
			}
			replayTick, replayOK := intField(message, "tick")
			replayRound, replayRoundOK := intField(message, "round")
			if !replayOK || replayTick < -1 || replayTick > 1_000_000_000 || !replayRoundOK || replayRound < 0 || replayRound > 1_000_000 {
				return
			}
			r.broadcastOthers(sender, map[string]any{"t": "resync", "from": sender.id, "tick": replayTick, "round": replayRound})
			return
		case "key", "sig":
			return
		}
	}
	// Common stream-mode control messages (reject/kick also apply while a frame-sync room is on its room page).
	switch messageType {
	case "key":
		sender := r.senderFor(conn)
		if sender == nil || sender.role != "guest" || r.host == nil {
			return
		}
		action, _ := message["action"].(string)
		if action != "down" && action != "up" {
			return
		}
		code, ok := stringField(message, "code")
		if !ok || code == "" || len([]rune(code)) > 40 {
			return
		}
		if !conn.keyBucket.take(nowMs()) {
			return
		}
		r.host.conn.sendJSON(map[string]any{"t": "key", "from": sender.id, "action": action, "code": code})
		return
	case "pointer":
		sender := r.senderFor(conn)
		if sender == nil || sender.role != "guest" || r.host == nil {
			return
		}
		action, _ := message["action"].(string)
		if action != "down" && action != "move" && action != "up" && action != "cancel" {
			return
		}
		x, xOK := numberField(message, "x")
		y, yOK := numberField(message, "y")
		if !xOK || !yOK || x < 0 || x > 1 || y < 0 || y > 1 {
			return
		}
		if !conn.pointerBucket.take(nowMs()) {
			return
		}
		r.host.conn.sendJSON(map[string]any{"t": "pointer", "from": sender.id, "action": action, "x": x, "y": y})
		return
	case "reject":
		if r.host == nil || r.host.conn != conn {
			return
		}
		pendingID := jsString(message["id"])
		pending, ok := r.pending[pendingID]
		if !ok {
			return
		}
		delete(r.pending, pendingID)
		pending.conn.sendJSONAndClose(map[string]any{"t": "err", "msg": "rejected"})
		r.publishLobby()
		return
	case "kick":
		if r.host == nil || r.host.conn != conn {
			return
		}
		guestID := jsString(message["id"])
		guest, ok := r.guests[guestID]
		if !ok {
			return
		}
		guest.conn.sendJSONAndClose(map[string]any{"t": "err", "msg": "kicked"})
		r.removeGuestLeft(guest.id)
		return
	case "sig":
		sender := r.senderFor(conn)
		if sender == nil {
			return
		}
		targetID := jsString(message["to"])
		var target *playPeer
		if sender.role == "host" {
			target = r.guests[targetID]
		} else {
			target = r.host
		}
		if target == nil {
			return
		}
		if v, ok := message["payload"]; ok && payloadTooLarge(v) {
			return
		}
		forward := map[string]any{"t": "sig", "from": sender.id}
		if payload, ok := message["payload"]; ok {
			forward["payload"] = payload
		}
		target.conn.sendJSON(forward)
		return
	case "bye":
		conn.tryEnqueue(outFrame{kind: outClose}, false)
		return
	}
}

func payloadTooLarge(value any) bool {
	if value == nil {
		return false
	}
	if text, ok := value.(string); ok {
		return len([]rune(text)) > 32*1024
	}
	encoded, err := encodeJSONValue(value)
	if err != nil {
		return true
	}
	return len(encoded) > 32*1024
}

func encodeJSONValue(value any) ([]byte, error) {
	return json.Marshal(value)
}

func parseFlashEvents(value any) ([]any, bool) {
	list, ok := value.([]any)
	if !ok || len(list) > 32 {
		return nil, false
	}
	result := make([]any, 0, len(list))
	for _, item := range list {
		event, ok := item.(map[string]any)
		if !ok {
			return nil, false
		}
		kind, _ := event["k"].(string)
		action, _ := event["a"].(string)
		switch kind {
		case "key":
			code, _ := event["c"].(string)
			if (action != "down" && action != "up") || !keyCodePattern.MatchString(code) {
				return nil, false
			}
			result = append(result, map[string]any{"k": "key", "a": action, "c": code})
		case "pointer":
			if action != "down" && action != "move" && action != "up" && action != "cancel" {
				return nil, false
			}
			x, xOK := numberField(event, "x")
			y, yOK := numberField(event, "y")
			id, idOK := intField(event, "id")
			if !xOK || !yOK || x < 0 || x > 1 || y < 0 || y > 1 || !idOK || id < 0 || id > 64 {
				return nil, false
			}
			result = append(result, map[string]any{"k": "pointer", "a": action, "x": x, "y": y, "id": id})
		default:
			return nil, false
		}
	}
	return result, true
}

func validRoomCode(code string) bool {
	return roomCodePattern.MatchString(code)
}

func playPasswordHash(pass string) string {
	sum := sha256.Sum256([]byte(pass))
	return hex.EncodeToString(sum[:])
}

func parsePlayAuth(message map[string]any, name string, conn *wsConn) playAuth {
	auth := playAuth{conn: conn, name: name, message: message}
	auth.pass = rawStringField(message, "pass", 80)
	auth.gameID = rawStringField(message, "gameId", 120)
	auth.gameName = cleanStringField(message, "gameName", 60)
	if sync, ok := objectField(message, "sync"); ok {
		content, _ := stringField(sync, "content")
		auth.syncContent = truncateRunes(strings.TrimSpace(content), 512)
		auth.joinRoom = boolField(sync, "room")
		auth.probe = boolField(sync, "probe")
	}
	return auth
}

func parsePlayGame(message map[string]any, gameID, gameName, syncContent string) PlayGame {
	rawGame, _ := objectField(message, "game")
	if rawGame == nil {
		rawGame = map[string]any{}
	}
	parts := strings.Split(syncContent, "|")
	sha := ""
	if len(parts) > 5 && shaPattern.MatchString(parts[5]) {
		sha = strings.ToLower(parts[5])
	}
	file := cleanText(gameID, 120)
	if value, ok := rawGame["file"]; ok && value != nil {
		file = cleanText(jsString(value), 120)
	}
	name := cleanText(gameName, 60)
	if value, ok := rawGame["name"]; ok && value != nil {
		name = cleanText(jsString(value), 60)
	}
	kind, _ := rawGame["kind"].(string)
	if kind == "flash" {
		storeCode := cleanText(jsString(rawGame["storeCode"]), 64)
		if !storeCodePattern.MatchString(storeCode) {
			storeCode = ""
		} else {
			storeCode = strings.ToUpper(storeCode)
		}
		if name == "" {
			if file != "" {
				name = file
			} else {
				name = "Flash"
			}
		}
		return PlayGame{
			Kind: "flash", File: file, Name: name, Local: rawGame["local"] == true,
			System: "", Tab: "flash", SHA256: sha, StoreCode: storeCode,
		}
	}
	rawSystem := strings.ToLower(cleanText(jsString(rawGame["system"]), 16))
	system := ""
	switch rawSystem {
	case "nes", "gb", "gbc", "gba":
		system = rawSystem
	}
	rawTab := strings.ToLower(cleanText(jsString(rawGame["tab"]), 8))
	tab := ""
	switch rawTab {
	case "nes", "fc", "gb", "gbc", "gba":
		tab = rawTab
	default:
		if system != "" {
			tab = system
		} else {
			tab = "nes"
		}
	}
	if name == "" {
		name = file
	}
	return PlayGame{
		Kind: "libretro", File: file, Name: name, Local: rawGame["local"] == true,
		System: system, Tab: tab, SHA256: sha, StoreCode: "",
	}
}
