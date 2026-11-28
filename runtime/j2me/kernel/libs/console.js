(function() {
  var windowConsole = window.console;
  var LOG_LEVELS = {trace:0, log:1, info:2, warn:3, error:4, silent:5};
  var ENABLED_CONSOLE_TYPES = (config.logConsole || "page").split(",");
  var minLogLevel = LOG_LEVELS[config.logLevel || (config.release ? "error" : "log")];
  var startTime = performance.now();
  function LogItem(levelName, args) {
    if (levelName === "trace") {
      this.stack = (new Error).stack.split("\n").filter(function(line) {
        return line.indexOf("console.js") !== -1;
      }).join("\n");
    }
    this.levelName = levelName;
    this.ctx = typeof $ !== "undefined" && $ ? $.ctx : null;
    this.logLevel = LOG_LEVELS[levelName];
    this.args = args;
    this.time = performance.now() - startTime;
  }
  function padRight(str, c, n) {
    var length = str.length;
    if (!c || length >= n) {
      return str;
    }
    var max = (n - length) / c.length;
    for (var i = 0;i < max;i++) {
      str += c;
    }
    return str;
  }
  LogItem.prototype = {get messagePrefix() {
    var s = typeof J2ME !== "undefined" ? J2ME.Context.currentContextPrefix() : "";
    if (false) {
      s = this.time.toFixed(2) + " " + s;
    }
    return padRight(s.toString(), " ", 8) + " | ";
  }, get message() {
    if (this._message === undefined) {
      this._message = this.messagePrefix + this.args.join(" ") + " ";
    }
    return this._message;
  }, get searchPredicate() {
    if (this._searchPredicate === undefined) {
      this._searchPredicate = this.message.toLowerCase();
    }
    return this._searchPredicate;
  }, toHtmlElement:function() {
    if (this._cachedElement === undefined) {
      var div = document.createElement("div");
      div.classList.add("log-item");
      div.classList.add("log-item-" + this.levelName);
      div.textContent = this.message + "\n";
      this._cachedElement = div;
    }
    return this._cachedElement;
  }, matchesCurrentFilters:function() {
    return this.logLevel >= minLogLevel && (CONSOLES.page.currentFilterText === "" || this.searchPredicate.indexOf(CONSOLES.page.currentFilterText) !== -1);
  }};
  function PageConsole(selector) {
    this.el = document.querySelector(selector);
    this.items = [];
    this.shouldAutoScroll = true;
    this.currentFilterText = "";
    window.addEventListener("console-filters-changed", this.onFiltersChanged.bind(this));
    window.addEventListener("console-clear", this.onClear.bind(this));
  }
  PageConsole.prototype = {push:function(item) {
    this.items.push(item);
    if (item.matchesCurrentFilters(item)) {
      var wasAtBottom = this.isScrolledToBottom();
      this.el.appendChild(item.toHtmlElement());
      if (this.shouldAutoScroll && wasAtBottom) {
        this.el.scrollTop = this.el.scrollHeight;
      }
    }
  }, isScrolledToBottom:function() {
    var fudgeFactor = 10;
    return this.el.scrollTop + this.el.clientHeight > this.el.scrollHeight - fudgeFactor;
  }, onFiltersChanged:function() {
    var fragment = document.createDocumentFragment();
    this.items.forEach(function(item) {
      if (item.matchesCurrentFilters()) {
        fragment.appendChild(item.toHtmlElement());
      }
    }, this);
    this.el.innerHTML = "";
    this.el.appendChild(fragment);
  }, onClear:function() {
    this.items = [];
    this.el.innerHTML = "";
  }};
  function WebConsole() {
  }
  WebConsole.prototype = {push:function(item) {
    if (item.matchesCurrentFilters()) {
      if (consoleBuffer.length) {
        flushConsoleBuffer();
      }
      windowConsole[item.levelName].apply(windowConsole, [item.message]);
    }
  }};
  function NativeConsole() {
  }
  NativeConsole.prototype = {push:function(item) {
    if (item.matchesCurrentFilters()) {
      dump(item.message + "\n");
    }
  }};
  function RawConsoleForTests(selector) {
    this.el = document.querySelector(selector);
  }
  RawConsoleForTests.prototype = {push:function(item) {
    if (item.matchesCurrentFilters()) {
      this.el.textContent += item.levelName[0].toUpperCase() + " " + item.args.join(" ") + "\n";
    }
  }};
  function TerminalConsole(selector) {
    this.buffer = new Terminal.Buffer;
    this.view = new Terminal.View(new Terminal.Screen(document.querySelector(selector), 10), this.buffer);
    this.count = 0;
    window.addEventListener("console-clear", this.onClear.bind(this));
    window.addEventListener("console-save", this.onSave.bind(this));
  }
  var contextColors = ["#111111", "#222222", "#333333", "#444444", "#555555", "#666666"];
  function toRGB565(r, g, b) {
    return (r / 256 * 32 & 31) << 11 | (g / 256 * 64 & 63) << 5 | (b / 256 * 32 & 31) << 0;
  }
  var colors = [toRGB565(255, 255, 255), toRGB565(255, 255, 255), toRGB565(255, 255, 255), toRGB565(255, 255, 0), toRGB565(255, 0, 0), toRGB565(0, 0, 0)];
  var lastTime = 0;
  TerminalConsole.prototype = {push:function(item) {
    if (item.matchesCurrentFilters()) {
      this.buffer.color = colors[item.logLevel];
      var thisTime = performance.now();
      var prefix = (thisTime - lastTime).toFixed(2) + " : ";
      prefix = "";
      lastTime = thisTime;
      this.buffer.writeString(prefix.padLeft(" ", 4) + item.logLevel + " " + item.message);
      this.buffer.writeLine();
      this.view.scrollToBottom();
    }
  }, onClear:function() {
    this.buffer.clear();
    this.view.scrollToBottom();
  }, onSave:function() {
    var string = this.buffer.toString();
    var b = this.buffer;
    var l = [];
    for (var i = 0;i < b.h;i++) {
      l.push(b.getLine(i));
    }
    var blob = new Blob([l.join("\n")], {type:"text/plain"});
    saveAs(blob, "console-" + Date.now() + ".txt");
  }};
  // var CONSOLES = {web:new WebConsole, page:new PageConsole("#consoleContainer"), native:new NativeConsole, raw:new RawConsoleForTests("#raw-console"), terminal:typeof Terminal === "undefined" ? new WebConsole : new TerminalConsole("#consoleContainer")};
  // if (ENABLED_CONSOLE_TYPES.length === 1 && ENABLED_CONSOLE_TYPES[0] === "web") {
  //   return;
  // }
  // document.querySelector("#console-clear").addEventListener("click", function() {
  //   try{
  //   window.dispatchEvent(new CustomEvent("console-clear"));
  // }catch(err){
  //   console.log(err);
  // }
  // });
  // document.querySelector("#console-save").addEventListener("click", function() {
  //   try{
  //   window.dispatchEvent(new CustomEvent("console-save"));
  // }catch(err){
  //   console.log(err);
  // }
  // });
  // var logLevelSelect = document.querySelector("#loglevel");
  // var consoleFilterTextInput = document.querySelector("#console-filter-input");
  // function updateFilters() {
  //   minLogLevel = logLevelSelect.value;
  //   CONSOLES.page.currentFilterText = consoleFilterTextInput.value.toLowerCase();
  //   try{
  //   window.dispatchEvent(new CustomEvent("console-filters-changed")); }catch(err){
  //     console.log(err);
  //   }
  // }
  // logLevelSelect.value = minLogLevel;
  // logLevelSelect.addEventListener("change", updateFilters);
  // consoleFilterTextInput.value = "";
  // consoleFilterTextInput.addEventListener("input", updateFilters);
  // var logAtLevel = function(levelName) {
  //   var item = new LogItem(levelName, Array.prototype.slice.call(arguments, 1));
  //   ENABLED_CONSOLE_TYPES.forEach(function(consoleType) {
  //     CONSOLES[consoleType].push(item);
  //   });
  // };
  //window.console = Object.create(windowConsole, {trace:{value:logAtLevel.bind(null, "trace")}, log:{value:logAtLevel.bind(null, "log")}, info:{value:logAtLevel.bind(null, "info")}, warn:{value:logAtLevel.bind(null, "warn")}, error:{value:logAtLevel.bind(null, "error")}});
})();
