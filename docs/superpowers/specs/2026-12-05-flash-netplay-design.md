# Flash Netplay: Host-Streamed Shared Control

## Goal

Let 2–4 people play one Flash game together from one shared picture: the host runs the
existing Ruffle player, streams its canvas and audio to the other players, and every
player may send keyboard keys into that single game. A guest configures their own
on-screen keypad; the game receives one merged keyboard, exactly as if several
keyboards were plugged into the same computer.

The host may also be a phone. No SWF, Ruffle build, or game code is modified.

## Requirements

- Flash only. J2ME Bluetooth rooms and MRP are out of scope.
- One host and up to three guests (four people total).
- Host publishes video and audio; guests do not publish media.
- Every guest may send any keyboard key. There is no per-player key slot, no
  player/character assignment, and no input whitelist by default.
- Each guest chooses their own on-screen keypad layout locally; this changes what
  keys that guest sends, not what anyone else sends.
- The host can kick a guest at any time.
- The host may be a desktop browser or an Android WebView; iOS is validated later.
- The single-player Flash flow is unchanged when no room is open.

## Non-Goals

- Input-sync or deterministic lockstep (the SWF still runs only on the host).
- Separate characters or per-player game state. The game decides what the merged
  keyboard means; most single-player SWFs have one control target.
- Mouse, touch, clipboard, or gamepad forwarding in the first version.
- SFU or more than four people.
- Running a second Ruffle instance on guests to "save bandwidth".

## Architecture

```
Host (desktop or Android WebView)                    Guests (browser / WebView)
┌───────────────────────────────┐                    ┌───────────────────────────┐
│ Ruffle (one SWF)              │  WebRTC video+audio│ <video> + own keypad      │
│   canvas.captureStream(30)  ──┼───────────────────▶│ layout (local prefs)      │
│   audio hook → MediaStream  ──┼───────────────────▶│                           │
│                               │                    │                           │
│ KeyboardEvent injection ◀─────┼──── DataChannel ───┤ key down / key up         │
└───────────────┬───────────────┘                    └─────────────┬─────────────┘
                │                                                  │
                └──────────── WS /__play (signaling only) ─────────┘
                         create / join / approve / SDP+ICE / kick
```

- Signaling is a new `/__play` WebSocket path next to the existing `/__bt` and
  `/__proxy` handlers in `apps/server/src/realtime/websocket-runtime.ts`.
- Media and input travel peer-to-peer. TURN relays them only when a direct path
  fails.
- The server never decodes media and never stores game input beyond forwarding
  within an approved room.

## Room and Signaling Protocol

A room has a six-character code (lowercase letters and digits, excluding easily
confused characters), an optional password, one host, and at most three approved
guests. A room expires after 30 minutes without a WebSocket message or media
activity.

Transport: `ws(s)://<host>/__play?mode=create|join&room=<code>&name=<display>&device=<id>`

The password is **not** put in the URL. The first client message is
`{ t: 'auth', pass, gameId }`; the server authenticates and only then joins the
room. URLs and query strings are never logged.

Server messages (JSON):

| Message | Direction | Purpose |
|---|---|---|
| `auth` | client → server | First message: password and game id; never in the URL |
| `hi` | server → client | Assigned peer id, role (`host`/`guest`), room code, ICE servers |
| `joinreq` | server → host | A guest is waiting: peer id, display name |
| `approve` / `reject` | host → server | Admit or refuse the waiting guest |
| `peers` | server → room | Current members and count |
| `sig` | peer → peer | Opaque SDP or ICE payload, forwarded only |
| `kick` | host → server | Remove a guest and close its peer connection |
| `bye` | either → server | Leave the room |
| `err` | server → client | `join` (bad code or password), `full`, `closed`, `throttled` + `retryAfter` |

Rules:

- The first `mode=create` connection owns the room. A duplicate create is refused.
- A `mode=join` connection does not receive room membership until the host approves.
- The server forwards `sig` only between an approved host and an approved guest;
  unknown targets and oversized payloads are dropped.
- The server enforces one host and three guests, a per-connection message size limit,
  and a signaling rate limit. Media is not inspected.
- When the host leaves, the room closes and every guest receives `closed`.
- When a guest leaves or is kicked, its peer connection is closed and any keys it
  held are released on the host (see Input Model).

### Password and Attempt Limiting

The password is optional at creation. The create sheet pre-fills a random one so a
default room has a password, and the host may clear it for a code-only room.

Joining is rate limited per device even when the room has no password:

- A device key is a persistent random id stored in `localStorage` **plus** the
  request IP. The id is advisory and spoofable; the IP bucket is the floor that
  clearing storage cannot bypass.
- Failed joins: 5 per 10 minutes per device key, then `err: throttled` with
  `retryAfter` seconds. A successful join resets the device bucket.
- A coarser bucket protects the six-character code space: 20 failed joins per
  10 minutes per IP.
- `joinreq` is limited too: at most 3 pending requests per device and 10 per room
  per minute, so a guessed code cannot flood the host's approval list.
- A bad password and an unknown room return the same `err: join` and the same
  generic message ("房间不存在或密码错误") so the room directory cannot be
  enumerated.
- Counters live in server memory with expiry, like the rooms themselves; a server
  restart clears both.
- Rate limiting reduces noise, but the host approval step remains the final gate.
  A distributed attacker is not fully stopped by these buckets.

### Room Directory and CRUD

The default is invite-only: a room is reachable by code, share link, or QR and is
not listed anywhere. A public directory is optional and off unless the host opts in.

Room record (server memory):

```
{ code, gameId, hostId, hostName, passHash: string | null,
  visibility: 'invite' | 'public', maxGuests, state: 'open' | 'closed',
  createdAt, lastActiveAt }
```

Passwords are stored as salted hashes, never echoed back to any client.

| Operation | Who | Entry | Server behavior |
|---|---|---|---|
| Create | host | 创建房间 | Generates a unique code and a host token; only that token may update or delete the room |
| Read own | host | 房间面板 | Members, roles, connection state, bitrate, latency |
| Read by code | guest | 输入码 / 分享链接 | Returns only joinability (`open`, `full`, `closed`, `needsApproval`); never the password |
| Read directory | anyone | 大厅（optional） | Paginated `public` + `open` rooms: game, host name, member count, password required; never password or IP |
| Update | host token | 房间设置 | Password, visibility, max guests (≤3), accept-new toggle; does not disconnect approved guests |
| Delete | host token / expiry | 关闭房间 / 30 min idle | Closes peer connections and notifies everyone |

Rules:

- Changing the game closes the room and creates a new one; it is not an update.
- The guest approval step applies to public rooms too.
- Code collisions are retried; a code is never reused while its room is live.
- Directory anti-abuse: per-IP create limit, per-IP list limit, at most a few
  public rooms per IP, and rooms disappear when their heartbeat or activity
  expires.
- v1 ships create / read-own / read-by-code / update / delete. The public
  directory is an optional later phase and requires a product decision.

## Host Capture

In `apps/web/src/runtime/FlashPlayer.jsx`:

- After `player.ruffle().load(...)`, read the internal canvas from
  `player.shadowRoot.querySelector('canvas')` (the same open shadow root already
  used by `watchFailures`).
- Video: `canvas.captureStream(30)`; the first video track goes into the peer
  connections. Stop the track when netplay stops or the player is torn down.
- Audio: install the `AudioContext` / `AudioNode.prototype.connect` hook **before**
  `/ruffle/ruffle.js` is loaded, so every Ruffle node connected to
  `AudioContext.destination` is also connected to a
  `MediaStreamAudioDestinationNode`. Opus at 32–48 kbps. If no audio node appears,
  publish video only and say so in the UI.
- Encoding: prefer H.264 when `RTCRtpSender.getCapabilities('video')` offers it,
  otherwise VP8. Apply `sender.setParameters({ encodings: [{ maxBitrate }] })`.
- Initial quality: one guest 720p30 / 2.5 Mbps; two or three guests 480p30 /
  1 Mbps each. The host upload is `guests × bitrate`.
- Every 2–3 seconds read `getStats()` per connection. On sustained packet loss or
  rising `jitterBufferDelay`, lower `maxBitrate` and `scaleResolutionDownBy`; raise
  them again slowly when the link recovers.
- Keep the Ruffle element focused so injected `KeyboardEvent`s reach the game. The
  existing `send(code, type)` helper already dispatches `KeyboardEvent` with
  `keyOfCode(code)` and works with synthesized events.

## Guest View

- A full-stage `<video autoplay playsinline muted?>` shows the host stream. Audio is
  enabled after the first user gesture when the browser requires it.
- The guest's own on-screen keypad is the existing keypad catalog
  (`keyboard/system.js`, `ScreenKeypad`, `keypad-prefs.js`), persisted per device as
  today. Pressing a key sends `{ t: 'key', code, down }` on the DataChannel instead
  of injecting locally.
- A guest never runs the SWF and never needs Ruffle.
- The guest toolbar keeps the existing exit logic; exiting closes its peer
  connection and returns to the lobby.

## Input Model: One Shared Keyboard

There are no player slots and no character binding. The host merges all sources:

- Maintain a `Map<code, Set<sourceId>>` where `sourceId` is the host's own physical
  keyboard or a guest peer.
- `keydown` from any source adds that source to the code's set; if the set was
  empty, dispatch one `keydown` to Ruffle.
- `keyup` removes the source; only when the set becomes empty does the host
  dispatch one `keyup`.
- On guest disconnect, kick, page hide, or room close, remove every code held by
  that source and release the resulting empty entries.
- Reject malformed payloads, unknown `code` strings, and bursts above a per-guest
  rate limit (about 60 key events per second); a rejected key is never injected.
- Keep the host's physical keyboard on the same merge path so host and guests
  cannot leave a key stuck.

This gives "two people at one keyboard": if both hold Left, Left stays down until
both release. Whether the game treats that as one character or two is the game's
decision. Games with native two-player key sets (e.g. P1 WASD, P2 arrows) work
because guests simply send different keys; single-player games behave as shared
control.

## TURN and ICE

`TURN_URL` and `TURN_SECRET` already exist in deployment but are not delivered to
web clients today. Add a small authenticated-by-secrecy endpoint:

- `GET /__play/ice` returns `{ iceServers, ttl }`.
- With `TURN_SECRET` set, derive coturn REST credentials:
  `username = "<unix-expiry>:<random>"`,
  `credential = base64(HMAC-SHA1(TURN_SECRET, username))`, TTL 10 minutes.
- With no TURN configured, return public STUN only and mark the room as
  direct-only in the UI.
- The room handshake also returns the current ICE server list so a guest does not
  need a second request.

## Mobile Host

- Capability check before offering "创建房间": `canvas.captureStream`,
  `RTCPeerConnection`, and a working `setParameters` path. If any is missing, the
  device can still join as a guest.
- Android WebView (Chromium) is the first mobile host target: 480p30, at most two
  guests, a visible heat/traffic warning, and a WiFi recommendation.
- iOS WKWebView is enabled only after a real-device check of capture, encoding, and
  background behavior.
- The in-app page uses a loopback origin, so the signaling URL and TURN URL must be
  supplied explicitly by the mobile host configuration rather than inferred from
  `location.host`.
- A host tab that goes to the background may have its rendering throttled; show a
  warning and pause/lower the stream instead of silently freezing.

## Entry Points and UI

- Add a "联机" button to the Flash runtime toolbar, next to settings. It opens a
  sheet with 创建房间 / 加入房间, password, the room code, the share link, the member
  list, per-guest latency, and 踢人.
- Share link: the current game route plus `?play=<code>`; opening it joins the room
  after the host approves. The existing route (`/play/flash/...`, including local
  SWF records) is reused.
- The host sees the room code and a QR/share action; guests see a waiting state
  until approved, then the stream and their own keypad.
- Show connection state (direct / relay / reconnecting) and the current bitrate,
  matching the existing J2ME network-status vocabulary where it fits.

## Failure Handling

- ICE failure: retry once with relay-only, then report "无法建立连接" and leave the
  room. The host keeps playing alone.
- Guest disconnect: release its keys, keep the room and the other guests.
- Host disconnect: close the room, notify guests, return them to the lobby with a
  message.
- Tab hidden or page hidden: release all keys, pause capture, resume on return.
- No TURN: allow direct/LAN connections only and state that in the sheet.
- Never leave a key down after any teardown path.

## Room-Level Functions Checklist

Every room owns these behaviors, whether or not the public directory exists:

1. **Lifecycle**: create with a unique code, expire after 30 minutes of no
   activity, close on host exit, and clear peer connections and timers on close.
2. **Membership**: host approval before signaling, one host plus at most three
   guests, display names, kick, and automatic removal on WebSocket close.
3. **Settings**: password (set/clear), visibility (`invite`/`public`), guest cap,
   and an accept-new-guests toggle.
4. **Media sessions**: one `RTCPeerConnection` per guest, SDP/ICE relay, one
   renegotiation attempt on failure, and relay-only retry.
5. **Input**: one DataChannel per guest, shared-keyboard merge with reference
   counts, per-guest rate limit, and release of every held key on disconnect.
6. **Presence**: member list, role, direct/relay state, per-guest bitrate and
   round-trip latency, and room-level player count.
7. **Permissions**: only the host may approve, reject, kick, update settings, or
   close the room; a guest may only send input, read its own state, and leave.
8. **Errors**: `join`, `full`, `closed`, `throttled`; generic join errors do not
   reveal room existence; every error has a user-visible Chinese message.
9. **Cleanup**: bounded in-memory maps, expired rooms and rate-limit buckets
   removed by a timer, and no peer connection or media track left open after a
   room closes.
10. **Observability**: structured server logs for create/join/approve/kick/close
    with room code and peer id, but no password, TURN secret, or raw IP.

## Preserved Behavior

- `/__bt`, `/__proxy`, J2ME Bluetooth rooms, MRP, and the J2ME/MRP runtimes are
  untouched.
- Flash single-player startup, keypad preferences, screen fitting, fullscreen,
  native back, exit confirmation, and Ruffle cleanup keep working with netplay off.
- Local SWF records and the Flash store continue to work as the host source.
- `docs/superpowers/specs/2026-11-21-flash-experience-design.md` input and layout
  contracts remain in force.

## Phased Implementation

1. **Signaling room**: `/__play` with auth/create/join/approve/reject/kick/bye,
   room settings update, delete, and expiry; unit tests using fake SDP payloads.
2. **Watch mode**: host canvas and audio capture, guest `<video>`, one-way stream;
   no input yet. This stage is shippable as "watch a friend play".
3. **Shared keyboard**: DataChannel per guest, merge/refcount injection, release on
   disconnect, per-guest rate limit.
4. **Adaptive transport**: `getStats()` bitrate ladder, TURN credentials endpoint,
   relay fallback, reconnect.
5. **Mobile host**: Android WebView capability check and real-device tuning; iOS
   after that.
6. **Optional public directory**: opt-in listing, pagination, heartbeat expiry, and
   directory anti-abuse limits. Only after a product decision.

## Acceptance

1. A desktop host and one guest complete create → approve → stream in two browser
   windows; the guest sees live video and hears game audio.
2. Three guests connect to one host; each sees the same picture and the host's
   upload stays within the configured per-guest bitrate.
3. A key pressed by a guest changes the host game within 150 ms on a LAN; two
   guests holding the same key keep it down until both release.
4. Killing a guest's connection releases every key it held; no key remains stuck.
5. Kicking a guest closes its stream and input immediately; the host continues.
6. Host exit closes the room and returns every guest to the lobby with a clear
   message.
7. With netplay unused, Flash single-player behavior and existing tests are
   unchanged.
8. Server tests cover room creation, password failure, full room, approval,
   forwarding isolation, kick, host departure, and idle expiry.
9. Five wrong passwords from one device lock that device for the window; the
   correct password works after it expires. Clearing `localStorage` does not
   bypass the IP bucket.
10. A wrong password and an unknown room produce the same response, and approval
    requests are capped per device and per room.
11. Only the host token can update settings or delete the room; a guest token is
    refused. Updating the password keeps approved guests connected; deleting the
    room disconnects them.
12. If the public directory is enabled, it lists only `public` + `open` rooms, is
    paginated, and never returns a password or IP.
13. A browser smoke run uses `games/flash/fruit-madness/FruitMadness.swf` and
    verifies non-blank frames plus a real key effect (the game moves).

## Verification

- `git diff --check`
- `pnpm --filter @xiaochao/server test`
- `pnpm --filter @xiaochao/server typecheck`
- `pnpm --filter @xiaochao/web build`
- `pnpm test:web`
- Two-window browser probe: host + guest, capture track settings, received frame
  size, DataChannel key round-trip, disconnect release.
- TURN relay smoke test when `TURN_URL`/`TURN_SECRET` are configured locally;
  otherwise mark relay unverified.
- Android WebView host check on a real device if one is available; otherwise mark
  mobile host unverified. No desktop result may be reported as a device result.

## Risks and Unverified Areas

- Mobile-host capture, encode, heat, and background behavior are not verified yet.
- Real-world NAT traversal success and TURN capacity for three guests are not
  measured.
- Bitrate figures are engineering estimates until `getStats()` runs on real links.
- Some SWFs ignore synthesized keyboard events or require focus in ways not yet
  catalogued; the Fruit Madness smoke test is the first gate.
- Phase 1–4 are estimated at 1–2 weeks for a developer familiar with this
  repository; phase 5 depends on device availability.
