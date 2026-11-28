// Keeps the JIT's output in IndexedDB so that a later launch of the same game links the methods it compiled before
// instead of compiling them again (J2ME.compileAndLinkMethod in vm/runtime.ts). Written for this runtime; the record
// shape (key, args, body, referencedClasses, onStackReplacementEntryPoints) is the one upstream pluotsorbet's
// libs/compiled-method-cache.js stored.
//
// Saved code is only valid for the compiler and class files that produced it, so:
// - records live under a scope made of the contents of java/classes.jar and of the game jar (jarIdentity);
// - the whole store is cleared when the runtime version changes. Runtime scripts are requested as
//   <src>?v=<RUNTIME_VERSION> (apps/web/src/runtime/loadScript.js) and this file is part of bld/main-all.js, so the
//   version is read from this script's own URL. Without a version nothing is cached.
// Any IndexedDB failure (missing, blocked, private mode, quota) turns the cache off and the JIT works as before.
var CompiledMethodCache = (function() {
  var DATABASE = "J2MECompiledMethods";
  var METHODS = "methods";
  var META = "meta";
  // The launch waits for the restore; a database that never answers must not hold it.
  var RESTORE_TIMEOUT_MS = 2000;
  var FLUSH_DELAY_MS = 3000;

  var script = typeof document !== "undefined" && document.currentScript;
  var runtimeVersion = null;
  try {
    runtimeVersion = script && script.src ? new URL(script.src).searchParams.get("v") : null;
  } catch (e) {}
  // Saved code also depends on the compiler and runtime in bld/j2me.js. Its build hash (written by kernel/build.mjs)
  // clears the cache after a rebuild even when RUNTIME_VERSION was not bumped.
  if (runtimeVersion && typeof J2ME !== "undefined" && J2ME.buildHash) {
    runtimeVersion += "/" + J2ME.buildHash;
  }

  // Identifies a jar by its zip central directory, which lists every entry's name, size and CRC-32, so two jars with
  // the same identity have the same class files. Falls back to the whole file when there is no end record.
  function jarIdentity(data) {
    var bytes = new Uint8Array(data);
    var start = 0, end = bytes.length;
    for (var i = bytes.length - 22; i >= 0 && i >= bytes.length - 22 - 0xffff; i--) {
      if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
        var size = (bytes[i + 12] | bytes[i + 13] << 8 | bytes[i + 14] << 16 | bytes[i + 15] << 24) >>> 0;
        var offset = (bytes[i + 16] | bytes[i + 17] << 8 | bytes[i + 18] << 16 | bytes[i + 19] << 24) >>> 0;
        if (offset + size <= i) {
          start = offset;
          end = offset + size;
        }
        break;
      }
    }
    var hash = 0x811c9dc5;
    for (var j = start; j < end; j++) {
      hash = Math.imul(hash ^ bytes[j], 0x01000193);
    }
    return bytes.length.toString(36) + "." + (hash >>> 0).toString(36);
  }

  // Resolves to the open database with the store already cleared for a new runtime version, or to null.
  function open() {
    return new Promise(function(resolve) {
      if (!runtimeVersion) {
        resolve(null);
        return;
      }
      try {
        var request = indexedDB.open(DATABASE, 1);
        request.onupgradeneeded = function() {
          request.result.createObjectStore(METHODS, { keyPath: "id" });
          request.result.createObjectStore(META);
        };
        request.onblocked = request.onerror = function() {
          resolve(null);
        };
        request.onsuccess = function() {
          var db = request.result;
          var transaction = db.transaction([META, METHODS], "readwrite");
          var meta = transaction.objectStore(META);
          var stored = meta.get("version");
          stored.onsuccess = function() {
            if (stored.result !== runtimeVersion) {
              transaction.objectStore(METHODS).clear();
              meta.put(runtimeVersion, "version");
            }
          };
          transaction.oncomplete = function() {
            resolve(db);
          };
          transaction.onerror = transaction.onabort = function() {
            resolve(null);
          };
        };
      } catch (e) {
        resolve(null);
      }
    });
  }

  // Resolves to the cache J2ME.compiledMethodCache uses for this game ({ get, put }), or to null. scope lists the
  // jarIdentity of java/classes.jar and of the game jar; a missing one disables the cache.
  function restore(database, scope) {
    if (scope.length < 2 || scope.indexOf(undefined) !== -1) {
      return Promise.resolve(null);
    }
    var prefix = scope.join("|") + "\n";
    var restored = database.then(function(db) {
      return db && new Promise(function(resolve) {
        try {
          var request = db.transaction(METHODS, "readonly").objectStore(METHODS)
                          .getAll(IDBKeyRange.bound(prefix, prefix + "￿"));
          request.onsuccess = function() {
            resolve(createCache(db, prefix, request.result));
          };
          request.onerror = function() {
            resolve(null);
          };
        } catch (e) {
          resolve(null);
        }
      });
    });
    var timeout = new Promise(function(resolve) {
      setTimeout(resolve, RESTORE_TIMEOUT_MS, null);
    });
    return Promise.race([restored, timeout]).then(function(cache) {
      return cache || null;
    }, function() {
      return null;
    });
  }

  function createCache(db, prefix, records) {
    var methods = new Map();
    for (var i = 0; i < records.length; i++) {
      methods.set(records[i].key, records[i]);
    }
    var pending = [];
    var flushTimer = null;
    var writable = true;

    function flush() {
      flushTimer = null;
      var records = pending;
      pending = [];
      try {
        var transaction = db.transaction(METHODS, "readwrite");
        // A full disk or quota aborts the transaction: stop saving, the game keeps its compiled methods.
        transaction.onerror = transaction.onabort = function() {
          writable = false;
        };
        var store = transaction.objectStore(METHODS);
        for (var i = 0; i < records.length; i++) {
          store.put(records[i]);
        }
      } catch (e) {
        writable = false;
      }
    }

    return {
      // Each method is compiled at most once per launch, so a record is handed out once and then dropped.
      get: function(key) {
        var record = methods.get(key);
        if (record) {
          methods.delete(key);
        }
        return record;
      },
      put: function(record) {
        if (!writable) {
          return;
        }
        record.id = prefix + record.key;
        pending.push(record);
        if (!flushTimer) {
          flushTimer = setTimeout(flush, FLUSH_DELAY_MS);
        }
      },
    };
  }

  return {
    jarIdentity: jarIdentity,
    open: open,
    restore: restore,
  };
})();
