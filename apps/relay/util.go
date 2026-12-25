package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"math/big"
	"strconv"
	"strings"
	"time"
)

func truncateRunes(value string, max int) string {
	if max <= 0 {
		return ""
	}
	runes := []rune(value)
	if len(runes) <= max {
		return value
	}
	return string(runes[:max])
}

func cleanText(value string, max int) string {
	return truncateRunes(strings.TrimSpace(value), max)
}

// jsString approximates JS String(value) for protocol fields that accept arbitrary JSON values.
func jsString(value any) string {
	switch v := value.(type) {
	case nil:
		return ""
	case string:
		return v
	case float64:
		if math.Trunc(v) == v && math.Abs(v) < 1e21 {
			return fmt.Sprintf("%.0f", v)
		}
		return fmt.Sprintf("%v", v)
	case bool:
		if v {
			return "true"
		}
		return "false"
	default:
		encoded, err := json.Marshal(v)
		if err != nil {
			return ""
		}
		return string(encoded)
	}
}

func stringField(message map[string]any, key string) (string, bool) {
	value, ok := message[key]
	if !ok || value == nil {
		return "", false
	}
	text, ok := value.(string)
	return text, ok
}

func cleanStringField(message map[string]any, key string, max int) string {
	text, _ := stringField(message, key)
	return cleanText(text, max)
}

func rawStringField(message map[string]any, key string, max int) string {
	text, _ := stringField(message, key)
	return truncateRunes(text, max)
}

func parseFloatValue(value any) (float64, bool) {
	switch v := value.(type) {
	case float64:
		if math.IsNaN(v) || math.IsInf(v, 0) {
			return 0, false
		}
		return v, true
	case int:
		return float64(v), true
	case int64:
		return float64(v), true
	case string:
		trimmed := strings.TrimSpace(v)
		if trimmed == "" {
			return 0, true
		}
		parsed, err := strconv.ParseFloat(trimmed, 64)
		if err != nil || math.IsNaN(parsed) || math.IsInf(parsed, 0) {
			return 0, false
		}
		return parsed, true
	case bool:
		if v {
			return 1, true
		}
		return 0, true
	case nil:
		return 0, true
	default:
		return 0, false
	}
}

func numberField(message map[string]any, key string) (float64, bool) {
	value, ok := message[key]
	if !ok {
		return 0, false
	}
	return parseFloatValue(value)
}

func intField(message map[string]any, key string) (int64, bool) {
	value, ok := numberField(message, key)
	if !ok || math.Trunc(value) != value || value < math.MinInt64 || value > math.MaxInt64 {
		return 0, false
	}
	return int64(value), true
}

// intFieldDefault mirrors `Number(message[key])` with a default when the key is absent.
func intFieldDefault(message map[string]any, key string, fallback int64) (int64, bool) {
	value, ok := message[key]
	if !ok {
		return fallback, true
	}
	parsed, ok := parseFloatValue(value)
	if !ok || math.Trunc(parsed) != parsed || parsed < math.MinInt64 || parsed > math.MaxInt64 {
		return 0, false
	}
	return int64(parsed), true
}

func boolField(message map[string]any, key string) bool {
	value, ok := message[key]
	if !ok {
		return false
	}
	flag, _ := value.(bool)
	return flag
}

func objectField(message map[string]any, key string) (map[string]any, bool) {
	value, ok := message[key]
	if !ok || value == nil {
		return nil, false
	}
	object, ok := value.(map[string]any)
	if !ok {
		return nil, false
	}
	return object, true
}

func randomHex(bytes int) string {
	buffer := make([]byte, bytes)
	if _, err := rand.Read(buffer); err != nil {
		// crypto/rand failure is unrecoverable for room identifiers; fall back to time so the process keeps serving.
		now := time.Now().UnixNano()
		for index := range buffer {
			buffer[index] = byte(now >> (index * 8))
		}
	}
	return hex.EncodeToString(buffer)
}

const playCodeAlphabet = "abcdefghjkmnpqrstuvwxyz23456789"

func randomPlayCode() string {
	var builder strings.Builder
	builder.Grow(6)
	limit := big.NewInt(int64(len(playCodeAlphabet)))
	for index := 0; index < 6; index += 1 {
		value, err := rand.Int(rand.Reader, limit)
		if err != nil {
			value = big.NewInt(time.Now().UnixNano() % int64(len(playCodeAlphabet)))
		}
		builder.WriteByte(playCodeAlphabet[value.Int64()])
	}
	return builder.String()
}

type tokenBucket struct {
	tokens   float64
	burst    float64
	rate     float64 // tokens per second
	refilled int64
}

func newTokenBucket(burst, rate float64, now int64) *tokenBucket {
	return &tokenBucket{tokens: burst, burst: burst, rate: rate, refilled: now}
}

func (b *tokenBucket) take(now int64) bool {
	elapsed := now - b.refilled
	if elapsed > 0 {
		b.tokens = math.Min(b.burst, b.tokens+(float64(elapsed)*b.rate)/1000)
		b.refilled = now
	}
	if b.tokens < 1 {
		return false
	}
	b.tokens -= 1
	return true
}

func nowMs() int64 {
	return time.Now().UnixMilli()
}

func encodeJSON(value any) []byte {
	encoded, err := json.Marshal(value)
	if err != nil {
		return []byte(`{"t":"err","msg":"closed"}`)
	}
	return encoded
}
