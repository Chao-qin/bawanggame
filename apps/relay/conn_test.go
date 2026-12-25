package main

import (
	"testing"
)

func TestWSConnBoundedQueueDisconnectsOnBacklogAndDropsMedia(t *testing.T) {
	conn := &wsConn{send: make(chan outFrame, 1), done: make(chan struct{})}
	if !conn.tryEnqueue(outFrame{kind: outBinary, data: []byte{1}}, true) {
		t.Fatal("first media frame should enqueue")
	}
	if conn.tryEnqueue(outFrame{kind: outBinary, data: []byte{1}}, true) {
		t.Fatal("second media frame should be dropped when the queue is full")
	}
	if conn.isClosed() {
		t.Fatal("dropping a media frame must not close the guest")
	}
	if conn.tryEnqueue(outFrame{kind: outText, data: []byte(`{}`)}, false) {
		t.Fatal("non-media frame should fail when the queue is full")
	}
	if !conn.isClosed() {
		t.Fatal("a full non-media queue must disconnect the slow client")
	}
}

func TestWSConnQueuedBytesDisconnectBacklogAndSkipMedia(t *testing.T) {
	backlogged := &wsConn{send: make(chan outFrame, 4), done: make(chan struct{})}
	backlogged.queued.Add(playSendBufferLimit + 1)
	if backlogged.tryEnqueue(outFrame{kind: outText, data: []byte(`{}`)}, false) {
		t.Fatal("backlogged text send should fail")
	}
	if !backlogged.isClosed() {
		t.Fatal("queued bytes above the send buffer limit must close the connection")
	}

	media := &wsConn{send: make(chan outFrame, 4), done: make(chan struct{})}
	media.queued.Add(playGuestBufferLimit + 1)
	if media.sendBinary([]byte{1, 2}, true) {
		t.Fatal("media should be skipped for a backlogged guest")
	}
	if media.isClosed() {
		t.Fatal("skipping media must not close the guest")
	}
}
