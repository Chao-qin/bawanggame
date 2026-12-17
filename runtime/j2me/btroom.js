var BtRoom = (function () {
  var WORDS = ["volk", "lisa", "sokol", "kedr", "rys", "bars", "los", "orel", "yozh", "sova"];
  var MODES = [["create", tr("Создать", "Create", "创建")], ["join", tr("Подключиться", "Join", "加入")], ["near", tr("Рядом", "Nearby", "附近")]];
  var NETS = [["auto", tr("Авто", "Auto", "自动")], ["p2p", "P2P"], ["turn", "TURN"]];
  var ACTION = { create: tr("Создать комнату", "Create room", "创建房间"), join: tr("Подключиться", "Join", "加入"), near: tr("Играть рядом", "Play nearby", "与附近的人玩") };
  var overlay = el("div", "", { id: "btroom", hidden: true });
  var box = el("form", "panel-box bt-box", { noValidate: true, tabIndex: -1 });
  var current = { room: null, peers: 0, via: "" }, watchers = [];
  var handler = null, done = null, mode = "create", busy = false, stale = false;
  var form = { name: "", create: { room: "", pass: "" }, join: { room: "", pass: "" } };

  overlay.appendChild(box);

  function el(tag, cls, props) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (props) Object.keys(props).forEach(function (k) { e[k] = props[k]; });
    return e;
  }

  function txt(tag, cls, text) {
    return el(tag, cls, { textContent: text });
  }

  function rnd(n) {
    return String(Math.floor(Math.random() * Math.pow(10, n))).padStart(n, "0");
  }

  function stored() {
    try {
      return localStorage.getItem("btname");
    } catch (e) {
      return null;
    }
  }

  function remember(name) {
    try {
      if (name) localStorage.setItem("btname", name);
    } catch (e) {}
  }

  function fresh() {
    form.create = { room: WORDS[Math.floor(Math.random() * WORDS.length)] + "-" + rnd(2), pass: rnd(4), net: "auto" };
  }

  function field(label, value, props, onInput) {
    var wrap = el("label", "bt-field");
    var input = el("input", "", props);
    input.value = value;
    input.addEventListener("input", function () { onInput(input.value); });
    wrap.append(txt("span", "", label), input);
    return wrap;
  }

  function copy(btn, f) {
    var text = tr("Комната: ", "Room: ", "房间：") + f.room + tr("\nПароль: ", "\nPassword: ", "\n密码：") + f.pass;
    var ok = function () {
      btn.textContent = tr("Скопировано", "Copied", "已复制");
      setTimeout(function () { btn.textContent = tr("Скопировать", "Copy", "复制"); }, 1500);
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(ok, function () { fallback(text); ok(); });
    } else {
      fallback(text);
      ok();
    }
  }

  function fallback(text) {
    var t = el("textarea", "", { value: text });
    t.style.position = "fixed";
    t.style.opacity = "0";
    document.body.appendChild(t);
    t.select();
    try {
      document.execCommand("copy");
    } catch (e) {}
    t.remove();
  }

  function render(error) {
    box.textContent = "";
    var head = el("div", "pb-head");
    var title = el("div", "pb-title");
    title.append(txt("b", "", tr("Сетевая игра", "Multiplayer", "联机")));
    var x = el("button", "pb-close", { type: "button", title: tr("Закрыть", "Close", "关闭"), textContent: "✕" });
    x.addEventListener("click", function () { close(false); });
    head.append(title, x);

    var who = el("section");
    who.append(field(tr("Ваше имя в игре", "Your name in game", "游戏里的名字"), form.name, { maxLength: 16, autocomplete: "nickname", spellcheck: false }, function (v) { form.name = v; }));

    var seg = el("div", "seg");
    MODES.forEach(function (m) {
      var b = txt("button", mode === m[0] ? "on" : "", m[1]);
      b.type = "button";
      b.addEventListener("click", function () {
        mode = m[0];
        render();
      });
      seg.appendChild(b);
    });

    var body = el("section");
    body.appendChild(seg);
    if (mode === "near") {
      body.appendChild(txt("div", "sub", tr("Игроки из одной сети (один Wi‑Fi или один внешний IP) видят друг друга без комнаты и пароля.", "Players on the same network (same Wi‑Fi or public IP) see each other without a room or password.", "同一网络（同一 Wi‑Fi 或公网 IP）的玩家互相可见，不需要房间和密码。")));
    } else {
      var f = form[mode];
      body.append(
        field(tr("Название комнаты", "Room name", "房间名称"), f.room, { maxLength: 64, autocomplete: "off", spellcheck: false, autocapitalize: "none" }, function (v) { f.room = v; }),
        field(tr("Пароль", "Password", "密码"), f.pass, { maxLength: 64, autocomplete: "off", spellcheck: false, autocapitalize: "none" }, function (v) { f.pass = v; })
      );
      if (mode === "create") {
        var net = el("div", "bt-field");
        var ns = el("div", "seg");
        NETS.forEach(function (n) {
          var b = txt("button", f.net === n[0] ? "on" : "", n[1]);
          b.type = "button";
          b.addEventListener("click", function () {
            f.net = n[0];
            render();
          });
          ns.appendChild(b);
        });
        net.append(txt("span", "", tr("Соединение", "Connection", "连接方式")), ns);
        body.appendChild(net);
      }
      body.appendChild(txt("div", "sub", mode === "create"
        ? tr("Передайте второму игроку название и пароль любым способом. Он выберет «Подключиться».", "Send the room name and password to the other player any way you like. They choose “Join”.", "把房间名称和密码发给对方，对方选择「加入」。")
        : tr("Введите название и пароль, которые прислал создатель комнаты.", "Enter the name and password from the room creator.", "填写房主给你的房间名称和密码。")));
    }
    if (error) body.appendChild(txt("div", "bt-error", error));

    var foot = el("div", "pb-foot bt-foot");
    var go = el("button", "bt-go", { type: "submit", textContent: busy ? tr("Подключение…", "Connecting…", "正在连接…") : ACTION[mode], disabled: busy });
    foot.appendChild(go);
    if (mode === "create") {
      var cp = el("button", "ghost", { type: "button", textContent: tr("Скопировать", "Copy", "复制") });
      cp.addEventListener("click", function () { copy(cp, form[mode]); });
      foot.appendChild(cp);
    }
    box.append(head, who, body, foot);
    if (!overlay.hidden && !box.contains(document.activeElement)) box.focus({ preventScroll: true });
  }

  function close(ok) {
    if (busy) return;
    overlay.hidden = true;
    if (overlay.contains(document.activeElement)) document.activeElement.blur();
    var d = done;
    done = null;
    if (d) ok ? d.resolve() : d.reject();
  }

  function ask(r, error, attempt) {
    if (!r) {
      try {
        var saved = JSON.parse(sessionStorage.getItem('xiaochao.java-room-handoff') || 'null');
        if (saved && saved.expiresAt > Date.now() && (saved.mode === 'join' || saved.mode === 'near')) r = saved;
      } catch (e) {}
    }
    if (r) {
      mode = r.mode;
      form.name = r.name || form.name;
      if (mode !== "near") form[mode] = { room: r.room, pass: r.pass, net: r.net || "auto" };
    }
    if (done) done.reject();
    return new Promise(function (resolve, reject) {
      done = { resolve: resolve, reject: reject, attempt: attempt };
      busy = false;
      stale = true;
      overlay.hidden = false;
      render(error);
    });
  }

  function status(room, peers, via, rtt) {
    current = { room: room, peers: peers, via: via, rtt: rtt || 0 };
    watchers.forEach(function (fn) { fn(current); });
  }

  box.addEventListener("submit", function (e) {
    e.preventDefault();
    if (busy || !done) return;
    var f = form[mode];
    form.name = form.name.trim();
    if (mode !== "near") {
      f.room = f.room.trim();
      if (!f.room) return render(tr("Введите название комнаты", "Enter a room name", "请填写房间名称"));
    }
    busy = true;
    render();
    done.attempt({ mode: mode, room: mode === "near" ? "" : f.room, pass: mode === "near" ? "" : f.pass, net: mode === "create" ? f.net : "auto", name: form.name }).then(function () {
      remember(form.name);
      try {
        var key = 'xiaochao.java-room-handoff';
        if (sessionStorage.getItem(key)) {
          sessionStorage.removeItem(key);
          window.parent.dispatchEvent(new Event('xiaochao:java-room-joined'));
        }
      } catch (e) {}
      busy = false;
      close(true);
    }, function (msg) {
      busy = false;
      render(msg);
    });
  });
  var backdrop = false;
  overlay.addEventListener("pointerdown", function (e) {
    stale = false;
    backdrop = e.target === overlay;
  }, true);
  ["mousedown", "click"].forEach(function (type) {
    overlay.addEventListener(type, function (e) {
      if (!stale) return;
      e.preventDefault();
      e.stopPropagation();
    }, true);
  });
  overlay.addEventListener("click", function (e) {
    if (e.target === overlay && backdrop) close(false);
  });
  overlay.addEventListener("keydown", function (e) {
    e.stopPropagation();
    if (e.key === "Escape") close(false);
  });
  overlay.addEventListener("keyup", function (e) { e.stopPropagation(); });
  form.name = new URLSearchParams(location.search).get("btname") || stored() || "Player" + rnd(2);
  fresh();
  function mount(root) {
    var host = root || document.querySelector(".runtime-overlay-root") || document.body;
    host.appendChild(overlay);
  }
  window.__XIAOCHAO_BTROOM_MOUNT__ = mount;
  mount();

  return {
    ask: ask,
    status: status,
    state: function () { return current; },
    name: function () { return form.name; },
    watch: function (fn) { watchers.push(fn); },
    change: function () { if (handler && overlay.hidden) handler(); },
    copy: function (btn) { copy(btn, current.room); },
    onSwitch: function (fn) { handler = fn; }
  };
})();
