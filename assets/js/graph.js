/* Obsidian Publish graph renderer, adapted for Publish clean URLs. */
/* Interactive Obsidian-style graph. Canvas2D renderer + d3-equivalent force simulation.
   Physics constants and visual rules reverse-engineered from obsidian.md/help app.js & sim.js. */
(function () {
  'use strict';
  var G = window.__GRAPH__ || { nodes: {}, links: [], slugs: {} };
  var SITE = window.__SITE__ || { cache: {} };
  var ROOT = window.__PB_ROOT__ || './';
  var CURRENT = window.__PB_PAGE__ || '/';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  function escapeHtml(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /* ---------- graph data: full adjacency + local graph (Ph equivalent) ---------- */
  var allNodes = G.nodes || {};
  var allLinks = G.links || [];
  var globalPositions = G.globalPositions || {};
  var pagePositions = G.pagePositions || {};
  // Canvas-space spread measured from the reference global graph. Captured worker
  // coordinates are normalised into this box so the settled layout keeps its shape.
  var GLOBAL_BOX = { w: 900, h: 560 };
  var globalSeeds = null;
  function normalizedGlobal() {
    if (globalSeeds) return globalSeeds;
    var ids = Object.keys(globalPositions).filter(function (k) { return hasNode(k); });
    if (!ids.length) return (globalSeeds = {});
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    ids.forEach(function (k) {
      var p = globalPositions[k];
      minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
      minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
    });
    // Allow dense graphs room to separate under the collision force.
    var spread = 210 * Math.sqrt(Math.max(0, ids.length - 100));
    var sx = Math.max(GLOBAL_BOX.w, spread) / Math.max(1, maxX - minX);
    var sy = Math.max(GLOBAL_BOX.h, spread) / Math.max(1, maxY - minY);
    var cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    globalSeeds = {};
    ids.forEach(function (k) {
      var p = globalPositions[k];
      globalSeeds[k] = [(p[0] - cx) * sx, (p[1] - cy) * sy];
    });
    return globalSeeds;
  }
  /* Every help page has its own inline local graph. The reference worker sends
     a settled coordinate set per page; using it as the seed keeps non-home
     pages spread out instead of collapsing into the centre. Pages that were
     not captured fall back to their slice of the global graph layout. */
  function localSeeds(ids, center) {
    var exact = pagePositions[center], out = {}, i;
    if (exact) {
      // Keep the captured compact cluster for linked neighbours and put the
      // isolated notes on an outer ring, instead of discarding the whole
      // local layout when pagePositions lacks those isolated ids.
      var missing = [];
      for (i = 0; i < ids.length; i++) {
        if (exact[ids[i]]) out[ids[i]] = exact[ids[i]];
        else missing.push(ids[i]);
      }
      missing.forEach(function (id, k) {
        var ang = -Math.PI / 2 + k * 2.399963;
        var rad = 150 + Math.sqrt(k) * 55;
        out[id] = [Math.cos(ang) * rad, Math.sin(ang) * rad];
      });
      return out;
    }
    var gp = normalizedGlobal(), pts = [], minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    ids.forEach(function (id) {
      var p = gp[id];
      if (p) {
        pts.push([id, p]);
        minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
        minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
      }
    });
    if (pts.length >= 2) {
      var cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
      var s = 460 / Math.max(1, maxX - minX, maxY - minY);
      pts.forEach(function (q) { out[q[0]] = [(q[1][0] - cx) * s, (q[1][1] - cy) * s]; });
    }
    var missing = ids.filter(function (id) { return !out[id]; });
    missing.forEach(function (id, k) {
      var ang = k * 2.399963, rad = 70 + Math.sqrt(k) * 42;
      out[id] = [Math.cos(ang) * rad, Math.sin(ang) * rad];
    });
    return out;
  }
  function hasNode(id) { return Object.prototype.hasOwnProperty.call(allNodes, id); }
  var adj = {};
  function addAdj(a, b) { (adj[a] || (adj[a] = {}))[b] = true; }
  allLinks.forEach(function (e) { addAdj(e[0], e[1]); addAdj(e[1], e[0]); });

  // current note id: match this page's permalink -> cache key
  function currentId() {
    var cur = String(window.__PB_PAGE__ || CURRENT || '/').replace(/^\/+|\/+$/g, '');
    var keys = Object.keys(G.slugs || {});
    for (var i = 0; i < keys.length; i++) {
      if (String(G.slugs[keys[i]]).replace(/^\/+|\/+$/g, '') === cur) return keys[i];
    }
    return keys[0];
  }
  // Ph: local file + 1 jump (forelinks & backlinks), interlinks kept.
  function localGraph(center) {
    var res = {};
    if (!center || !hasNode(center)) return res;
    res[center] = 1;
    // jump 1: neighbours from global adjacency
    Object.keys(adj[center] || {}).forEach(function (n) { if (hasNode(n)) res[n] = 1; });
    return res;
  }

  function buildData(mode) {
    var center = currentId();
    var keep;
    var weights = {};
    if (mode === 'global') {
      // Every note is a node, isolated ones included. Give isolated notes the
      // minimum radius without any edges.
      keep = {};
      Object.keys(allNodes).forEach(function (k) { keep[k] = 1; });
    } else {
      // Local graph: current note + one jump. No wikilinks -> exactly 1 node.
      keep = localGraph(center);
    }
    var ids = Object.keys(keep).filter(function (k) { return hasNode(k); });
    var edges = [];
    for (var i = 0; i < allLinks.length; i++) {
      var e = allLinks[i];
      if (keep[e[0]] && keep[e[1]]) {
        edges.push([e[0], e[1]]);
        weights[e[0]] = (weights[e[0]] || 0) + 1;
        weights[e[1]] = (weights[e[1]] || 0) + 1;
      }
    }
    return { ids: ids, edges: edges, weights: weights, center: center, mode: mode };
  }

  /* ---------- label ---------- */
  function displayLabel(id) {
    if (G.titles && G.titles[id]) return G.titles[id];
    return String(id).replace(/^.*\//, '').replace(/\.md$/, '');
  }
  function pbRoot() { return window.__PB_ROOT__ || ROOT || './'; }
  function nodeHref(id) {
    var permalink = (G.slugs && G.slugs[id]) ? String(G.slugs[id]).replace(/^\/+|\/+$/g, '') : '';
    var isFile = location.protocol === 'file:';
    var root = pbRoot();
    if (!permalink) return isFile ? root + 'index.html' : root;
    return root + permalink + (isFile ? '/index.html' : '/');
  }
  /* ---------- force simulation ---------- */
  // Publish sim.js defaults, expressed in graph coordinates.
  var STEP_MS = 1000 / 60;
  var LINK_DISTANCE = 250, REPULSION = 1000, MIN_DISTANCE = 30;
  var COLLISION_RADIUS = 60, COLLISION_STRENGTH = 0.5;
  var CENTER_STRENGTH = 0.1, VELOCITY_RETENTION = 0.6;
  var DRAG_ALPHA = 0.3, MIN_ALPHA = 0.001;
  var ALPHA_DECAY = 1 - Math.pow(MIN_ALPHA, 1 / 300);

  function Simulation(nodes, links, alpha) {
    this.nodes = nodes;
    this.alpha = alpha;
    this.alphaTarget = 0;
    this.enabled = nodes.length > 1;
    this.running = this.enabled && alpha > MIN_ALPHA;
    var counts = new Map(nodes.map(function (node) { return [node, 0]; }));
    links.forEach(function (edge) {
      counts.set(edge.source, counts.get(edge.source) + 1);
      counts.set(edge.target, counts.get(edge.target) + 1);
    });
    this.springs = links.map(function (edge) {
      var source = counts.get(edge.source), target = counts.get(edge.target);
      return { source: edge.source, target: edge.target,
        strength: 1 / Math.min(source, target), bias: source / (source + target) };
    });
  }

  Simulation.prototype.step = function () {
    var nodes = this.nodes;
    this.alpha += (this.alphaTarget - this.alpha) * ALPHA_DECAY;
    var heat = this.alpha;

    nodes.forEach(function (node) {
      node.vx -= node.x * CENTER_STRENGTH * heat;
      node.vy -= node.y * CENTER_STRENGTH * heat;
    });

    // Look one integration step ahead so attached nodes react to momentum.
    this.springs.forEach(function (edge) {
      var source = edge.source, target = edge.target;
      var dx = target.x + target.vx - source.x - source.vx;
      var dy = target.y + target.vy - source.y - source.vy;
      if (!dx && !dy) dx = 1e-6;
      var distance = Math.hypot(dx, dy);
      var force = (distance - LINK_DISTANCE) / distance * heat * edge.strength;
      source.vx += dx * force * (1 - edge.bias);
      source.vy += dy * force * (1 - edge.bias);
      target.vx -= dx * force * edge.bias;
      target.vy -= dy * force * edge.bias;
    });

    for (var i = 0; i < nodes.length; i++) {
      var a = nodes[i];
      for (var j = i + 1; j < nodes.length; j++) {
        var b = nodes[j];
        var dx = b.x - a.x, dy = b.y - a.y;
        if (!dx && !dy) { dx = Math.cos(j) * 1e-6; dy = Math.sin(j) * 1e-6; }
        var distance = Math.sqrt(dx * dx + dy * dy);
        var force = REPULSION * heat / (distance * Math.max(distance, MIN_DISTANCE));
        a.vx -= dx * force; a.vy -= dy * force;
        b.vx += dx * force; b.vy += dy * force;
      }
    }

    for (var i = 0; i < nodes.length; i++) {
      var a = nodes[i];
      for (var j = i + 1; j < nodes.length; j++) {
        var b = nodes[j];
        var dx = b.x + b.vx - a.x - a.vx;
        var dy = b.y + b.vy - a.y - a.vy;
        if (!dx && !dy) dx = 1e-6;
        var limit = 2 * COLLISION_RADIUS;
        var squared = dx * dx + dy * dy;
        if (squared >= limit * limit) continue;
        var distance = Math.sqrt(squared);
        var force = (limit - distance) / distance * COLLISION_STRENGTH / 2;
        a.vx -= dx * force; a.vy -= dy * force;
        b.vx += dx * force; b.vy += dy * force;
      }
    }

    nodes.forEach(function (node) {
      if (node.fx != null) {
        node.x = node.fx;
        node.y = node.fy;
        node.vx = node.vy = 0;
      } else {
        node.x += node.vx *= VELOCITY_RETENTION;
        node.y += node.vy *= VELOCITY_RETENTION;
      }
    });
    this.running = this.alpha >= MIN_ALPHA || this.alphaTarget > 0;
  };

  /* ---------- renderer ---------- */
  function GraphView(hostEl, opts) {
    this.host = hostEl;
    this.w = this.h = 0;
    this.mode = (opts && opts.mode) || 'local';
    this.expanded = Boolean(opts && opts.expanded);
    this.inlineScale = opts && opts.inlineScale;
    this.initialLayout = opts && opts.initialLayout;
    this.initialHeat = opts && opts.initialHeat;
    this.scale = 1;
    this.targetScale = 1;
    this.panX = 0; this.panY = 0;
    this.panvX = 0; this.panvY = 0;
    this.hover = null;
    this.highlightOpacity = 0;
    this.motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.dragNode = null;
    this.zoomCenterX = 0; this.zoomCenterY = 0;
    this.dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
    this.colors = null;
    this.setupCanvas();
    this.bindEvents();
    this.setData(this.mode);
    this.loop();
  }
  GraphView.prototype.setupCanvas = function () {
    var host = this.host;
    host.innerHTML = '';
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'graph-canvas';
    this.canvas.style.cssText = 'position:absolute;left:0;top:0;margin:0;padding:0;border:0;width:100%;height:100%;touch-action:none;cursor:grab;';
    host.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.resize();
    var self = this;
    this._resizeHandler = function () { self.resize(); self.wake(); };
    this.observer = new ResizeObserver(this._resizeHandler);
    this.observer.observe(host);
  };
  GraphView.prototype.resize = function () {
    var width = this.host.clientWidth, height = this.host.clientHeight;
    if (!width || !height) return;
    var previousW = this.w || width, previousH = this.h || height;
    this.w = width; this.h = height;
    this.dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    if (!this.hasViewport && this.nodes && this.nodes.length) this.resetViewport();
    else if (this.hasViewport) {
      this.panX += (this.w - previousW) / 2;
      this.panY += (this.h - previousH) / 2;
    }
  };
  GraphView.prototype.readColors = function () {
    var probe = document.createElement('div');
    probe.className = 'graph-view color-fill color-line color-text color-circle color-fill-focused color-fill-highlight color-line-highlight';
    document.body.appendChild(probe);
    function col(cls) {
      var t = document.createElement('div');
      t.className = 'graph-view ' + cls;
      probe.appendChild(t);
      var s = getComputedStyle(t);
      var c = s.color, o = parseFloat(s.opacity); if (isNaN(o)) o = 1;
      var rgb = c.match(/[\d.]+/g);
      if (!rgb || rgb.length < 3) return { r: 130, g: 130, b: 130, a: o };
      return { r: +rgb[0], g: +rgb[1], b: +rgb[2], a: o };
    }
    this.colors = {
      fill: col('color-fill'), fillFocused: col('color-fill-focused'),
      fillHighlight: col('color-fill-highlight'), line: col('color-line'),
      lineHighlight: col('color-line-highlight'), text: col('color-text'),
      circle: col('color-circle')
    };
    probe.remove();
    this.wake();
  };
  GraphView.prototype.setData = function (mode, resets) {
    this.mode = mode || this.mode;
    var data = buildData(this.mode);
    if (!data.ids.length) { this.nodes = []; this.links = []; this.sim = null; this.wake(); return; }
    this.center = data.center;
    this.hover = this.dragNode = this.highlightNode = null;
    this.highlightOpacity = 0;
    this.panvX = this.panvY = 0;
    this.canvas.style.cursor = "grab";
    if (resets !== false) this.hasViewport = false;
    var isGlobalSeeded = this.mode === 'global' && Object.keys(globalPositions).length > 0;
    var seeds = this.mode === 'global' ? normalizedGlobal() : localSeeds(data.ids, data.center);
    var previous = this.initialLayout || this.lookup || {};
    var openingLocal = Boolean(this.initialLayout);
    this.initialLayout = null;
    this.nodes = data.ids.map(function (id, i) {
      var prior = previous[id];
      var xy = prior ? [prior.x, prior.y] : seeds[id] || (Array.isArray(allNodes[id]) ? allNodes[id] : null);
      if (!xy && isGlobalSeeded) {
        // Nodes without a captured worker sample sit near their neighbours.
        var sx = 0, sy = 0, count = 0;
        Object.keys(adj[id] || {}).forEach(function (nb) { if (seeds[nb]) { sx += seeds[nb][0]; sy += seeds[nb][1]; count++; } });
        if (count) xy = [sx / count + (Math.random() - 0.5) * 24, sy / count + (Math.random() - 0.5) * 24];
      }
      var angle = i * 2.399963;
      var px = xy ? xy[0] : Math.cos(angle) * Math.sqrt(i) * 40;
      var py = xy ? xy[1] : Math.sin(angle) * Math.sqrt(i) * 40;
      if (!prior && data.mode === 'local') {
        var linked = Object.keys(adj[id] || {}).map(function (neighbor) { return previous[neighbor]; }).filter(Boolean);
        if (linked.length) {
          var offset = Math.min(135, 30 * Math.sqrt(data.ids.length));
          px = linked.reduce(function (sum, node) { return sum + node.x; }, 0) / linked.length + Math.cos(angle) * offset;
          py = linked.reduce(function (sum, node) { return sum + node.y; }, 0) / linked.length + Math.sin(angle) * offset;
        }
      }
      return { id: id, x: px, y: py, vx: 0, vy: 0, fx: null, fy: null, weight: data.weights[id] || 0, label: displayLabel(id), href: nodeHref(id) };
    });
    this.lookup = {};
    var self = this;
    this.nodes.forEach(function (n) { self.lookup[n.id] = n; });
    this.links = data.edges.map(function (e) { return { source: self.lookup[e[0]], target: self.lookup[e[1]] }; }).filter(function (l) { return l.source && l.target; });
    var initialHeat = this.motion.matches ? 0 : openingLocal ? this.initialHeat : DRAG_ALPHA;
    this.sim = new Simulation(this.nodes, this.links, initialHeat);
    this.simElapsed = 0;
    this.readColors();
    if (resets !== false && this.w && this.h) this.resetViewport();
    this.wake();
  };
  GraphView.prototype.resetViewport = function () {
    this.hasViewport = true;
    if (!this.nodes.length) return;
    if (this.mode === 'local' && !this.expanded) this.fitInline();
    else if (this.mode === 'local' && this.inlineScale) {
      var center = this.lookup[this.center] || this.nodes[0];
      this.scale = this.targetScale = Math.min(8, this.inlineScale * 2);
      this.panX = this.w / 2 - center.x * this.scale;
      this.panY = this.h / 2 - center.y * this.scale;
    } else this.fitGlobal();
    this.zoomCenterX = this.w / 2;
    this.zoomCenterY = this.h / 2;
  };
  GraphView.prototype.fitInline = function () {
    // Start near the reference zoom level, fitting sparse neighbourhoods.
    if (!this.nodes.length) return;
    var centre = this.lookup[this.center] || this.nodes[0];
    // Densely-linked notes: the reference keeps setScale(.5) with the current
    // note centred, so outer nodes are intentionally clipped. Squeezing 70
    // nodes into a 262x250 panel would turn them into an unreadable clump.
    if (this.nodes.length > 32) {
      this.targetScale = this.scale = 0.5;
      this.panX = (this.w) / 2 - centre.x * 0.5;
      this.panY = (this.h) / 2 - centre.y * 0.5;
      return;
    }
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    this.nodes.forEach(function (n) { minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x); minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y); });
    var spanX = Math.max(1, maxX - minX), spanY = Math.max(1, maxY - minY);
    var pad = 18;
    var s = Math.max(1 / 128, Math.min(0.5,
      (this.w - 2 * pad) / spanX,
      (this.h - 2 * pad) / spanY));
    this.targetScale = this.scale = s;
    this.panX = (this.w) / 2 - ((minX + maxX) / 2) * s;
    this.panY = (this.h) / 2 - ((minY + maxY) / 2) * s;
  };
  GraphView.prototype.fitGlobal = function () {
    if (!this.nodes.length) return;
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    this.nodes.forEach(function (n) { minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x); minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y); });
    var spanX = Math.max(1, maxX - minX), spanY = Math.max(1, maxY - minY);
    var margin = this.expanded && this.mode === "local" ? Math.min(this.w, this.h) * 0.42 : 56;
    var target = Math.max(1 / 128, Math.min(1.4, (this.w - margin) / spanX, (this.h - margin) / spanY));
    this.targetScale = target;
    this.scale = target;
    this.panX = (this.w) / 2 - ((minX + maxX) / 2) * this.scale;
    this.panY = (this.h) / 2 - ((minY + maxY) / 2) * this.scale;
  };
  // The Help renderer uses the same weight-to-radius rule in both views.
  GraphView.prototype.baseRadius = function (node) {
    return Math.max(8, Math.min(30, 3 * Math.sqrt(node.weight + 1)));
  };
  GraphView.prototype.screenRadius = function (node, zoomFactor) {
    return this.baseRadius(node) * zoomFactor;
  };
  GraphView.prototype.world = function (clientX, clientY) {
    var r = this.canvas.getBoundingClientRect();
    var x = (clientX - r.left), y = (clientY - r.top);
    return { x: (x - this.panX) / this.scale, y: (y - this.panY) / this.scale };
  };
  GraphView.prototype.pick = function (clientX, clientY) {
    var p = this.world(clientX, clientY), best = null, bestD = Infinity;
    var ns = this.nodes;
    for (var i = 0; i < ns.length; i++) {
      var n = ns[i];
      var dx = n.x - p.x, dy = n.y - p.y, d = Math.sqrt(dx * dx + dy * dy);
      // hit radius must match the rendered (screen-space) circle, which scales
      // with the same square-root zoom rule.
      var radius = this.screenRadius(n, Math.sqrt(this.scale)) / this.scale * 1.15;
      if (d < radius && d < bestD) { best = n; bestD = d; }
    }
    return best;
  };
  GraphView.prototype.bindEvents = function () {
    var self = this, c = this.canvas, h = this._handlers = {};
    c.addEventListener('pointerdown', h.down = function (e) {
      if (e.button !== 0 || !e.isPrimary) return;
      e.preventDefault();
      c.setPointerCapture(e.pointerId);
      self.pointerId = e.pointerId;
      self.panvX = self.panvY = 0;
      self.panTime = e.timeStamp;
      var n = self.pick(e.clientX, e.clientY);
      self._downX = e.clientX; self._downY = e.clientY; self._moved = false;
      if (n) {
        self.dragNode = n; n.fx = n.x; n.fy = n.y;
        c.style.cursor = 'grabbing';
      }
      else { self._panning = true; self._panStart = { x: e.clientX, y: e.clientY, panX: self.panX, panY: self.panY }; c.style.cursor = 'grabbing'; }
      self.wake();
    });
    c.addEventListener('pointermove', h.move = function (e) {
      if (!e.isPrimary) return;
      if (Math.hypot(e.clientX - self._downX, e.clientY - self._downY) > 5) self._moved = true;
      if (self.dragNode) {
        var p = self.world(e.clientX, e.clientY);
        if (!self._moved) return;
        self.dragNode.x = self.dragNode.fx = p.x;
        self.dragNode.y = self.dragNode.fy = p.y;
        if (self.sim.enabled && !self.motion.matches) {
          self.sim.alpha = Math.max(self.sim.alpha, DRAG_ALPHA);
          self.sim.alphaTarget = DRAG_ALPHA;
          self.sim.running = true;
        }
        self.wake();
      } else if (self._panning && self._panStart) {
        var nx = self._panStart.panX + (e.clientX - self._panStart.x);
        var ny = self._panStart.panY + (e.clientY - self._panStart.y);
        var elapsed = Math.max(STEP_MS, e.timeStamp - self.panTime);
        self.panTime = e.timeStamp;
        self.panvX = self.panvX * 0.65 + (nx - self.panX) / elapsed * STEP_MS * 0.35;
        self.panvY = self.panvY * 0.65 + (ny - self.panY) / elapsed * STEP_MS * 0.35;
        self.panX = nx; self.panY = ny;
        self.wake();
      } else {
        var n = e.pointerType === "touch" ? null : self.pick(e.clientX, e.clientY);
        if (n !== self.hover) { self.hover = n; c.style.cursor = n ? 'pointer' : 'grab'; self.wake(); }
      }
    });
    h.up = function (e) {
      if (self.pointerId !== e.pointerId) return;
      self.pointerId = null;
      if (self.dragNode) {
        if (e.type === 'pointerup' && !self._moved && self.dragNode.href) { var go = window.__PB_NAVIGATE__; if (go) go(self.dragNode.href); else location.href = self.dragNode.href; }
        self.dragNode.fx = null; self.dragNode.fy = null; self.dragNode = null;
        self.sim.alphaTarget = 0; c.style.cursor = 'grab';
      }
      if (e.type !== "pointerup" || e.pointerType === "touch") self.hover = null;
      self._panning = false; self._panStart = null;
      if (e.type !== "pointerup" || e.timeStamp - self.panTime > 100) self.panvX = self.panvY = 0;
      c.style.cursor = self.hover ? 'pointer' : 'grab';
      self.wake();
    };
    c.addEventListener('pointerup', h.up);
    c.addEventListener('pointercancel', h.up);
    c.addEventListener('lostpointercapture', h.up);
    c.addEventListener('pointerleave', h.leave = function () { self.hover = null; self.wake(); });
    c.addEventListener('wheel', h.wheel = function (e) {
      e.preventDefault();
      var delta = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1);
      var factor = Math.pow(1.5, -delta / 120);
      self.targetScale = Math.min(8, Math.max(1 / 128, self.targetScale * factor));
      var r = c.getBoundingClientRect();
      var zoomingOut = self.targetScale < self.scale;
      self.zoomCenterX = zoomingOut ? self.w / 2 : e.clientX - r.left;
      self.zoomCenterY = zoomingOut ? self.h / 2 : e.clientY - r.top;
      self.wake();
    }, { passive: false });
    // keyboard: pan / zoom when graph is focused (modal) or hovered
    window.addEventListener('keydown', h.keydown = function (e) {
      if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
      var active = document.querySelector('.modal-container.graph-modal');
      if (!active || !active.contains(self.canvas)) return;
      if (e.key === "Home") { e.preventDefault(); self.resetViewport(); self.wake(); return; }
      var step = e.shiftKey ? 24 : 8;
      self.zoomCenterX = self.w / 2;
      self.zoomCenterY = self.h / 2;
      if (e.key === 'ArrowLeft') { self.panX += step; }
      else if (e.key === 'ArrowRight') { self.panX -= step; }
      else if (e.key === 'ArrowUp') { self.panY += step; }
      else if (e.key === 'ArrowDown') { self.panY -= step; }
      else if (e.key === '+' || e.key === '=') { self.targetScale = Math.min(8, self.targetScale * 1.1); }
      else if (e.key === '-') { self.targetScale = Math.max(1 / 128, self.targetScale / 1.1); }
      else return;
      e.preventDefault();
      self.wake();
    });
  };
  GraphView.prototype.render = function () {
    if (!this.ctx || !this.nodes.length) {
      if (this.ctx) this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      return;
    }
    var ctx = this.ctx, dpr = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    var cols = this.colors || { fill: { r: 130, g: 130, b: 130, a: 1 }, line: { r: 180, g: 180, b: 180, a: 1 }, text: { r: 60, g: 60, b: 60, a: 1 } };
    function rgba(c, a) { return 'rgba(' + Math.round(c.r) + ',' + Math.round(c.g) + ',' + Math.round(c.b) + ',' + (a == null ? c.a : a) + ')'; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var hi = this.highlightNode;
    var emphasis = this.highlightOpacity;
    var dim = hi ? 0.8 * emphasis : 0;
    var related = {};
    if (hi) {
      related[hi.id] = true;
      for (var r = 0; r < this.links.length; r++) {
        var l = this.links[r];
        if (l.source.id === hi.id) related[l.target.id] = true;
        if (l.target.id === hi.id) related[l.source.id] = true;
      }
    }
    var sc = this.scale, screenScale = Math.sqrt(sc);
    var W = this.w, H = this.h, pad = 60;
    ctx.lineWidth = 1;
    var view = this;
    for (var i = 0; i < this.links.length; i++) {
      var link = this.links[i], s = link.source, t = link.target;
      var sx = this.panX + s.x * sc, sy = this.panY + s.y * sc;
      var tx = this.panX + t.x * sc, ty = this.panY + t.y * sc;
      if ((sx < -pad && tx < -pad) || (sx > W + pad && tx > W + pad) ||
          (sy < -pad && ty < -pad) || (sy > H + pad && ty > H + pad)) continue;
      var isHi = hi && (s === hi || t === hi);
      var alpha = isHi ? 1 : 1 - dim;
      var lineCol = cols.line;
      if (isHi && cols.lineHighlight) {
        var accent = cols.lineHighlight;
        lineCol = {
          r: lineCol.r + (accent.r - lineCol.r) * emphasis,
          g: lineCol.g + (accent.g - lineCol.g) * emphasis,
          b: lineCol.b + (accent.b - lineCol.b) * emphasis,
          a: lineCol.a + (accent.a - lineCol.a) * emphasis
        };
      }
      var dx = tx - sx, dy = ty - sy, distance = Math.hypot(dx, dy);
      var start = view.screenRadius(s, screenScale);
      var end = view.screenRadius(t, screenScale);
      if (distance <= start + end) continue;
      sx += dx * start / distance; sy += dy * start / distance;
      tx -= dx * end / distance; ty -= dy * end / distance;
      ctx.strokeStyle = rgba(lineCol, alpha * lineCol.a);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    }
    var textAlpha = Math.min(1, Math.max(0, Math.log2(sc) + 2));
    var fontFamily = ' ui-sans-serif, -apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", Roboto, "Inter", "Microsoft YaHei Light", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    var labelQueue = [];
    for (var j = 0; j < this.nodes.length; j++) {
      var n = this.nodes[j];
      var x = this.panX + n.x * sc, y = this.panY + n.y * sc;
      if (x < -pad || x > W + pad || y < -pad || y > H + pad) continue;
      var radius = this.baseRadius(n);
      var size = view.screenRadius(n, screenScale);
      var isRel = !hi || related[n.id];
      var isHiNode = n === hi;
      var fill = isHiNode ? cols.fillHighlight : cols.fill;
      var a = isRel ? 1 : 1 - dim;
      if (isHiNode && cols.circle) {
        ctx.strokeStyle = rgba(cols.circle, cols.circle.a * emphasis);
        ctx.lineWidth = Math.max(1, screenScale);
        ctx.beginPath(); ctx.arc(x, y, size + ctx.lineWidth / 2, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = rgba(fill, a * fill.a);
      ctx.beginPath(); ctx.arc(x, y, Math.max(1.5, size), 0, Math.PI * 2); ctx.fill();
      var priority = isHiNode ? 3 : n.id === this.center ? 2 : hi && isRel ? 1 : 0;
      var labelEmphasis = isHiNode ? emphasis : 0;
      var ta = textAlpha * a + (1 - textAlpha * a) * labelEmphasis;
      if (ta > 0.02) {
        var fontSize = (14 + radius / 4) * (screenScale + Math.max(0, 1 - screenScale) * labelEmphasis);
        var gap = 5 * screenScale + 15 * labelEmphasis;
        labelQueue.push({ label: n.label, x: x, y: y + size + gap, a: ta, priority: priority,
          weight: n.weight, fontSize: fontSize });
      }
    }
    // Labels last, so a dot drawn later can never paint over the text.
    labelQueue.sort(function (a, b) { return b.priority - a.priority || b.weight - a.weight; });
    var placed = [];
    labelQueue.forEach(function (t) {
      ctx.font = "400 " + t.fontSize + "px" + fontFamily;
      var width = Math.min(ctx.measureText(t.label).width, 300);
      var box = { left: t.x - width / 2 - 3, right: t.x + width / 2 + 3, top: t.y, bottom: t.y + t.fontSize * 1.2 };
      if (t.priority < 2 && placed.some(function (b) {
        return box.left < b.right && box.right > b.left && box.top < b.bottom && box.bottom > b.top;
      })) return;
      placed.push(box);
      ctx.fillStyle = rgba(cols.text, t.a * cols.text.a);
      ctx.fillText(t.label, t.x, t.y, 300);
    });
  };
  GraphView.prototype.getHighlightNode = function () { return this.dragNode || this.hover; };
  GraphView.prototype.loop = function () {
    var self = this;
    if (self._raf != null) return;
    function frame(time) {
      self._raf = null;
      if (!self.host.clientWidth || !self.host.clientHeight) return;
      var busy = false;
      var dt = Math.min(50, Math.max(0, time - (self.lastFrame || time - STEP_MS)));
      self.lastFrame = time;
      var hi = self.getHighlightNode();
      if (hi) self.highlightNode = hi;
      var targetOpacity = hi ? 1 : 0;
      var change = targetOpacity - self.highlightOpacity;
      if (self.motion.matches || Math.abs(change) < 0.01) self.highlightOpacity = targetOpacity;
      else { self.highlightOpacity += change * (1 - Math.exp(-dt / 48)); busy = true; }
      if (!self.highlightOpacity) self.highlightNode = null;
      if (self.sim && self.sim.running) {
        self.simElapsed += dt;
        var simulationDeadline = performance.now() + 5;
        while (self.simElapsed >= STEP_MS && self.sim.running) {
          self.sim.step();
          self.simElapsed -= STEP_MS;
          if (performance.now() >= simulationDeadline) {
            self.simElapsed = Math.min(self.simElapsed, STEP_MS);
            break;
          }
        }
        busy = self.sim.running || busy;
      }
      // pan inertia
      if (!self.motion.matches && !self._panning && (Math.abs(self.panvX) > 0.1 || Math.abs(self.panvY) > 0.1)) {
        self.panX += self.panvX * dt / STEP_MS; self.panY += self.panvY * dt / STEP_MS;
        var decay = Math.pow(0.9, dt / 16.7);
        self.panvX *= decay; self.panvY *= decay; busy = true;
      } else if (!self._panning) { self.panvX = self.panvY = 0; }
      // smooth zoom
      if (Math.abs(self.scale - self.targetScale) > self.targetScale * 0.01) {
        var zx = self.zoomCenterX;
        var zy = self.zoomCenterY;
        var worldX = (zx - self.panX) / self.scale, worldY = (zy - self.panY) / self.scale;
        self.scale = self.motion.matches ? self.targetScale :
          self.scale + (self.targetScale - self.scale) * (1 - Math.pow(0.85, dt / STEP_MS));
        self.panX = zx - worldX * self.scale;
        self.panY = zy - worldY * self.scale;
        busy = true;
      }
      self.render();
      // Idle: no animation in flight -> stop the rAF loop entirely.
      if (busy) self._raf = requestAnimationFrame(frame);
      else self.lastFrame = null;
    }
    self._raf = requestAnimationFrame(frame);
  };
  GraphView.prototype.destroy = function () {
    if (this._raf != null) cancelAnimationFrame(this._raf);
    this._raf = null;
    this.observer.disconnect();
    var h = this._handlers || {}, c = this.canvas;
    if (h.down) c.removeEventListener('pointerdown', h.down);
    if (h.move) c.removeEventListener('pointermove', h.move);
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (event) { c.removeEventListener(event, h.up); });
    if (h.leave) c.removeEventListener('pointerleave', h.leave);
    if (h.wheel) c.removeEventListener('wheel', h.wheel);
    if (h.keydown) window.removeEventListener('keydown', h.keydown);
    this._handlers = null;
  };
  // Restart the render loop after an interaction. When nothing is animating the
  // loop stops completely, matching the reference renderer's idleFrames cutoff.
  GraphView.prototype.wake = function () { if (this._raf == null) this.loop(); };

  /* ---------- mount / modal ---------- */
  var mounted = [];
  window.__GRAPHS__ = mounted;
  function mount() {
    $$('.graph-view-container').forEach(function (c) {
      if (c.querySelector('canvas.graph-canvas')) return;
      var view = c.querySelector('.graph-view') || c;
      var gv = new GraphView(view, { mode: 'local' });
      window.__GV__ = gv;
      mounted.push(gv);
      var exp = $('.graph-icon.graph-expand', c);
      var glo = $('.graph-icon.graph-global', c);
      if (exp) exp.addEventListener('click', function () { expand(exp, false, gv); });
      if (glo) glo.addEventListener('click', function () { expand(glo, true); });
    });
  }
  function expand(trigger, global, inline) {
    var modal = document.createElement('div');
    modal.className = 'modal-container graph-modal';
    modal.innerHTML = '<div class="modal-bg"></div><div class="graph-view-container mod-expanded"><div class="graph-view" style="padding:0;overflow:hidden;position:relative"></div></div>';
    var panel = $('.mod-expanded', modal);
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', global ? '全局图谱' : '关系图谱');
    panel.tabIndex = -1;
    document.body.appendChild(modal);
    panel.focus({ preventScroll: true });
    var host = $('.graph-view', modal);
    var big = new GraphView(host, { mode: global ? 'global' : 'local', expanded: true, inlineScale: inline && inline.scale, initialLayout: inline && inline.lookup,
      initialHeat: inline && inline.sim.running ? inline.sim.alpha : 0 });
    mounted.push(big);
    function close() {
      if (inline && inline.center === big.center) {
        inline.nodes.forEach(function (node) {
          var other = big.lookup[node.id];
          if (other) {
            node.x = other.x; node.y = other.y;
            node.vx = other.vx; node.vy = other.vy;
          }
        });
        inline.sim.alpha = big.sim.alpha;
        inline.sim.running = big.sim.running;
        inline.wake();
      }
      big.destroy();
      var i = mounted.indexOf(big);
      if (i >= 0) mounted.splice(i, 1);
      modal.remove();
      trigger.focus();
      document.removeEventListener('keydown', esc);
    }
    function esc(e) {
      if (e.key === 'Escape') close();
      if (e.key === 'Tab') { e.preventDefault(); panel.focus(); }
    }
    modal.querySelector('.modal-bg').addEventListener('click', function (e) { if (e.button === 0) close(); });
    document.addEventListener('keydown', esc);
  }

  window.__PB_GRAPH_SETPAGE__ = function () {
    mounted.forEach(function (g) {
      if (g.mode === 'local') g.setData('local');
      else if (g.wake) g.wake();
    });
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
