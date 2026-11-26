/*
 * HOME TV — a standalone, remote-friendly IPTV player for LG webOS (and any browser).
 * Written in plain ES2015 (no async/await, no optional chaining) so it runs on older TV browsers.
 */
(function () {
  'use strict';

  var CFG = window.TV_CONFIG;
  var LS = window.localStorage;

  // ---------- Keys (LG webOS remote + keyboard) ----------
  var KEY = {
    LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13,
    BACK: 461, ESC: 27, BACKSPACE: 8,
    CH_UP: 33, CH_DOWN: 34,           // PageUp / PageDown = CH+ / CH- on LG
    RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406,
    PLAY: 415, PAUSE: 19, PLAYPAUSE: 10252, STOP: 413
  };

  // ---------- Helpers ----------
  function $(sel, root) { return (root || document).querySelector(sel); }
  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function load(key, def) { try { var v = LS.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
  function save(key, v) { try { LS.setItem(key, JSON.stringify(v)); } catch (e) { /* storage full */ } }
  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) { h = ((h << 5) - h + s.charCodeAt(i)) | 0; } return Math.abs(h); }
  function hue(name) { return hash(name) % 360; }
  function artBg(name) {
    var h = hue(name);
    return 'linear-gradient(135deg, hsl(' + h + ',55%,32%) 0%, hsl(' + ((h + 40) % 360) + ',60%,18%) 100%)';
  }
  function initials(name) {
    var w = name.replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
    if (!w.length) return name.slice(0, 2);
    if (w.length === 1) return w[0].slice(0, 3).toUpperCase();
    return (w[0][0] + w[1][0] + (w[2] ? w[2][0] : '')).toUpperCase();
  }
  var toastTimer;
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.className = 'show';
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.className = ''; }, 2200);
  }

  // ---------- M3U parsing ----------
  function parseM3U(text) {
    var out = [], lines = text.split(/\r?\n/), cur = null;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      if (line.indexOf('#EXTINF') === 0) {
        cur = { attrs: {} };
        var re = /([\w-]+)="([^"]*)"/g, m;
        while ((m = re.exec(line))) cur.attrs[m[1]] = m[2];
        var q = line.lastIndexOf('"');
        var c = line.indexOf(',', q > 0 ? q : 0);
        cur.rawName = c >= 0 ? line.slice(c + 1).trim() : 'Channel';
      } else if (line.charAt(0) === '#') {
        if (cur && line.indexOf('#EXTVLCOPT') === 0) cur.needsHeaders = true;
      } else if (cur) {
        cur.url = line;
        out.push(cur);
        cur = null;
      }
    }
    return out;
  }

  // ---------- Data model ----------
  var DB = { list: [], byUrl: {} };

  function addEntries(entries, langLabel, isCountry) {
    entries.forEach(function (e) {
      var ch = DB.byUrl[e.url];
      if (!ch) {
        var raw = e.rawName, quality = '', tags = [];
        raw = raw.replace(/\((\d{3,4}[pi])\)/i, function (_, q) { quality = q; return ''; });
        raw = raw.replace(/\[([^\]]+)\]/g, function (_, t) { tags.push(t); return ''; });
        var name = raw.replace(/\s+/g, ' ').trim() || 'Channel';
        var groups = (e.attrs['group-title'] || 'General').split(';').map(function (g) { return g.trim(); }).filter(Boolean);
        ch = {
          url: e.url, name: name, logo: e.attrs['tvg-logo'] || '', quality: quality, tags: tags,
          groups: groups, langs: [], india: false, tvgId: e.attrs['tvg-id'] || '', needsHeaders: !!e.needsHeaders
        };
        DB.byUrl[e.url] = ch;
        DB.list.push(ch);
      }
      var l = langLabel || e.attrs['tvg-language'];
      if (l && ch.langs.indexOf(l) < 0) ch.langs.push(l);
      if (isCountry) ch.india = true;
    });
  }

  function hidden(ch) {
    var n = ch.name.toLowerCase();
    if ((CFG.hideNamesContaining || []).some(function (w) { return n.indexOf(w.toLowerCase()) >= 0; })) return true;
    var hc = CFG.hideCategories || [];
    ch.groups = ch.groups.filter(function (g) { return hc.indexOf(g) < 0; });
    if (!ch.groups.length) ch.groups = ['General'];
    return false;
  }

  function fetchText(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.text();
    });
  }

  function loadData(force) {
    var cache = load('tv.cache', null);
    var fresh = cache && (Date.now() - cache.t) < CFG.cacheHours * 3600e3;
    if (cache && fresh && !force) return Promise.resolve(cache.sources);

    var srcs = CFG.languages.map(function (l) { return { label: l.label, url: l.url }; });
    srcs.push({ label: null, url: CFG.country.url, country: true });
    if (CFG.extraPlaylist) srcs.push({ label: null, url: CFG.extraPlaylist, extra: true });

    var status = $('#splash-status');
    var done = 0;
    return Promise.all(srcs.map(function (s) {
      return fetchText(s.url).then(function (txt) {
        done++; status.textContent = 'Loading channels… ' + done + '/' + srcs.length;
        return { label: s.label, country: !!s.country, text: txt };
      }).catch(function () {
        done++;
        return null;
      });
    })).then(function (res) {
      var sources = res.filter(Boolean);
      if (!sources.length) {
        if (cache) return cache.sources;          // offline: use old list
        throw new Error('Could not download channel lists');
      }
      save('tv.cache', { t: Date.now(), sources: sources });
      return sources;
    });
  }

  function buildDB(sources) {
    DB.list = []; DB.byUrl = {};
    sources.forEach(function (s) { addEntries(parseM3U(s.text), s.label, s.country); });
    DB.list = DB.list.filter(function (ch) { return !hidden(ch); });
    DB.list.sort(function (a, b) { return a.name.localeCompare(b.name); });
  }

  // ---------- User state ----------
  var favs = load('tv.favs', []);       // urls
  var recents = load('tv.recents', []); // urls, newest first
  var dead = load('tv.dead', {});       // url -> timestamp of last failure
  var lastCh = load('tv.last', null);

  function isFav(ch) { return favs.indexOf(ch.url) >= 0; }
  function toggleFav(ch) {
    var i = favs.indexOf(ch.url);
    if (i >= 0) { favs.splice(i, 1); toast('Removed from My List'); }
    else { favs.unshift(ch.url); toast('Added to My List'); }
    save('tv.favs', favs);
    return i < 0;
  }
  function pushRecent(ch) {
    var i = recents.indexOf(ch.url);
    if (i >= 0) recents.splice(i, 1);
    recents.unshift(ch.url);
    recents = recents.slice(0, 30);
    save('tv.recents', recents);
    save('tv.last', ch.url);
  }
  function markDead(ch) { dead[ch.url] = Date.now(); save('tv.dead', dead); }
  function markAlive(ch) { if (dead[ch.url]) { delete dead[ch.url]; save('tv.dead', dead); } }
  function isDead(ch) { return dead[ch.url] && Date.now() - dead[ch.url] < 24 * 3600e3; }
  function urlsToCh(urls) { return urls.map(function (u) { return DB.byUrl[u]; }).filter(Boolean); }

  // ---------- Lists ----------
  function byLang(label) { return DB.list.filter(function (c) { return c.langs.indexOf(label) >= 0; }); }
  function india() { return DB.list.filter(function (c) { return c.india; }); }
  function qNum(ch) { return parseInt(ch.quality, 10) || 0; }
  function isHD(ch) { return qNum(ch) >= 720; }
  function aliveFirst(list) {
    return list.slice().sort(function (a, b) {
      var d = (isDead(a) ? 1 : 0) - (isDead(b) ? 1 : 0);
      if (d) return d;
      var ha = isHD(a) ? 0 : 1, hb = isHD(b) ? 0 : 1;   // HD (720p+) first
      if (ha - hb) return ha - hb;
      var la = a.logo ? 0 : 1, lb = b.logo ? 0 : 1;   // then channels with logos
      return la - lb || a.name.localeCompare(b.name);
    });
  }
  function groupByCategory(list) {
    var map = {};
    list.forEach(function (c) { c.groups.forEach(function (g) { (map[g] = map[g] || []).push(c); }); });
    var order = CFG.categoryOrder || [];
    var keys = Object.keys(map).sort(function (a, b) {
      var ia = order.indexOf(a), ib = order.indexOf(b);
      if (ia < 0) ia = 999; if (ib < 0) ib = 999;
      return ia - ib || a.localeCompare(b);
    });
    return keys.map(function (k) { return { title: k, list: aliveFirst(map[k]) }; });
  }
  function featuredFrom(list) {
    var picks = [];
    (CFG.featured || []).forEach(function (f) {
      var fl = f.toLowerCase();
      list.forEach(function (c) {
        if (picks.length < 8 && c.logo && !isDead(c) && picks.indexOf(c) < 0 && c.name.toLowerCase().indexOf(fl) === 0) picks.push(c);
      });
    });
    var pool = list.filter(function (c) { return c.logo && !isDead(c) && picks.indexOf(c) < 0 && /p$/.test(c.quality) && parseInt(c.quality, 10) >= 720; });
    while (picks.length < 6 && pool.length) picks.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    return picks;
  }

  // ---------- Card rendering ----------
  var io = ('IntersectionObserver' in window) ? new IntersectionObserver(function (ents) {
    ents.forEach(function (e) {
      if (e.isIntersecting) { var img = e.target; if (img.dataset.src) { img.src = img.dataset.src; delete img.dataset.src; } io.unobserve(img); }
    });
  }, { rootMargin: '300px 600px' }) : null;

  function logoImg(src, eager) {
    var img = document.createElement('img');
    img.alt = '';
    img.onload = function () { img.className = 'ok'; };
    img.onerror = function () { img.style.display = 'none'; };
    if (io && !eager) { img.dataset.src = src; io.observe(img); } else img.src = src;
    return img;
  }

  function makeCard(ch) {
    var card = el('div', 'card' + (isDead(ch) ? ' dead' : ''));
    var art = el('div', 'card-art');
    art.style.background = artBg(ch.name);
    if (ch.logo) art.appendChild(logoImg(ch.logo));
    art.appendChild(el('div', 'initials', esc(initials(ch.name))));
    if (ch.quality) {
      var q = qNum(ch), lbl = q >= 2160 ? '4K' : q >= 1080 ? 'FULL HD' : q >= 720 ? 'HD' : ch.quality;
      art.appendChild(el('span', 'badge' + (q >= 720 ? ' hd' : ''), esc(lbl)));
    }
    if (isFav(ch)) art.appendChild(el('span', 'badge fav', '♥'));
    card.appendChild(art);
    card.appendChild(el('div', 'card-title', esc(ch.name)));
    return card;
  }
  function makeMoreCard(count) {
    var card = el('div', 'card more');
    var art = el('div', 'card-art');
    art.appendChild(el('div', 'initials', 'See all<br>' + count));
    card.appendChild(art);
    card.appendChild(el('div', 'card-title', '&nbsp;'));
    return card;
  }

  // ---------- Focus engine ----------
  // A view is a list of "sections". Each section = { type, el, items:[elements], data:[...], i, cols }
  // Section 0 is always the top nav.
  var V = { sections: [], s: 0, view: null, stack: [] };
  var content = $('#content');

  window.__tv = V;
  function sec() { return V.sections[V.s]; }

  function setFocus(s, i, noScroll) {
    var old = sec();
    if (old && old.items[old.i]) old.items[old.i].classList.remove('focused');
    V.s = s;
    var S = sec();
    if (!S) return;
    if (S.ensure) S.ensure(i);   // grids that load cards in batches
    S.i = Math.max(0, Math.min(i, S.items.length - 1));
    var item = S.items[S.i];
    if (item) item.classList.add('focused');
    if (!noScroll) scrollToFocus();
    if (S.onFocus) S.onFocus(S.i);
  }

  // Vertical page offset. instant = follow the finger (trackpad) without animation.
  function maxY() { return Math.max(0, content.offsetHeight - window.innerHeight); }
  function setY(y, instant) {
    y = Math.max(0, Math.min(y, maxY()));
    V.y = y;
    content.style.transition = instant ? 'none' : '';
    content.style.transform = 'translateY(' + (-y) + 'px)';
  }
  // Horizontal offset of one row.
  function rowMaxOff(S) {
    var side = parseFloat(getComputedStyle(S.track.parentNode).paddingLeft) || 0;
    return Math.max(0, S.track.scrollWidth - window.innerWidth + side * 2);
  }
  function setRowOff(S, off, instant) {
    S.off = Math.max(0, Math.min(off, rowMaxOff(S)));
    S.track.style.transition = instant ? 'none' : '';
    S.track.style.transform = 'translateX(' + (-S.off) + 'px)';
  }

  function scrollToFocus() {
    var S = sec();
    if (!S) return;
    V.free = false;
    var vh = window.innerHeight;
    // vertical (the top menu keeps the page where it is)
    if (S.type === 'hero') setY(0);
    else if (S.type !== 'nav') {
      var item = S.items[S.i];
      var top = S.type === 'grid' ? item.offsetTop : S.el.offsetTop;
      setY(top - vh * 0.36);
    }
    // horizontal for rows
    if (S.type === 'row') {
      var card = S.items[S.i], step = card.offsetWidth + parseFloat(getComputedStyle(card).marginRight);
      setRowOff(S, (S.i - 1) * step);
    }
  }

  // After free scrolling (wheel / trackpad), the first remote key focuses something on screen
  // instead of jumping back to the old focus. Returns true if it moved the focus.
  function refocusVisible() {
    if (!V.free) return false;
    V.free = false;
    var S = sec();
    var top = $('#topbar').offsetHeight * 0.8, bottom = window.innerHeight;
    function onScreen(elm) { var r = elm.getBoundingClientRect(); return r.top >= top && r.bottom <= bottom && r.left >= 0 && r.right <= window.innerWidth; }
    if (!S || S.type === 'nav' || (S.items[S.i] && onScreen(S.items[S.i]))) return false;
    for (var s = 1; s < V.sections.length; s++) {
      var T = V.sections[s];
      for (var i = 0; i < T.items.length; i++) {
        if (onScreen(T.items[i])) {
          if (T.type === 'row' && T.i >= i && T.items[T.i] && onScreen(T.items[T.i])) i = T.i;
          setFocus(s, i);
          return true;
        }
      }
    }
    return false;
  }

  function move(dx, dy) {
    var S = sec();
    if (!S) return;
    if (S.type === 'grid') {
      var cols = S.cols || 1;
      if (dx) { var ni = S.i + dx; if (ni >= 0 && ni < S.items.length) setFocus(V.s, ni); return; }
      var t = S.i + dy * cols;
      if (t >= 0 && t < S.items.length) return setFocus(V.s, t);
      if (dy > 0 && Math.floor(S.i / cols) < Math.floor((S.items.length - 1) / cols)) return setFocus(V.s, S.items.length - 1);
      if (dy < 0) return jumpSection(-1);
      return;
    }
    if (dx) {
      var n = S.i + dx;
      if (n >= 0 && n < S.items.length) setFocus(V.s, n);
      return;
    }
    jumpSection(dy);
  }

  function jumpSection(dy) {
    var t = V.s + dy;
    while (t >= 0 && t < V.sections.length && !V.sections[t].items.length) t += dy;
    if (t < 0 || t >= V.sections.length) return;
    var T = V.sections[t];
    var idx = T.i || 0;
    if (T.type === 'grid' && dy > 0) idx = 0;
    setFocus(t, idx);
  }

  function activate() {
    var S = sec();
    if (!S || !S.onActivate) return;
    S.onActivate(S.i);
  }

  // ---------- Navigation bar ----------
  var TABS = [{ id: 'home', label: 'Home' }, { id: 'all', label: 'All Channels' }];
  function buildTabs() {
    CFG.languages.forEach(function (l) { TABS.push({ id: 'lang:' + l.label, label: l.label }); });
    TABS.push({ id: 'india', label: CFG.country.label });
    TABS.push({ id: 'mylist', label: 'My List' });
    TABS.push({ id: 'search', label: 'Search' });
    TABS.push({ id: 'refresh', label: 'Refresh' });
  }
  var navSec;
  function renderNav() {
    var nav = $('#nav'); nav.innerHTML = '';
    navSec = { type: 'nav', el: nav, items: [], i: 0 };
    TABS.forEach(function (t, idx) {
      var it = el('div', 'nav-item', esc(t.label));
      it.addEventListener('click', function () { setFocus(0, idx); activate(); });
      nav.appendChild(it);
      navSec.items.push(it);
    });
    navSec.onActivate = function (i) {
      var t = TABS[i];
      if (t.id === 'refresh') { toast('Refreshing channel list…'); return refresh(); }
      V.stack = [];
      openTab(t.id);
    };
  }
  function markActiveTab(id) {
    TABS.forEach(function (t, i) { navSec.items[i].classList.toggle('active', t.id === id); });
    navSec.i = Math.max(0, TABS.map(function (t) { return t.id; }).indexOf(id));
  }

  // ---------- Views ----------
  function resetView() {
    if (heroTimer) { clearInterval(heroTimer); heroTimer = null; }
    content.innerHTML = '';
    content.style.transition = 'none';
    content.style.transform = 'translateY(0)';
    V.y = 0; V.free = false;
    V.sections = [navSec];
  }

  function addRowSection(title, list, opts) {
    opts = opts || {};
    if (!list.length) return;
    var limit = opts.limit || CFG.rowLimit;
    var row = el('div', 'row');
    row.appendChild(el('div', 'row-title', esc(title) + '<span class="count">' + list.length + '</span>'));
    var view = el('div', 'row-view'), track = el('div', 'row-track');
    view.appendChild(track); row.appendChild(view);
    var S = { type: 'row', el: row, track: track, items: [], data: [], i: 0, list: list, title: title };
    var shown = list.slice(0, limit);
    shown.forEach(function (ch) { var c = makeCard(ch); track.appendChild(c); S.items.push(c); S.data.push(ch); });
    if (list.length > limit) { var m = makeMoreCard(list.length); track.appendChild(m); S.items.push(m); S.data.push('more'); }
    S.onActivate = function (i) {
      if (S.data[i] === 'more') return openGrid(title, list);
      play(list, i);
    };
    hookMouse(S);
    content.appendChild(row);
    V.sections.push(S);
  }

  function hookMouse(S) {
    S.items.forEach(function (it, i) { hookItem(S, it, i); });
  }
  function hookItem(S, it, i) {
    it.addEventListener('mouseenter', function () { if (!pointerActive) return; var s = V.sections.indexOf(S); if (s >= 0) setFocus(s, i, true); });
    it.addEventListener('click', function () { var s = V.sections.indexOf(S); if (s >= 0) { setFocus(s, i, true); activate(); } });
  }

  // Hero banner
  var heroTimer = null;
  function addHero(list, kicker, withAllBtn) {
    var picks = featuredFrom(list);
    if (!picks.length) return;
    var hero = el('div', 'hero');
    hero.innerHTML = '<div class="hero-tint"></div><div class="hero-bg"></div><div class="hero-fade"></div>' +
      '<div class="hero-logo"></div><div class="hero-info"><div class="hero-kicker"></div><div class="hero-title"></div>' +
      '<div class="hero-meta"></div><div class="hero-btns"></div></div><div class="hero-dots"></div>';
    var btns = $('.hero-btns', hero);
    var bPlay = el('div', 'btn primary', '▶&nbsp; Watch Live'), bFav = el('div', 'btn', '');
    btns.appendChild(bPlay); btns.appendChild(bFav);
    var S = { type: 'hero', el: hero, items: [bPlay, bFav], i: 0, k: 0 };
    if (withAllBtn) {
      var bAll = el('div', 'btn', '☰&nbsp; All Channels&nbsp; <span class="btn-count">' + DB.list.length + '</span>');
      btns.appendChild(bAll); S.items.push(bAll);
    }
    var dots = $('.hero-dots', hero);
    picks.forEach(function () { dots.appendChild(el('i')); });

    function show(k) {
      S.k = k;
      var ch = picks[k];
      $('.hero-kicker', hero).textContent = kicker;
      $('.hero-title', hero).textContent = ch.name;
      var meta = [ch.langs.join(' / ') || 'Live TV', ch.groups.join(', ')];
      if (ch.quality) meta.push(ch.quality);
      $('.hero-meta', hero).innerHTML = meta.map(esc).join('<span class="dot">•</span>');
      var lg = $('.hero-logo', hero); lg.innerHTML = '';
      lg.appendChild(logoImg(ch.logo, true));
      $('.hero-bg', hero).style.backgroundImage = 'url("' + ch.logo.replace(/"/g, '%22') + '")';
      var h = hue(ch.name);
      $('.hero-tint', hero).style.background = 'radial-gradient(ellipse at 75% 40%, hsla(' + h + ',70%,35%,.55) 0%, rgba(11,11,16,0) 60%)';
      bFav.innerHTML = isFav(ch) ? '✓&nbsp; In My List' : '+&nbsp; My List';
      [].forEach.call(dots.children, function (d, i) { d.className = i === k ? 'on' : ''; });
    }
    S.onActivate = function (i) {
      var ch = picks[S.k];
      if (i === 0) play(picks, S.k);
      else if (i === 2) openAllFrom('all');
      else { toggleFav(ch); show(S.k); }
    };
    show(0);
    heroTimer = setInterval(function () {
      if (sec() !== S && !$('#player').classList.contains('hidden')) return;
      if (sec() === S) return;   // don't rotate while user is on the buttons
      show((S.k + 1) % picks.length);
    }, 9000);
    hookMouse(S);
    content.appendChild(hero);
    V.sections.push(S);
  }

  function openTab(id) {
    resetView();
    markActiveTab(id);
    V.view = { kind: 'tab', id: id };
    if (id === 'home') {
      var all = DB.list;
      addHero(all.filter(function (c) { return c.langs.length; }), 'Featured Live', true);
      addRowSection('Continue Watching', urlsToCh(recents));
      addRowSection('My List', urlsToCh(favs));
      CFG.languages.forEach(function (l) { addRowSection(l.label + ' Channels', aliveFirst(byLang(l.label))); });
      groupByCategory(india()).forEach(function (g) { addRowSection(g.title, g.list); });
    } else if (id.indexOf('lang:') === 0) {
      var label = id.slice(5), list = byLang(label);
      addHero(list, label + ' • Live');
      addRowSection('All ' + label, aliveFirst(list));
      groupByCategory(list).forEach(function (g) { addRowSection(g.title, g.list); });
    } else if (id === 'india') {
      var il = india();
      addHero(il, CFG.country.label + ' • Live');
      groupByCategory(il).forEach(function (g) { addRowSection(g.title, g.list); });
    } else if (id === 'all') {
      return openAll();
    } else if (id === 'mylist') {
      return openGrid('My List', urlsToCh(favs), 'Press the red ● button on any channel to add it here.', true);
    } else if (id === 'search') {
      return openSearch();
    }
    if (V.sections.length > 1) setFocus(1, 0); else setFocus(0, navSec.i);
  }

  // batch: if set, only that many cards are built at first; more are added as focus moves down.
  function addGridSection(list, emptyMsg, batch) {
    if (!list.length) { content.appendChild(el('div', 'empty', esc(emptyMsg || 'No channels found.'))); return null; }
    var grid = el('div', 'grid');
    var S = { type: 'grid', el: grid, items: [], data: list, i: 0, cols: 1 };
    function renderUpTo(n) {
      n = Math.min(list.length, n);
      for (var k = S.items.length; k < n; k++) {
        var c = makeCard(list[k]); grid.appendChild(c); S.items.push(c); hookItem(S, c, k);
      }
    }
    renderUpTo(batch || list.length);
    if (batch) {
      S.ensure = function (i) {
        if (i >= S.items.length - S.cols * 3) renderUpTo(Math.max(i + 1, S.items.length) + batch);
      };
    }
    S.onActivate = function (i) { play(list, i); };
    content.appendChild(grid);
    V.sections.push(S);
    // compute columns from layout
    setTimeout(function () {
      var top0 = S.items[0].offsetTop, n = 0;
      while (n < S.items.length && S.items[n].offsetTop === top0) n++;
      S.cols = n || 1;
    }, 0);
    return S;
  }

  function openGrid(title, list, sub, isTab) {
    if (!isTab) V.stack.push({ view: V.view, s: V.s, i: sec() ? sec().i : 0 });
    resetView();
    V.view = { kind: 'grid', title: title, list: list, sub: sub };
    var head = el('div', 'page-head');
    head.innerHTML = '<div class="page-title">' + esc(title) + '</div><div class="page-sub">' + list.length + ' channels' + (sub && list.length ? '' : '') + '</div>';
    content.appendChild(head);
    addGridSection(list, sub);
    if (V.sections.length > 1) setFocus(1, 0); else setFocus(0, navSec.i);
  }

  // ---------- All Channels page ----------
  function azAliveFirst(list) {
    return list.slice().sort(function (a, b) {
      return (isDead(a) ? 1 : 0) - (isDead(b) ? 1 : 0) || a.name.localeCompare(b.name);
    });
  }
  function allFilters() {
    var f = [{ id: 'all', label: 'All', list: DB.list },
             { id: 'hd', label: 'HD only', list: DB.list.filter(isHD) }];
    CFG.languages.forEach(function (l) { f.push({ id: 'lang:' + l.label, label: l.label, list: byLang(l.label) }); });
    f.push({ id: 'india', label: CFG.country.label, list: india() });
    groupByCategory(DB.list).forEach(function (g) { f.push({ id: 'cat:' + g.title, label: g.title, list: g.list }); });
    return f.filter(function (x) { return x.list.length; });
  }
  // Open All Channels from another page (BACK returns there).
  function openAllFrom(filterId) {
    V.stack.push({ view: V.view, s: V.s, i: sec() ? sec().i : 0 });
    V.allFilter = filterId;
    openTab('all');
  }
  function openAll() {
    var filters = allFilters();
    var fi = 0;
    filters.forEach(function (f, i) { if (f.id === V.allFilter) fi = i; });
    var cur = filters[fi], list = azAliveFirst(cur.list);

    var head = el('div', 'page-head');
    head.innerHTML = '<div class="page-title">All Channels</div><div class="page-sub">' + list.length + ' channels' +
      (cur.id === 'all' ? '' : ' in ' + esc(cur.label)) + '  •  Pick a filter, then OK on a channel to watch</div>';
    content.appendChild(head);

    var bar = el('div', 'chips');
    var C = { type: 'chips', el: bar, items: [], i: fi };
    filters.forEach(function (f, i) {
      var chip = el('div', 'chip' + (i === fi ? ' active' : ''), esc(f.label) + '<span class="count">' + f.list.length + '</span>');
      bar.appendChild(chip); C.items.push(chip);
    });
    C.onActivate = function (i) {
      if (i === fi) { if (V.sections[2]) setFocus(2, 0); return; }   // same filter → jump into the grid
      V.allFilter = filters[i].id;
      openTab('all');
      setFocus(1, i);
    };
    hookMouse(C);
    content.appendChild(bar);
    V.sections.push(C);

    addGridSection(list, 'No channels here.', 60);
    if (V.sections[2]) setFocus(2, 0); else setFocus(1, fi);
  }

  function openSearch() {
    V.view = { kind: 'tab', id: 'search' };
    var head = el('div', 'page-head');
    head.innerHTML = '<div class="page-title">Search</div><div class="page-sub">Press OK to type. Search by channel name or category.</div>';
    content.appendChild(head);
    var box = el('div', 'search-box', '<span>⌕</span><input type="text" placeholder="e.g. Sun, Asianet, News, Music…">');
    content.appendChild(box);
    var input = $('input', box);
    var S = { type: 'search', el: box, items: [box], i: 0 };
    S.onActivate = function () { input.focus(); };
    box.addEventListener('click', function () { setFocus(1, 0); input.focus(); });
    V.sections.push(S);
    var resultsWrap = el('div');
    content.appendChild(resultsWrap);
    var t;
    input.addEventListener('input', function () {
      clearTimeout(t);
      t = setTimeout(function () { runSearch(input.value, resultsWrap); }, 250);
    });
    input.addEventListener('keydown', function (e) {
      if (e.keyCode === KEY.DOWN || e.keyCode === KEY.ENTER) {
        e.preventDefault(); e.stopPropagation(); input.blur();
        if (V.sections[2]) setFocus(2, 0);
      } else if (e.keyCode === KEY.UP || e.keyCode === KEY.BACK || e.keyCode === KEY.ESC) {
        e.preventDefault(); e.stopPropagation(); input.blur();
      }
    });
    if (V.searchQ) { input.value = V.searchQ; runSearch(V.searchQ, resultsWrap); }
    setFocus(1, 0);
  }
  function runSearch(q, wrap) {
    V.searchQ = q;
    V.sections.length = 2;
    wrap.innerHTML = '';
    q = q.trim().toLowerCase();
    if (!q) return;
    var res = DB.list.filter(function (c) {
      return c.name.toLowerCase().indexOf(q) >= 0 || c.groups.join(' ').toLowerCase().indexOf(q) >= 0 || c.langs.join(' ').toLowerCase().indexOf(q) >= 0;
    });
    res.sort(function (a, b) {
      var sa = a.name.toLowerCase().indexOf(q) === 0 ? 0 : 1, sb = b.name.toLowerCase().indexOf(q) === 0 ? 0 : 1;
      return sa - sb || (isDead(a) ? 1 : 0) - (isDead(b) ? 1 : 0) || a.name.localeCompare(b.name);
    });
    var holder = content; content = wrap;   // render grid into wrap
    addGridSection(res.slice(0, 200), 'No channels match "' + q + '".');
    content = holder;
  }

  function goBack() {
    if (V.stack.length) {
      var st = V.stack.pop();
      if (st.view.kind === 'tab') openTab(st.view.id);
      else { resetView(); openGrid(st.view.title, st.view.list, st.view.sub, true); }
      if (V.sections[st.s]) setFocus(st.s, st.i);
      return true;
    }
    if (V.s !== 0) { setFocus(0, navSec.i); return true; }
    return false;
  }

  // ---------- Player ----------
  var P = { list: [], idx: 0, hls: null, timer: null, idleT: null, switchT: null, listOpen: false, li: 0, native: false };
  var player = $('#player'), video = $('#video');
  var isWebOS = /web0s|webos|netcast/i.test(navigator.userAgent);
  var canNative = !!video.canPlayType('application/vnd.apple.mpegurl');

  function play(list, idx) {
    P.list = list; P.idx = idx;
    player.classList.remove('hidden');
    updateInfo();
    startStream();
    wake();
  }

  function current() { return P.list[P.idx]; }

  function stopStream() {
    clearTimeout(P.timer);
    if (P.hls) { try { P.hls.destroy(); } catch (e) {} P.hls = null; }
    video.removeAttribute('src');
    try { video.load(); } catch (e) {}
  }

  var hlsOK = !!(window.Hls && Hls.isSupported());
  var qMode = load('tv.quality', CFG.quality || 'best');   // 'best' | 'auto'

  function bestLevel(levels) {
    var b = 0;
    for (var i = 1; i < levels.length; i++) {
      var h = levels[i].height || 0, bh = levels[b].height || 0;
      if (h > bh || (h === bh && (levels[i].bitrate || 0) > (levels[b].bitrate || 0))) b = i;
    }
    return b;
  }
  function applyQuality() {
    var hls = P.hls;
    if (!hls || !hls.levels || !hls.levels.length) return;
    var b = bestLevel(hls.levels);
    if (qMode === 'best') hls.currentLevel = b;    // lock to the top resolution
    else hls.currentLevel = -1;                    // adaptive (ABR)
  }
  function toggleQuality() {
    qMode = qMode === 'best' ? 'auto' : 'best';
    save('tv.quality', qMode);
    applyQuality();
    toast(qMode === 'best' ? 'Quality: Best (highest resolution)' : 'Quality: Auto (adjusts to internet speed)');
    updateRes();
  }
  function updateRes() {
    var h = video.videoHeight, txt = h ? (h >= 2160 ? '4K' : h + 'p') : '';
    var levels = P.hls && P.hls.levels ? P.hls.levels.length : 0;
    $('#p-info .pi-res').textContent = txt ? 'Playing ' + txt + (P.native ? '' : '  •  ' + (qMode === 'best' ? 'Best' : 'Auto')) +
      (levels > 1 ? '  (' + levels + ' qualities)' : '') : '';
  }

  // mode: 'hls' or 'native'. The first choice is from config; on failure the other is tried once.
  function startStream(mode) {
    stopStream();
    var ch = current();
    $('#p-error').classList.add('hidden');
    $('#p-spinner').classList.remove('hidden');
    if (mode !== 'hls' && mode !== 'native') {
      P.tried = {};
      mode = (hlsOK && (CFG.preferHls !== false || !canNative)) ? 'hls' : (canNative ? 'native' : 'hls');
    }
    P.tried[mode] = true;
    var useNative = mode === 'native';
    P.native = useNative;
    updateRes();
    if (useNative) {
      video.src = ch.url;
      var pr = video.play(); if (pr && pr.catch) pr.catch(function () {});
    } else if (hlsOK) {
      var hls = new Hls({
        enableWorker: true, lowLatencyMode: false, backBufferLength: 30,
        manifestLoadingMaxRetry: 2, levelLoadingMaxRetry: 2,
        autoStartLoad: false,
        capLevelToPlayerSize: false,        // don't shrink quality to the element size
        abrEwmaDefaultEstimate: 8000000,    // assume a fast connection (8 Mbps) instead of 0.5 Mbps
        testBandwidth: false,
        maxBufferLength: 30
      });
      P.hls = hls;
      hls.on(Hls.Events.MANIFEST_PARSED, function (_, d) {
        hls.startLevel = bestLevel(d.levels);   // always start at the highest resolution
        hls.startLoad();
        applyQuality();
        var pr2 = video.play(); if (pr2 && pr2.catch) pr2.catch(function () {});
      });
      hls.on(Hls.Events.LEVEL_SWITCHED, updateRes);
      hls.on(Hls.Events.ERROR, function (_, d) {
        if (!d.fatal) return;
        if (d.type === Hls.ErrorTypes.MEDIA_ERROR) { hls.recoverMediaError(); return; }
        failStream();
      });
      hls.loadSource(ch.url);
      hls.attachMedia(video);
    } else {
      video.src = ch.url;
    }
    P.timer = setTimeout(failStream, (CFG.streamTimeoutSec || 20) * 1000);
  }

  function failStream() {
    var ch = current();
    if (!ch || player.classList.contains('hidden')) return;
    // First player failed → try the other one once before giving up.
    if (!P.tried.native && canNative) return startStream('native');
    if (!P.tried.hls && hlsOK) return startStream('hls');
    stopStream();
    markDead(ch);
    $('#p-spinner').classList.add('hidden');
    $('#p-error').classList.remove('hidden');
    wake();
  }

  video.addEventListener('playing', function () {
    clearTimeout(P.timer);
    $('#p-spinner').classList.add('hidden');
    $('#p-error').classList.add('hidden');
    var ch = current();
    if (ch) { markAlive(ch); pushRecent(ch); }
  });
  video.addEventListener('waiting', function () { $('#p-spinner').classList.remove('hidden'); });
  video.addEventListener('resize', updateRes);
  video.addEventListener('loadedmetadata', updateRes);
  video.addEventListener('error', function () { if (P.native) failStream(); });

  function updateInfo() {
    var ch = current();
    var img = $('#p-info .pi-logo img');
    img.style.display = '';
    img.onerror = function () { img.style.display = 'none'; };
    img.src = ch.logo || '';
    $('#p-info .pi-name').textContent = ch.name;
    var meta = [];
    if (ch.langs.length) meta.push(ch.langs.join(' / '));
    meta.push(ch.groups.join(', '));
    if (ch.quality) meta.push(ch.quality);
    if (ch.tags.length) meta.push(ch.tags.join(', '));
    $('#p-info .pi-meta').textContent = meta.join('  •  ');
    $('#p-info .pi-fav').textContent = isFav(ch) ? '♥ In My List' : '';
    $('#p-chnum').textContent = (P.idx + 1) + ' / ' + P.list.length;
  }

  function zap(d) {
    var n = P.list.length;
    P.idx = (P.idx + d + n) % n;
    updateInfo();
    wake();
    stopStream();
    $('#p-error').classList.add('hidden');
    $('#p-spinner').classList.remove('hidden');
    clearTimeout(P.switchT);
    P.switchT = setTimeout(startStream, 450);   // debounce fast zapping
  }

  function wake() {
    player.classList.remove('idle');
    clearTimeout(P.idleT);
    P.idleT = setTimeout(function () { if (!P.listOpen) player.classList.add('idle'); }, 4500);
  }

  function closePlayer() {
    closeList();
    stopStream();
    player.classList.add('hidden');
    // refresh the current view so Continue Watching / dead markers update
    var keep = { s: V.s, i: sec() ? sec().i : 0 };
    if (V.view.kind === 'tab' && V.view.id !== 'search') { openTab(V.view.id); }
    else if (V.view.kind === 'grid') { resetView(); openGrid(V.view.title, V.view.list, V.view.sub, true); }
    if (V.sections[keep.s] && V.view.id !== 'search') setFocus(Math.min(keep.s, V.sections.length - 1), keep.i);
  }

  // Channel list overlay inside the player
  var plWrap = $('#p-list'), plItems = $('#p-list .pl-items');
  function openList() {
    P.listOpen = true; player.classList.add('listing');
    plWrap.classList.remove('hidden');
    $('#p-list .pl-title').textContent = 'Channels (' + P.list.length + ')';
    plItems.innerHTML = '';
    P.li = P.idx;
    renderListWindow();
    wake();
  }
  function renderListWindow() {
    // Only render a window of items around the focus (fast on TV).
    plItems.innerHTML = '';
    var from = Math.max(0, P.li - 6), to = Math.min(P.list.length, from + 14);
    for (var i = from; i < to; i++) {
      var ch = P.list[i];
      var it = el('div', 'pl-item' + (i === P.idx ? ' playing' : '') + (i === P.li ? ' focused' : ''),
        '<span class="n">' + (i + 1) + '</span><span class="lg"></span><span class="nm">' + esc(ch.name) + '</span>');
      if (ch.logo) $('.lg', it).appendChild(logoImg(ch.logo, true));
      (function (idx) { it.addEventListener('click', function () { P.li = idx; pickFromList(); }); })(i);
      plItems.appendChild(it);
    }
  }
  function closeList() { P.listOpen = false; player.classList.remove('listing'); plWrap.classList.add('hidden'); }
  function pickFromList() {
    closeList();
    if (P.li !== P.idx) { P.idx = P.li; updateInfo(); startStream(); }
    wake();
  }

  function playerKey(k) {
    if (P.listOpen) {
      if (k === KEY.UP) { P.li = Math.max(0, P.li - 1); renderListWindow(); }
      else if (k === KEY.DOWN) { P.li = Math.min(P.list.length - 1, P.li + 1); renderListWindow(); }
      else if (k === KEY.CH_UP) { P.li = Math.max(0, P.li - 10); renderListWindow(); }
      else if (k === KEY.CH_DOWN) { P.li = Math.min(P.list.length - 1, P.li + 10); renderListWindow(); }
      else if (k === KEY.ENTER || k === KEY.RIGHT) pickFromList();
      else if (k === KEY.BACK || k === KEY.ESC || k === KEY.BACKSPACE || k === KEY.LEFT) closeList();
      wake();
      return;
    }
    switch (k) {
      case KEY.UP: case KEY.CH_UP: zap(-1); break;
      case KEY.DOWN: case KEY.CH_DOWN: zap(1); break;
      case KEY.ENTER: case KEY.LEFT: openList(); break;
      case KEY.RIGHT: wake(); break;
      case KEY.RED: case 70: /* F */ toggleFav(current()); updateInfo(); wake(); break;
      case KEY.GREEN: case 81: /* Q */ toggleQuality(); wake(); break;
      case KEY.PAUSE: video.pause(); wake(); break;
      case KEY.PLAY: video.play(); wake(); break;
      case KEY.PLAYPAUSE: if (video.paused) video.play(); else video.pause(); wake(); break;
      case KEY.STOP: case KEY.BACK: case KEY.ESC: case KEY.BACKSPACE: closePlayer(); break;
      default: wake();
    }
  }
  player.addEventListener('mousemove', wake);
  player.addEventListener('click', function (e) { if (e.target === video) { if (P.listOpen) closeList(); else openList(); } });

  // ---------- Global key handling ----------
  // Pointer (Magic Remote) only steers focus after it actually moves; keys switch back to key mode.
  var pointerActive = false, lastMove = null;
  document.addEventListener('mousemove', function (e) {
    var p = e.screenX + ',' + e.screenY;
    if (lastMove !== null && p !== lastMove) pointerActive = true;
    lastMove = p;
  });
  document.addEventListener('keydown', function (e) {
    pointerActive = false;
    var k = e.keyCode;
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;  // typing
    var handled = true;
    if (!player.classList.contains('hidden')) { playerKey(k); }
    else if ((k === KEY.LEFT || k === KEY.RIGHT || k === KEY.UP || k === KEY.DOWN || k === KEY.ENTER) && refocusVisible()) {
      /* first key after scrolling: focus moved to what is on screen */
    } else {
      switch (k) {
        case KEY.LEFT: move(-1, 0); break;
        case KEY.RIGHT: move(1, 0); break;
        case KEY.UP: move(0, -1); break;
        case KEY.DOWN: move(0, 1); break;
        case KEY.ENTER: activate(); break;
        case KEY.RED: case 70: {
          var S = sec();
          if (S && (S.type === 'row' || S.type === 'grid')) {
            var ch = S.type === 'row' ? S.data[S.i] : S.data[S.i];
            if (ch && ch !== 'more') {
              var on = toggleFav(ch);
              var art = $('.card-art', S.items[S.i]), b = $('.badge.fav', art);
              if (on && !b) art.appendChild(el('span', 'badge fav', '♥'));
              if (!on && b) art.removeChild(b);
            }
          }
          break;
        }
        case KEY.BACK: case KEY.ESC: case KEY.BACKSPACE: handled = goBack(); break;
        default: handled = false;
      }
    }
    if (handled) e.preventDefault();
  });

  // Mouse wheel / trackpad / Magic Remote wheel: real scrolling.
  //  - trackpad: page follows the fingers; sideways swipe scrolls the row under the pointer
  //  - wheel notch (mouse, Magic Remote): smooth step of ~1/3 screen
  //  - Shift + wheel: scroll the row sideways
  function sectionOf(node) {
    while (node && node !== content) {
      for (var s = 1; s < V.sections.length; s++) if (V.sections[s].el === node) return V.sections[s];
      node = node.parentNode;
    }
    return null;
  }
  document.addEventListener('wheel', function (e) {
    if (!player.classList.contains('hidden')) return;
    if (e.preventDefault) e.preventDefault();
    var dx = e.deltaX || 0, dy = e.deltaY || 0;
    if (e.deltaMode === 1) { dx *= 40; dy *= 40; }
    else if (e.deltaMode === 2) { dx *= window.innerWidth; dy *= window.innerHeight; }
    if (e.shiftKey && !dx) { dx = dy; dy = 0; }
    var notch = e.deltaMode !== 0 || (!dx && dy % 1 === 0 && Math.abs(dy) >= 100);

    if (Math.abs(dx) > Math.abs(dy)) {
      var S = sectionOf(e.target);
      if (S && S.type === 'row') {
        setRowOff(S, (S.off || 0) + (notch ? (dx > 0 ? 1 : -1) * window.innerWidth * 0.4 : dx), !notch);
        V.free = true;
      }
      return;
    }
    if (!dy) return;
    // batched grids: add more cards before the scroll reaches the end
    if (dy > 0) V.sections.forEach(function (G) {
      if (G.ensure && (V.y || 0) + window.innerHeight * 2.5 > content.offsetHeight) G.ensure(G.items.length);
    });
    setY((V.y || 0) + (notch ? (dy > 0 ? 1 : -1) * window.innerHeight * 0.33 : dy), !notch);
    V.free = true;
  }, { passive: false });

  // ---------- Clock ----------
  function tick() {
    var d = new Date(), h = d.getHours(), m = d.getMinutes();
    $('#clock').textContent = ((h % 12) || 12) + ':' + (m < 10 ? '0' : '') + m + ' ' + (h < 12 ? 'AM' : 'PM');
  }
  setInterval(tick, 10000); tick();

  // ---------- Boot ----------
  function refresh() {
    return loadData(true).then(function (src) {
      buildDB(src);
      openTab(TABS[navSec.i] && TABS[navSec.i].id !== 'refresh' ? TABS[navSec.i].id : 'home');
      toast('Channel list updated • ' + DB.list.length + ' channels');
    }).catch(function () { toast('Could not refresh. Check internet.'); });
  }

  function boot() {
    buildTabs();
    renderNav();
    loadData(false).then(function (src) {
      buildDB(src);
      openTab('home');
      var sp = $('#splash'); sp.className = 'gone';
      setTimeout(function () { sp.style.display = 'none'; }, 600);
      // background refresh if cache is getting old
      var c = load('tv.cache', null);
      if (c && Date.now() - c.t > CFG.cacheHours * 3600e3 / 2) loadData(true).then(buildDB).catch(function () {});
    }).catch(function (err) {
      $('#splash-status').textContent = 'Could not load channels. Check the TV internet connection and reopen. (' + err.message + ')';
    });
  }
  boot();
})();
