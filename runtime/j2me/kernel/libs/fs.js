var DEBUG_FS = false;
var fs = function() {
  var reportRequestError = function(type, request) {
    console.error(type + " error " + request.error.name);
  };
  var Store = function() {
    this.map = new Map;
    this.changesToSync = new Map;
    this.db = null;
  };
  Store.DBNAME = "asyncStorage";
  Store.DBVERSION = 4;
  Store.DBSTORENAME_1 = "keyvaluepairs";
  Store.DBSTORENAME_2 = "fs";
  Store.DBSTORENAME_4 = "fs4";
  Store.DBSTORENAME = Store.DBSTORENAME_4;
  Store.prototype.upgrade = {"1to2":function(db, transaction, next) {
    var newObjectStore = db.createObjectStore(Store.DBSTORENAME_2);
    var oldObjectStore = transaction.objectStore(Store.DBSTORENAME_1);
    var oldRecords = {};
    oldObjectStore.openCursor().onsuccess = function(event) {
      var cursor = event.target.result;
      if (cursor) {
        oldRecords[cursor.key] = cursor.value;
        cursor.continue();
        return;
      }
      for (var key in oldRecords) {
        if (key[0] == "!") {
          continue;
        }
        var oldRecord = oldRecords[key];
        var oldStat = oldRecords["!" + key];
        var newRecord = oldStat;
        if (newRecord.isDir) {
          newRecord.files = oldRecord;
        } else {
          newRecord.data = oldRecord;
        }
        newObjectStore.put(newRecord, key);
      }
      db.deleteObjectStore(Store.DBSTORENAME_1);
      next();
    };
  }, "2to3":function(db, transaction, next) {
    var objectStore = transaction.objectStore(Store.DBSTORENAME_2);
    objectStore.createIndex("parentDir", "parentDir", {unique:false});
    objectStore.openCursor().onsuccess = function(event) {
      var cursor = event.target.result;
      if (cursor) {
        var newRecord = cursor.value;
        if (newRecord.isDir) {
          delete newRecord.files;
        }
        var path = cursor.key;
        newRecord.parentDir = path === "/" ? null : dirname(path);
        cursor.update(newRecord);
        cursor.continue();
      } else {
        next();
      }
    };
  }, "3to4":function(db, transaction, next) {
    var newObjectStore = db.createObjectStore(Store.DBSTORENAME_4, {keyPath:"pathname"});
    newObjectStore.createIndex("parentDir", "parentDir", {unique:false});
    var oldObjectStore = transaction.objectStore(Store.DBSTORENAME_2);
    oldObjectStore.openCursor().onsuccess = function(event) {
      var cursor = event.target.result;
      if (cursor) {
        var newRecord = cursor.value;
        newRecord.pathname = cursor.key;
        newObjectStore.put(newRecord);
        cursor.continue();
        return;
      }
      db.deleteObjectStore(Store.DBSTORENAME_2);
      next();
    };
  }};
  Store.prototype.init = function(cb) {
    var openreq = indexedDB.open(Store.DBNAME, Store.DBVERSION);
    openreq.onerror = function() {
      console.error("error opening database: " + openreq.error.name);
    };
    openreq.onupgradeneeded = function(event) {
      if (DEBUG_FS) {
        console.log("upgrade needed from " + event.oldVersion + " to " + event.newVersion);
      }
      var db = event.target.result;
      var transaction = openreq.transaction;
      if (event.oldVersion == 0) {
        var objectStore = openreq.result.createObjectStore(Store.DBSTORENAME, {keyPath:"pathname"});
        objectStore.createIndex("parentDir", "parentDir", {unique:false});
      } else {
        var version = event.oldVersion;
        var next = function() {
          if (version < event.newVersion) {
            if (DEBUG_FS) {
              console.log("upgrading from " + version + " to " + (version + 1));
            }
            this.upgrade[version + "to" + ++version].bind(this)(db, transaction, next);
          }
        }.bind(this);
        next();
      }
    }.bind(this);
    openreq.onsuccess = function() {
      this.db = openreq.result;
      var transaction = this.db.transaction(Store.DBSTORENAME, "readonly");
      if (DEBUG_FS) {
        console.log("getAll initiated");
      }
      var objectStore = transaction.objectStore(Store.DBSTORENAME);
      var then = performance.now();
      objectStore.getAll().onsuccess = function(event) {
        var records = event.target.result;
        for (var i = 0;i < records.length;++i) {
          this.map.set(records[i].pathname, records[i]);
        }
        if (DEBUG_FS) {
          console.log("getAll completed in " + (performance.now() - then) + "ms");
        }
        cb();
      }.bind(this);
    }.bind(this);
  };
  Store.prototype.getItem = function(key) {
    if (this.map.has(key)) {
      return this.map.get(key);
    }
    var value = null;
    this.map.set(key, value);
    return value;
  };
  Store.prototype.setItem = function(key, value) {
    this.map.set(key, value);
    this.changesToSync.set(key, {type:"put", value:value});
  };
  Store.prototype.removeItem = function(key) {
    this.map.set(key, null);
    this.changesToSync.set(key, {type:"delete"});
  };
  Store.prototype.clear = function() {
    this.map.clear();
    this.changesToSync.clear();
    var transaction = this.db.transaction(Store.DBSTORENAME, "readwrite");
    if (DEBUG_FS) {
      console.log("clear initiated");
    }
    var objectStore = transaction.objectStore(Store.DBSTORENAME);
    var req = objectStore.clear();
    req.onerror = function() {
      console.error("Error clearing store: " + req.error.name);
    };
    transaction.oncomplete = function() {
      if (DEBUG_FS) {
        console.log("clear completed");
      }
    };
  };
  Store.prototype.sync = function(cb) {
    cb = cb || function() {
    };
    if (this.changesToSync.size == 0) {
      nextTickBeforeEvents(cb);
      return;
    }
    var transaction = this.db.transaction(Store.DBSTORENAME, "readwrite");
    if (DEBUG_FS) {
      console.log("sync initiated");
    }
    var objectStore = transaction.objectStore(Store.DBSTORENAME);
    this.changesToSync.forEach(function(change, key) {
      var req;
      if (change.type == "put") {
        change.value.pathname = key;
        req = objectStore.put(change.value);
        if (DEBUG_FS) {
          console.log("put " + key);
        }
        req.onerror = function() {
          console.error("Error putting " + key + ": " + req.error.name);
        };
      } else {
        if (change.type == "delete") {
          req = objectStore.delete(key);
          if (DEBUG_FS) {
            console.log("delete " + key);
          }
          req.onerror = function() {
            console.error("Error deleting " + key + ": " + req.error.name);
          };
        }
      }
    }.bind(this));
    this.changesToSync.clear();
    transaction.oncomplete = function() {
      if (DEBUG_FS) {
        console.log("sync completed");
      }
      cb();
    };
  };
  Store.prototype.export = function(cb) {
    var records = {};
    var output = {};
    var promises = [];
    this.sync(function() {
      var transaction = this.db.transaction(Store.DBSTORENAME, "readonly");
      if (DEBUG_FS) {
        console.log("export initiated");
      }
      var objectStore = transaction.objectStore(Store.DBSTORENAME);
      var req = objectStore.openCursor();
      req.onerror = function() {
        console.error("export error " + req.error);
      };
      req.onsuccess = function(event) {
        var cursor = event.target.result;
        if (cursor) {
          records[cursor.key] = cursor.value;
          cursor.continue();
        } else {
          Object.keys(records).forEach(function(key) {
            if (DEBUG_FS) {
              console.log("exporting " + key);
            }
            var record = records[key];
            if (record.isDir) {
              output[key] = record;
            } else {
              if (record.size === 0) {
                record.data = [];
                output[key] = record;
              } else {
                promises.push(new Promise(function(resolve, reject) {
                  var reader = new FileReader;
                  reader.addEventListener("error", function() {
                    reject("Failed to read: " + key);
                  });
                  reader.addEventListener("load", function() {
                    record.data = Array.prototype.slice.call(new Int8Array(reader.result));
                    output[key] = record;
                    resolve();
                  });
                  reader.readAsArrayBuffer(record.data);
                }));
              }
            }
          });
          Promise.all(promises).then(function() {
            var blob = new Blob([JSON.stringify(output)]);
            if (DEBUG_FS) {
              console.log("export completed");
            }
            cb(blob);
          }, function(reason) {
            console.error("Failed to export: " + reason);
          });
        }
      };
    }.bind(this));
  };
  Store.prototype.import = function(file, cb) {
    var reader = new FileReader;
    reader.onload = function() {
      var input = JSON.parse(reader.result);
      var transaction = this.db.transaction(Store.DBSTORENAME, "readwrite");
      if (DEBUG_FS) {
        console.log("import initiated");
      }
      this.map.clear();
      var objectStore = transaction.objectStore(Store.DBSTORENAME);
      var req = objectStore.clear();
      req.onerror = reportRequestError.bind(null, "import", req);
      Object.keys(input).forEach(function(key) {
        if (DEBUG_FS) {
          console.log("importing " + key);
        }
        var record = input[key];
        if (!record.isDir) {
          record.data = new Blob([new Int8Array(record.data)]);
        }
        this.map.set(key, record);
        record.pathname = key;
        var req = objectStore.put(record);
        req.onerror = reportRequestError.bind(null, "import", req);
      }.bind(this));
      transaction.oncomplete = function() {
        if (DEBUG_FS) {
          console.log("import completed");
        }
        cb();
      };
    }.bind(this);
    reader.readAsText(file);
  };
  var store = new Store;
  var FileBuffer = function(array) {
    this.array = array;
    this.contentSize = array.byteLength;
  };
  FileBuffer.prototype.setSize = function(newContentSize) {
    if (newContentSize < this.array.byteLength) {
      this.contentSize = newContentSize;
      return;
    }
    var newBufferSize = 512;
    if (newContentSize < 524288) {
      while (newContentSize > newBufferSize) {
        newBufferSize <<= 1;
      }
    } else {
      while (newContentSize > newBufferSize) {
        newBufferSize += 524288;
      }
    }
    var newArray = new Int8Array(newBufferSize);
    newArray.set(this.array);
    this.array = newArray;
    this.contentSize = newContentSize;
  };
  FileBuffer.prototype.getContent = function() {
    return this.array.subarray(0, this.contentSize);
  };
  function normalizePath(path) {
    if (path.length != 1 && path.lastIndexOf("/") == path.length - 1) {
      path = path.substring(0, path.length - 1);
    }
    path = path.replace(/\/{2,}/, "/");
    return path;
  }
  function dirname(path) {
    path = normalizePath(path);
    var index = path.lastIndexOf("/");
    if (index == -1) {
      return ".";
    }
    while (index >= 0 && path[index] == "/") {
      --index;
    }
    var dir = path.slice(0, index + 1);
    if (dir == "") {
      dir = "/";
    }
    return dir;
  }
  function basename(path) {
    return path.slice(path.lastIndexOf("/") + 1);
  }
  function initRootDir() {
    if (!store.getItem("/")) {
      store.setItem("/", {isDir:true, mtime:Date.now(), parentDir:null});
    }
  }
  function init(cb) {
    store.init(function() {
      setTimeout(function() {
        setInterval(flushAll, 5E3);
      }, 2E4);

      setTimeout(function() {
        setInterval(flushAllRms, 1E3);
      }, 1E3);

      initRootDir();
      cb();
    });
  }
  var openedFiles = new Map;
  var lastId = 2;
  function getBlob(path) {
    var record = store.getItem(normalizePath(path));
    return record ? record.data : null;
  }
  function open(path, cb) {
    path = normalizePath(path);
    if (DEBUG_FS) {
      console.log("fs open " + path);
    }
    var record = store.getItem(path);
    var shared = null;
    openedFiles.forEach(function(f) {
      if (f.path === path) shared = f;
    });
    if (shared) {
      var id = ++lastId;
      openedFiles.set(id, {dirty:false, path:path, buffer:shared.buffer, mtime:shared.mtime, size:shared.size, position:0, record:shared.record});
      nextTickBeforeEvents(function() {
        cb(id);
      });
    } else if (record == null || record.isDir) {
      nextTickBeforeEvents(function() {
        cb(-1);
      });
    } else {
      var reader = new FileReader;
      reader.addEventListener("error", function() {
        console.error("Failed to read blob data from: " + path);
        nextTickBeforeEvents(function() {
          cb(-1);
        });
      });
      reader.addEventListener("load", function() {
        openedFiles.set(++lastId, {dirty:false, path:path, buffer:new FileBuffer(new Int8Array(reader.result)), mtime:record.mtime, size:record.size, position:0, record:record});
        cb(lastId);
      });
      reader.readAsArrayBuffer(record.data);
    }
  }
  function close(fd) {
    if (fd < 0) {
      return;
    }
    var file = openedFiles.get(fd);
    if (file) {
      if (DEBUG_FS) {
        console.log("fs close " + file.path);
      }
      flush(fd);
      openedFiles.delete(fd);
    }
  }
  function read(fd, from, to) {
    var file = openedFiles.get(fd);
    if (!file) {
      return null;
    }
    if (DEBUG_FS) {
      console.log("fs read " + file.path);
    }
    var buffer = file.buffer;
    if (typeof from === "undefined") {
      from = file.position;
    }
    if (!to || to > buffer.contentSize) {
      to = buffer.contentSize;
    }
    if (from > buffer.contentSize) {
      from = buffer.contentSize;
    }
    file.position += to - from;
    return buffer.array.subarray(from, to);
  }
  function write(fd, data, offset, length, from) {
    var file = openedFiles.get(fd);
    if (DEBUG_FS) {
      console.log("fs write " + file.path);
    }
    if (typeof from == "undefined") {
      from = file.position;
    }
    var buffer = file.buffer;
    if (from > buffer.contentSize) {
      from = buffer.contentSize;
    }
    var newLength = from + length > buffer.contentSize ? from + length : buffer.contentSize;
    buffer.setSize(newLength);
    if (length > 128) {
      buffer.array.set(data.subarray(offset, offset + length), from);
    } else {
      for (var i = 0;i < length;i++) {
        buffer.array[from + i] = data[offset + i];
      }
    }
    file.position = from + length;
    file.mtime = Date.now();
    file.size = buffer.contentSize;
    file.dirty = true;
  }
  function getpos(fd) {
    return openedFiles.get(fd).position;
  }
  function setpos(fd, pos) {
    openedFiles.get(fd).position = pos;
  }
  function getsize(fd) {
    var file = openedFiles.get(fd);
    if (!file) {
      return -1;
    }
    return file.buffer.contentSize;
  }
  function flush(fd) {
    var openedFile = openedFiles.get(fd);
    if (DEBUG_FS) {
      console.log("fs flush " + openedFile.path);
    }
    if (!openedFile.dirty) {
      return;
    }
    openedFile.record.data = new Blob([openedFile.buffer.getContent()]);
    openedFile.record.mtime = openedFile.mtime;
    openedFile.record.size = openedFile.buffer.contentSize;
    store.setItem(openedFile.path, openedFile.record);
    openedFiles.forEach(function(f) {
      if (f.path === openedFile.path) f.dirty = false;
    });
  }
  function flushAll(callback) {
    openedFiles.forEach(function(f, fd) {
      if (f.dirty) flush(fd);
    });
    syncStore(typeof callback === "function" ? callback : undefined);
  }
  function flushAllRms() {
    openedFiles.forEach(function(f, fd) {
      if (f.dirty && f.path.startsWith(RECORD_STORE_BASE)) flush(fd);
    });
    syncStore();
  }
  
  myflushAll = flushAll;
  
  window.addEventListener("beforeunload", flushAll);
  function list(path) {
    path = normalizePath(path);
    if (DEBUG_FS) {
      console.log("fs list " + path);
    }
    var record = store.getItem(path);
    if (record == null) {
      throw new Error("Path does not exist");
    }
    if (!record.isDir) {
      throw new Error("Path is not a directory");
    }
    var files = [];
    store.map.forEach(function(value, key) {
      if (value && value.parentDir === path) {
        files.push(basename(key) + (value.isDir ? "/" : ""));
      }
    });
    return files.sort();
  }
  function exists(path) {
    path = normalizePath(path);
    var record = store.getItem(path);
    if (DEBUG_FS) {
      console.log("fs exists " + path + ": " + !!record);
    }
    return !!record;
  }
  function truncate(path, size) {
    path = normalizePath(path);
    if (DEBUG_FS) {
      console.log("fs truncate " + path);
    }
    var record = store.getItem(path);
    if (record == null || record.isDir) {
      return false;
    }
    if (size >= record.size) {
      return true;
    }
    record.data = record.data.slice(0, size || 0, record.data.type);
    record.mtime = Date.now();
    record.size = size || 0;
    store.setItem(path, record);
    return true;
  }
  function ftruncate(fd, size) {
    var file = openedFiles.get(fd);
    if (DEBUG_FS) {
      console.log("fs ftruncate " + file.path);
    }
    if (size != file.buffer.contentSize) {
      file.buffer.setSize(size);
      file.dirty = true;
      file.mtime = Date.now();
      file.size = size;
    }
  }
  function remove(path) {
    path = normalizePath(path);
    if (DEBUG_FS) {
      console.log("fs remove " + path);
    }

    var datas = openedFiles.values();
    for (var i = 0; i < openedFiles.size; i++) {   
      var file=datas.next().value; 
      if (file.path === path) {
        if (DEBUG_FS) {
          console.log("file is open");
        }
        return false;
      }
    }
    var record = store.getItem(path);
    if (!record) {
      if (DEBUG_FS) {
        console.log("file does not exist");
      }
      return false;
    }
    if (record.isDir) {
      var datas = store.map.values();
      for (var i = 0; i < store.map.size; i++) {   
        var value=datas.next().value; 
        if (value && value.parentDir === path) {
          if (DEBUG_FS) {
            console.log("directory is not empty");
          }
          return false;
        }
      }
    }
    store.removeItem(path);
    return true;
  }
  function createInternal(path, record) {
    var name = basename(path);
    var dir = dirname(path);
    var parentRecord = store.getItem(dir);
    if (parentRecord === null || !parentRecord.isDir) {
      console.error("parent directory '" + dir + "' doesn't exist or isn't a directory");
      return false;
    }
    var existingRecord = store.getItem(path);
    if (existingRecord) {
      if (DEBUG_FS) {
        console.error("file '" + path + "' already exists");
      }
      return false;
    }
    store.setItem(path, record);
    return true;
  }
  function create(path, blob) {
    path = normalizePath(path);
    if (DEBUG_FS) {
      console.log("fs create " + path);
    }
    var record = {isDir:false, mtime:Date.now(), data:blob, size:blob.size, parentDir:dirname(path)};
    return createInternal(path, record);
  }
  function mkdir(path) {
    path = normalizePath(path);
    if (DEBUG_FS) {
      console.log("fs mkdir " + path);
    }
    var record = {isDir:true, mtime:Date.now(), parentDir:dirname(path)};
    return createInternal(path, record);
  }
  function mkdirp(path) {
    if (DEBUG_FS) {
      console.log("fs mkdirp " + path);
    }
    if (path[0] !== "/") {
      console.error("mkdirp called on relative path: " + path);
      return false;
    }
    var parts = normalizePath(path).split("/").slice(1);
    var partPath = "";
    function mkpart(created) {
      if (!created) {
        return false;
      }
      if (!parts.length) {
        return true;
      }
      partPath += "/" + parts.shift();
      var record = store.getItem(partPath);
      if (!record) {
        return mkpart(mkdir(partPath));
      } else {
        if (record.isDir) {
          return mkpart(true);
        } else {
          console.error("mkdirp called on path with non-dir part: " + partPath);
          return false;
        }
      }
    }
    return mkpart(true);
  }
  function size(path) {
    path = normalizePath(path);
    if (DEBUG_FS) {
      console.log("fs size " + path);
    }
    var record = store.getItem(path);
    if (record == null || record.isDir) {
      return -1;
    } else {
      return record.size;
    }
  }
  function rename(oldPath, newPath) {
    oldPath = normalizePath(oldPath);
    newPath = normalizePath(newPath);
    if (DEBUG_FS) {
      console.log("fs rename " + oldPath + " -> " + newPath);
    }
    var datas = openedFiles.values();
    for (var i = 0; i < openedFiles.size; i++) {   
      var file=datas.next().value;  
      if (file.path === oldPath) {
        if (DEBUG_FS) {
          console.log("file is open");
        }
        return false;
      }
    }
    var oldRecord = store.getItem(oldPath);
    if (oldRecord == null) {
      return false;
    }
    if (oldRecord.isDir) {
      var datas = store.map.values();
      for (var i = 0; i < store.map.size; i++) {   
        var value=datas.next().value;   
        if (value && value.parentDir === oldPath) {
          console.error("rename directory containing files not implemented: " + oldPath + " to " + newPath);
          return false;
        }
      }
    }
    store.removeItem(oldPath);
    oldRecord.parentDir = dirname(newPath);
    store.setItem(newPath, oldRecord);
    return true;
  }
  function stat(path) {
    path = normalizePath(path);
    if (DEBUG_FS) {
      console.log("fs stat " + path);
    }
    var record = store.getItem(path);
    if (record === null) {
      return null;
    }
    return {isDir:record.isDir, mtime:record.mtime, size:record.size};
  }
  function clear() {
    store.clear();
    initRootDir();
  }
  function syncStore(cb) {
    store.sync(cb);
  }
  function createUniqueFile(parentDir, completeName, blob) {
    var name = completeName;
    var ext = "";
    var extIndex = name.lastIndexOf(".");
    if (extIndex !== -1) {
      ext = name.substring(extIndex);
      name = name.substring(0, extIndex);
    }
    var i = 0;
    function tryFile(fileName) {
      if (exists(parentDir + "/" + fileName)) {
        i++;
        return tryFile(name + "-" + i + ext);
      } else {
        mkdir(parentDir);
        create(parentDir + "/" + fileName, blob);
        return fileName;
      }
    }
    return tryFile(completeName);
  }
  function exportStore(cb) {
    return store.export(cb);
  }
  function importStore(blob, cb) {
    return store.import(blob, cb);
  }
  function deleteDatabase() {
    return new Promise(function(resolve, reject) {
      store.db = null;
      var request = indexedDB.deleteDatabase(Store.DBNAME);
      request.onsuccess = resolve;
      request.onerror = function() {
        reject(request.error.name);
      };
    });
  }
  return {normalize:normalizePath, dirname:dirname, init:init, open:open, close:close, read:read, write:write, getpos:getpos, setpos:setpos, getsize:getsize, flush:flush, list:list, exists:exists, truncate:truncate, ftruncate:ftruncate, remove:remove, create:create, mkdir:mkdir, mkdirp:mkdirp, size:size, rename:rename, stat:stat, clear:clear, syncStore:syncStore, exportStore:exportStore, importStore:importStore, deleteDatabase:deleteDatabase, createUniqueFile:createUniqueFile, getBlob:getBlob};
}();
