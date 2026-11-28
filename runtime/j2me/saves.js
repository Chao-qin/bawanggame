// Save slots per game: a slot is a copy of the game's record stores (/RecordStore/<storage id>/) and of the
// memory-card files it used (paths under MIDP.fsRoots, recorded per game as it opens or writes them). Slots live in their own
// IndexedDB database, outside the phone file system. A restore is staged and applied on the next start, after the
// file system loads and before the game runs (main.js waits for every promise in loadingPromises), so the running
// game cannot overwrite it; the current saves are backed up first. panel.js shows the 「存档」 page.
var Saves = (function () {
  var FORMAT = "xiaochao-j2me-saves", AUTO_KEEP = 3;
  var game = config.gameId;
  var rmsDir = "/RecordStore/" + LocalJars.storageId(config.jars);
  var roots = MIDP.fsRoots.map(function (r) { return "/" + r; });
  var cardKey = "j2me.saves.card." + game, madeKey = "j2me.saves.made." + game, pendingKey = "j2me.saves.pending." + game;

  function readLocal(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key)) || fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeLocal(key, value) {
    try {
      if (value == null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {}
  }

  // Memory-card files this game has used (opened, written or created), and the ones among them it created. A slot
  // copies the used ones. A restore deletes only created ones the slot does not have, so a file that was there before
  // (another game's, or one the user uploaded) is never removed. The file manager's own changes are not counted.
  var card = readLocal(cardKey, []), made = readLocal(madeKey, []), byFd = {}, untracked = 0;
  // A path counts as created only when the game's first contact with it is creating it: a file it opened, removed
  // or rewrote first was already there.
  function used(path, created) {
    if (untracked) return;
    path = fs.normalize(path);
    if (!roots.some(function (r) { return path.indexOf(r) === 0; })) return;
    if (card.indexOf(path) >= 0) return;
    card.push(path);
    writeLocal(cardKey, card);
    if (created && made.indexOf(path) < 0) {
      made.push(path);
      writeLocal(madeKey, made);
    }
  }
  [["create", 0, true], ["truncate", 0, false]].forEach(function (w) {
    var f = fs[w[0]];
    fs[w[0]] = function () {
      var r = f.apply(fs, arguments);
      if (r) used(arguments[w[1]], w[2]);
      return r;
    };
  });
  // A renamed file is created by the game only if the old name was and nothing was at the new name before (a game
  // writing a temporary file and renaming it over its save keeps the save "used"; renaming a user's file does not
  // make it the game's).
  var rename = fs.rename;
  fs.rename = function (from, to) {
    var created = made.indexOf(fs.normalize(from)) >= 0 && !fs.exists(to);
    var r = rename.apply(fs, arguments);
    if (r) used(to, created);
    return r;
  };
  var remove = fs.remove;
  fs.remove = function (path) {
    if (fs.exists(path)) used(path, false); // the delete-then-create rewrite pattern: the file was already there
    return remove.apply(fs, arguments);
  };
  var open = fs.open, write = fs.write, ftruncate = fs.ftruncate, close = fs.close;
  fs.open = function (path, cb) {
    return open.call(fs, path, function (fd) {
      if (fd >= 0) {
        byFd[fd] = path;
        used(path, false);
      }
      cb(fd);
    });
  };
  fs.write = function (fd) {
    if (byFd[fd]) used(byFd[fd], false);
    return write.apply(fs, arguments);
  };
  fs.ftruncate = function (fd) {
    if (byFd[fd]) used(byFd[fd], false);
    return ftruncate.apply(fs, arguments);
  };
  fs.close = function (fd) {
    delete byFd[fd];
    return close.apply(fs, arguments);
  };

  function walk(dir, out) {
    if (!fs.exists(dir)) return out;
    fs.list(dir).forEach(function (n) {
      var p = dir + "/" + n.replace(/\/$/, "");
      if (n.slice(-1) === "/") walk(p, out);
      else out.push(p);
    });
    return out;
  }

  // Slot paths: "@rms/<name>" for the record stores, so a slot does not depend on the storage id; card paths as they are.
  function rel(path) {
    return path.indexOf(rmsDir + "/") === 0 ? "@rms" + path.slice(rmsDir.length) : path;
  }

  function abs(path) {
    return path.indexOf("@rms/") === 0 ? rmsDir + path.slice(4) : path;
  }

  function snapshot(name, auto) {
    if (window.myflushAll) myflushAll();
    var paths = walk(rmsDir, []).concat(card.filter(function (p) { return fs.exists(p) && !fs.stat(p).isDir; }));
    return {
      key: game + "\n" + name, game: game, name: name, auto: !!auto, at: Date.now(),
      files: paths.map(function (p) { return { path: rel(p), data: fs.getBlob(p) || new Blob() }; })
    };
  }

  // Leaves the record stores exactly as in the slot and writes the slot's card files; card files the game created
  // that the slot does not have are deleted, other card files are left alone. Returns false if a file stayed open.
  function apply(slot) {
    var ok = true;
    // An imported file can name any path: only this game's record stores and memory-card files are written.
    var files = slot.files.map(function (f) { return { path: fs.normalize(abs(f.path)), data: f.data }; }).filter(function (f) {
      return f.path.split("/").indexOf("..") < 0 &&
        (f.path.indexOf(rmsDir + "/") === 0 || roots.some(function (r) { return f.path.indexOf(r) === 0; }));
    });
    var paths = files.map(function (f) { return f.path; });
    // A card file the restore brings back where nothing was before counts as created (its contents are in the slot,
    // so a later restore may remove it again); one that was already there stays merely used.
    var fresh = paths.filter(function (p) { return !fs.exists(p) && card.indexOf(p) < 0; });
    // The restore's own deletes and writes are not tracked as the game's.
    untracked++;
    try {
      walk(rmsDir, []).concat(made.filter(function (p) { return paths.indexOf(p) < 0; }), paths).forEach(function (p) {
        if (fs.exists(p) && !fs.stat(p).isDir && !fs.remove(p)) ok = false;
      });
      files.forEach(function (f) {
        fs.mkdirp(fs.dirname(f.path));
        if (!fs.create(f.path, f.data)) ok = false;
      });
    } finally {
      untracked--;
    }
    paths.forEach(function (p) { used(p, fresh.indexOf(p) >= 0); });
    fs.syncStore();
    return ok;
  }

  var store = {
    db: null,
    run: function (mode, fn) {
      var self = this;
      if (!self.db) {
        self.db = new Promise(function (resolve, reject) {
          var req = indexedDB.open("xiaochao.saves", 1);
          req.onupgradeneeded = function () {
            req.result.createObjectStore("slots", { keyPath: "key" }).createIndex("game", "game");
          };
          req.onsuccess = function () { resolve(req.result); };
          req.onerror = function () { reject(req.error); };
        });
      }
      return self.db.then(function (db) {
        return new Promise(function (resolve, reject) {
          var tx = db.transaction("slots", mode), req = fn(tx.objectStore("slots"));
          tx.oncomplete = function () { resolve(req && req.result); };
          tx.onerror = function () { reject(tx.error); };
        });
      });
    },
    list: function () {
      return this.run("readonly", function (s) { return s.index("game").getAll(game); });
    },
    get: function (key) {
      return this.run("readonly", function (s) { return s.get(key); });
    },
    put: function (slot) {
      return this.run("readwrite", function (s) { return s.put(slot); });
    },
    remove: function (key) {
      return this.run("readwrite", function (s) { return s.delete(key); });
    }
  };

  function list() {
    return store.list().then(function (slots) {
      return slots.sort(function (a, b) { return b.at - a.at; });
    });
  }

  // Resolves to the slot's name, with a suffix when the name is already taken (the store keys slots by name).
  function save(name) {
    return list().then(function (slots) {
      var taken = slots.map(function (s) { return s.name; }), n = name;
      for (var i = 2; taken.indexOf(n) >= 0; i++) n = name + " (" + i + ")";
      return store.put(snapshot(n, false)).then(function () { return n; });
    });
  }

  function stamp(t) {
    var d = new Date(t), two = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate()) + " " + two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds());
  }

  // Keeps the newest AUTO_KEEP automatic backups.
  function backup() {
    return store.put(snapshot(tr("Автокопия", "Auto backup", "自动备份") + " " + stamp(Date.now()), true)).then(list).then(function (slots) {
      return Promise.all(slots.filter(function (s) { return s.auto; }).slice(AUTO_KEEP).map(function (s) { return store.remove(s.key); }));
    });
  }

  function applyPending() {
    var key = readLocal(pendingKey, null);
    if (!key) return null;
    return store.get(key).then(function (slot) {
      writeLocal(pendingKey, null);
      if (!slot) return;
      return backup().then(function () {
        apply(slot);
        if (window.Feedback) Feedback.ok(tr("Восстановлено: ", "Restored: ", "已恢复存档：") + slot.name);
      });
    }).catch(function (e) {
      console.error("save slot restore failed", e);
    });
  }
  loadingPromises.push(initFS.then(applyPending));

  function toBase64(blob) {
    return blob.arrayBuffer().then(function (buf) {
      var bytes = new Uint8Array(buf), s = "";
      for (var i = 0; i < bytes.length; i += 32768) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
      return btoa(s);
    });
  }

  function encode(slot) {
    return Promise.all(slot.files.map(function (f) { return toBase64(f.data); })).then(function (data) {
      return JSON.stringify({
        format: FORMAT, version: 1, game: slot.game, name: slot.name, at: slot.at,
        files: slot.files.map(function (f, i) { return { path: f.path, data: data[i] }; })
      });
    });
  }

  // Throws a user-facing message for a file that is not a save of this game.
  function decode(text) {
    var o;
    try {
      o = JSON.parse(text);
    } catch (e) {}
    if (!o || o.format !== FORMAT || !Array.isArray(o.files)) throw new Error(tr("Это не файл сохранений", "Not a save file", "不是存档文件"));
    if (o.game !== game) throw new Error(tr("Сохранение другой игры", "This save belongs to another game", "这是另一个游戏的存档"));
    return {
      game: game, name: String(o.name || ""), auto: false, at: +o.at || Date.now(),
      files: o.files.map(function (f) {
        var s = atob(f.data), bytes = new Uint8Array(s.length);
        for (var i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
        return { path: String(f.path), data: new Blob([bytes]) };
      })
    };
  }

  return {
    list: list,
    save: save,
    remove: function (key) { return store.remove(key); },
    restore: function (key) { writeLocal(pendingKey, key); },
    cancelRestore: function () { writeLocal(pendingKey, null); },
    pending: function () { return readLocal(pendingKey, null); },
    exportText: function (key) { return store.get(key).then(encode); },
    // Runs fn without counting its file changes as the game's (the file manager's uploads, renames and deletes).
    untracked: function (fn) {
      untracked++;
      try {
        return fn();
      } finally {
        untracked--;
      }
    },
    importText: function (text, taken) {
      var slot = decode(text);
      while (taken.indexOf(slot.name) >= 0) slot.name += " · " + tr("импорт", "imported", "导入");
      slot.key = game + "\n" + slot.name;
      return store.put(slot).then(function () { return slot.name; });
    },
    size: function (slot) {
      return slot.files.reduce(function (n, f) { return n + f.data.size; }, 0);
    },
    stamp: stamp,
    // For tests.
    store: store, apply: apply, snapshot: snapshot, applyPending: applyPending
  };
})();
