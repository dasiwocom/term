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
  // Every note is a node, including notes with no wikilinks at all.
  var noLinks = allLinks.length === 0;
  var positions = G.positions || {};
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
    var sx = GLOBAL_BOX.w / Math.max(1, maxX - minX);
    var sy = GLOBAL_BOX.h / Math.max(1, maxY - minY);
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
    var added = true;
    // jump 1: neighbours from global adjacency
    Object.keys(adj[center] || {}).forEach(function (n) { if (hasNode(n)) res[n] = 1; });
    // Isolated notes (no links in either direction) are still nodes, shown
    // as small background dots instead of being filtered out entirely.
    Object.keys(allNodes).forEach(function (id) {
      if (!adj[id] || !Object.keys(adj[id]).length) res[id] = 1;
    });
    return res;
  }

  function buildData(mode) {
    var center = currentId();
    var keep;
    var weights = {};
    var wide = false;
    if (mode === 'global') {
      keep = {};
      Object.keys(allNodes).forEach(function (k) { keep[k] = 1; weights[k] = (adj[k] ? Object.keys(adj[k]).length : 0); });
    } else {
      keep = localGraph(center);
      // A vault with no links at all needs the stable whole-vault layout;
      // linked vaults keep their compact per-page cluster.
      wide = noLinks;
      weights[center] = 30;
      var near = adj[center] || {};
      Object.keys(keep).forEach(function (k) {
        if (k !== center) weights[k] = near[k] ? 15 : 4;
      });
    }
    var ids = Object.keys(keep).filter(function (k) { return hasNode(k); });
    var edges = [];
    for (var i = 0; i < allLinks.length; i++) {
      var e = allLinks[i];
      if (keep[e[0]] && keep[e[1]]) edges.push([e[0], e[1]]);
    }
    return { ids: ids, edges: edges, weights: weights, center: center, mode: mode, wide: wide };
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
  /* ---------- physics (d3-force equivalent, main thread) ---------- */
  // World units are scaled down from original (250/1000/60) so a ~19-node local graph
  // fits a 262x250 panel at scale ~1 with readable labels, matching the reference.
  var LINKS_DIST = 72, LINKS_STRENGTH = 1, MANY_BODY = -290, MIN_DIST = 8;
  var COLLIDE_R = 16, COLLIDE_STRENGTH = 0.5, CENTER_STRENGTH = 0.1, VELOCITY_DECAY = 0.6;
  function Simulation(nodes, links) {
    this.nodes = nodes;
    this.links = links;
    this.alpha = 0.3;
    this.alphaTarget = 0;
    this.alphaDecay = 1 - Math.pow(0.001, 1 / 300);
    this.running = true;
  }
  Simulation.prototype.step = function () {
    var nodes = this.nodes, links = this.links, n = nodes.length;
    var a = this.alpha;
    var LDist = this.linkDist || LINKS_DIST, MBody = this.manyBody || MANY_BODY, ColR = this.collideR || COLLIDE_R, CStr = this.centerStrength || CENTER_STRENGTH, LStr = this.linkStrength || LINKS_STRENGTH;
    if (a < 0.001 && !this.dragNode) { this.running = false; return; }
    // center gravity (d3 forceX/Y strength 0.1 toward 0)
    for (var i = 0; i < n; i++) {
      var v = nodes[i];
      if (v.fx == null) { v.vx = (v.vx || 0) - v.x * CStr * a; v.vy = (v.vy || 0) - v.y * CStr * a; }
    }
    // many-body repulsion O(n^2) with distanceMin
    for (var i2 = 0; i2 < n; i2++) {
      var p = nodes[i2];
      for (var j = i2 + 1; j < n; j++) {
        var q = nodes[j];
        var dx = q.x - p.x, dy = q.y - p.y;
        var d2 = dx * dx + dy * dy;
        if (d2 < 1e-6) { dx = (Math.random() - 0.5) * 0.01 + 1e-6; dy = (Math.random() - 0.5) * 0.01 + 1e-6; d2 = dx * dx + dy * dy; }
        var d = Math.sqrt(d2) || 1;
        var eff = Math.max(d, MIN_DIST);
        // strength negative -> push apart
        var f = MBody * a / (eff * eff);
        var fx = dx / d * f, fy = dy / d * f;
        p.vx += fx; p.vy += fy; q.vx -= fx; q.vy -= fy;
      }
    }
    // links
    for (var k = 0; k < links.length; k++) {
      var l = links[k], s = l.source, t = l.target;
      var dx2 = t.x - s.x, dy2 = t.y - s.y;
      var dd = Math.sqrt(dx2 * dx2 + dy2 * dy2) || 1;
      var diff = (dd - LDist) / dd * a * LStr;
      var mx = dx2 * diff * 0.5, my = dy2 * diff * 0.5;
      s.vx += mx; s.vy += my; t.vx -= mx; t.vy -= my;
    }
    // collide
    for (var c = 0; c < n; c++) {
      var u = nodes[c];
      for (var d2i = c + 1; d2i < n; d2i++) {
        var w = nodes[d2i];
        var cx = w.x - u.x, cy = w.y - u.y;
        var cd = Math.sqrt(cx * cx + cy * cy) || 1;
        var min = ColR * 2;
        if (cd < min) {
          var overlap = (min - cd) / cd * COLLIDE_STRENGTH * 0.5;
          var ox = cx * overlap, oy = cy * overlap;
          u.vx -= ox; u.vy -= oy; w.vx += ox; w.vy += oy;
        }
      }
    }
    // integrate
    for (var m = 0; m < n; m++) {
      var b = nodes[m];
      if (b.fx != null) { b.x = b.fx; b.vx = 0; } else { b.vx *= VELOCITY_DECAY; b.x += b.vx; }
      if (b.fy != null) { b.y = b.fy; b.vy = 0; } else { b.vy *= VELOCITY_DECAY; b.y += b.vy; }
    }
    this.alpha += (this.alphaTarget - this.alpha) * this.alphaDecay;
  };

  /* ---------- renderer ---------- */
  function GraphView(hostEl, opts) {
    this.host = hostEl;
    this.mode = (opts && opts.mode) || 'local';
    this.scale = 1;
    this.targetScale = 1;
    this.panX = 0; this.panY = 0;
    this.panvX = 0; this.panvY = 0;
    this.hover = null;
    this.dragNode = null;
    this.zoomCenterX = 0; this.zoomCenterY = 0;
    this.idleFrames = 0;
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
    window.addEventListener('resize', this._resizeHandler);
  };
  GraphView.prototype.resize = function () {
    var r = this.host.getBoundingClientRect();
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    if (!this._panned && this.w && this.h) { this.panX = this.w * this.dpr / 2; this.panY = this.h * this.dpr / 2; }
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
    if (!data.ids.length) { this.nodes = []; this.links = []; return; }
    this.center = data.center;
    this.noLinks = noLinks;
    var isGlobalSeeded = (this.mode === 'global' || data.wide) && Object.keys(globalPositions).length > 0;
    var seeds = isGlobalSeeded ? normalizedGlobal() : localSeeds(data.ids, data.center);
    this.nodes = data.ids.map(function (id, i) {
      var xy = seeds[id] || (Array.isArray(allNodes[id]) ? allNodes[id] : null);
      if (!xy && isGlobalSeeded) {
        // Nodes without a captured worker sample sit near their neighbours.
        var sx = 0, sy = 0, count = 0;
        Object.keys(adj[id] || {}).forEach(function (nb) { if (seeds[nb]) { sx += seeds[nb][0]; sy += seeds[nb][1]; count++; } });
        if (count) xy = [sx / count + (Math.random() - 0.5) * 24, sy / count + (Math.random() - 0.5) * 24];
      }
      var px = xy ? xy[0] : (Math.random() - 0.5) * 300;
      var py = xy ? xy[1] : (Math.random() - 0.5) * 300;
      // deterministic spread to look natural
      if (!xy) { var ang = i * 2.399963; var rad = Math.sqrt(i) * 40; px = Math.cos(ang) * rad; py = Math.sin(ang) * rad; }
      return { id: id, x: px, y: py, vx: 0, vy: 0, fx: null, fy: null, weight: data.weights[id] || 1, label: displayLabel(id), href: nodeHref(id) };
    });
    this.lookup = {};
    var self = this;
    this.nodes.forEach(function (n) { self.lookup[n.id] = n; });
    this.links = data.edges.map(function (e) { return { source: self.lookup[e[0]], target: self.lookup[e[1]] }; }).filter(function (l) { return l.source && l.target; });
    this.sim = new Simulation(this.nodes, this.links);
    this.nodeSizeMult = 1;
    this.fontScale = 1;
    if (this.mode === 'global') {
      if (isGlobalSeeded) {
        // Captured layout is already near equilibrium. Edge length in the
        // normalised box is ~250, so keep forces near that — otherwise a drag
        // makes the spring forces explode. A short low-alpha settle keeps the
        // graph alive on open, then the simulation stops by itself.
        this.sim.linkDist = 240; this.sim.linkStrength = 0.2;
        this.sim.manyBody = -260; this.sim.collideR = 13;
        this.sim.centerStrength = 0.001;
        this.sim.alpha = 0.08; this.sim.running = true;
        // Reference nodes/labels are noticeably smaller than a naive fit.
        this.nodeSizeMult = 0.65; this.fontScale = 0.88;
      } else {
        this.sim.linkDist = LINKS_DIST * 2.4; this.sim.manyBody = MANY_BODY * 2.2;
        this.sim.collideR = COLLIDE_R * 1.6; this.sim.centerStrength = CENTER_STRENGTH * 0.45;
      }
    } else {
      // Captured layouts are already settled. If we let the default centre
      // gravity run, every node is pulled into a blob (the "clumped on load"
      // bug). Sleep until a drag wakes it, with forces balanced around the
      // actual median edge length so a drag only nudges nearby nodes.
      var lens = [];
      for (var li = 0; li < this.links.length; li++) {
        var le = this.links[li];
        lens.push(Math.sqrt(Math.pow(le.source.x - le.target.x, 2) + Math.pow(le.source.y - le.target.y, 2)));
      }
      lens.sort(function (a, b) { return a - b; });
      this.sim.linkDist = lens.length ? Math.max(60, lens[Math.floor(lens.length / 2)]) : 180;
      this.sim.linkStrength = 0.15;
      this.sim.manyBody = -120; this.sim.collideR = 12;
      this.sim.centerStrength = 0.002;
      this.sim.alpha = 0; this.sim.running = false;
      // setScale(.5) in the reference: sqrt(scale) keeps the centre node
      // ~19px and neighbours ~13px, a touch larger than the flat old cap.
      this.nodeSizeMult = 0.8; this.fontScale = 1.05;
    }
    // In a crowded panel only the current note and its neighbours keep a
    // label; isolated dots are named by the hover tooltip.
    this.labelIds = null;
    if (data.ids.length > 12) {
      this.labelIds = {};
      this.labelIds[data.center] = 1;
      Object.keys(adj[data.center] || {}).forEach(function (k) { self.labelIds[k] = 1; });
    }
    if (data.wide) {
      this.nodeSizeMult = 1.2;
      this.fontScale = 0.85;
    }
    this.readColors();
    if (resets !== false) {
      this.scale = 1; this.targetScale = 1;
      this.panX = this.w * this.dpr / 2; this.panY = this.h * this.dpr / 2;
      this._panned = true;
      if (data.wide) this.fitPanel();
      else if (isGlobalSeeded) this.fitGlobal();
      else if (this.mode === 'local') this.fitInline();
      else this.fit();
    }
    this.idleFrames = 0;
    this.wake();
  };
  GraphView.prototype.fitPanel = function () {
    // Fit a link-free vault into the side panel without clipping either axis.
    if (!this.nodes.length) return;
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    this.nodes.forEach(function (n) { minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x); minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y); });
    var spanX = Math.max(1, maxX - minX), spanY = Math.max(1, maxY - minY);
    var pad = 18 * this.dpr;
    var s = Math.min((this.w * this.dpr - 2 * pad) / spanX, (this.h * this.dpr - 2 * pad) / spanY, 1.2);
    s = Math.max(0.05, s);
    this.targetScale = this.scale = s;
    this.panX = (this.w * this.dpr) / 2 - ((minX + maxX) / 2) * s;
    this.panY = (this.h * this.dpr) / 2 - ((minY + maxY) / 2) * s;
  };
  GraphView.prototype.fitInline = function () {
    // updateOptions() in the reference calls setScale(.5) for the inline graph.
    // Captured worker layouts vary a lot in extent between pages, so cap the
    // scale at .5 and shrink only when a cluster would otherwise be clipped.
    // nodeSizeMult then compensates so on-screen node radii stay at the .5
    // reference size (centre ~19px, neighbours ~14px) for every page.
    if (!this.nodes.length) return;
    var centre = this.lookup[this.center] || this.nodes[0];
    // Densely-linked notes: the reference keeps setScale(.5) with the current
    // note centred, so outer nodes are intentionally clipped. Squeezing 70
    // nodes into a 262x250 panel would turn them into an unreadable clump.
    if (this.nodes.length > 32) {
      this.targetScale = this.scale = 0.5;
      this.panX = (this.w * this.dpr) / 2 - centre.x * 0.5;
      this.panY = (this.h * this.dpr) / 2 - centre.y * 0.5;
      this.nodeSizeMult = 0.8;
      return;
    }
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    this.nodes.forEach(function (n) { minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x); minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y); });
    var spanX = Math.max(1, maxX - minX), spanY = Math.max(1, maxY - minY);
    var pad = 6 * this.dpr;
    var s = Math.max(0.28, Math.min(0.5,
      (this.w * this.dpr - 2 * pad) / spanX,
      (this.h * this.dpr - 2 * pad) / spanY));
    this.targetScale = this.scale = s;
    this.panX = (this.w * this.dpr) / 2 - ((minX + maxX) / 2) * s;
    this.panY = (this.h * this.dpr) / 2 - ((minY + maxY) / 2) * s;
    this.nodeSizeMult = 0.8 * Math.sqrt(0.5 / s);
  };
  GraphView.prototype.fitGlobal = function () {
    if (!this.nodes.length) return;
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    this.nodes.forEach(function (n) { minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x); minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y); });
    var spanX = Math.max(1, maxX - minX), spanY = Math.max(1, maxY - minY);
    var margin = 56 * this.dpr;
    var target = Math.min(1.4, (this.w * this.dpr - margin) / spanX, (this.h * this.dpr - margin) / spanY);
    this.targetScale = target;
    this.scale = target;
    this.panX = (this.w * this.dpr) / 2 - ((minX + maxX) / 2) * this.scale;
    this.panY = (this.h * this.dpr) / 2 - ((minY + maxY) / 2) * this.scale;
  };
  GraphView.prototype.fit = function () {
    if (!this.nodes.length) return;
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    this.nodes.forEach(function (n) { minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x); minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y); });
    var spanX = Math.max(1, maxX - minX), spanY = Math.max(1, maxY - minY);
    // Fit independently on X and Y so non-square layouts still fill the panel.
    var pad = 26 * this.dpr;
    var target = Math.min(3.2, Math.max(0.25,
      (this.w * this.dpr - pad) / spanX,
      (this.h * this.dpr - pad) / spanY));
    this.targetScale = target;
    this.scale = target;
    this.panX = (this.w * this.dpr) / 2 - ((minX + maxX) / 2) * this.scale;
    this.panY = (this.h * this.dpr) / 2 - ((minY + maxY) / 2) * this.scale;
  };
  GraphView.prototype.nodeSize = function (n) { return Math.max(4, Math.min(Math.sqrt((n.weight || 0) + 1) * 2, 18)); };
  GraphView.prototype.world = function (clientX, clientY) {
    var r = this.canvas.getBoundingClientRect();
    var x = (clientX - r.left) * this.dpr, y = (clientY - r.top) * this.dpr;
    return { x: (x - this.panX) / this.scale, y: (y - this.panY) / this.scale };
  };
  GraphView.prototype.pick = function (clientX, clientY) {
    var p = this.world(clientX, clientY), best = null, bestD = Infinity;
    var ns = this.nodes;
    for (var i = 0; i < ns.length; i++) {
      var n = ns[i];
      var dx = n.x - p.x, dy = n.y - p.y, d = Math.sqrt(dx * dx + dy * dy);
      // hit radius must match the rendered (screen-space) circle, which scales
      // with nodeSizeMult / sqrt(scale) rather than a fixed fraction of weight
      var radius = this.nodeSize(n) * (this.nodeSizeMult || 1) / Math.sqrt(this.scale) * 1.15;
      if (d < radius && d < bestD) { best = n; bestD = d; }
    }
    return best;
  };
  GraphView.prototype.bindEvents = function () {
    var self = this, c = this.canvas, h = this._handlers = {};
    c.addEventListener('mousedown', h.down = function (e) {
      e.preventDefault();
      var n = self.pick(e.clientX, e.clientY);
      self._downX = e.clientX; self._downY = e.clientY; self._moved = false;
      if (n) {
        self.dragNode = n; n.fx = n.x; n.fy = n.y;
        var da = self.mode === 'global' ? 0.08 : 0.06;
        self.sim.alpha = da; self.sim.alphaTarget = da; self.sim.running = true;
        c.style.cursor = 'grabbing';
      }
      else { self._panning = true; self._panStart = { x: e.clientX, y: e.clientY, panX: self.panX, panY: self.panY }; c.style.cursor = 'grabbing'; }
      self.wake();
    });
    window.addEventListener('mousemove', h.move = function (e) {
      if (Math.abs(e.clientX - self._downX) > 3 || Math.abs(e.clientY - self._downY) > 3) self._moved = true;
      if (self.dragNode) {
        var p = self.world(e.clientX, e.clientY);
        self.dragNode.fx = p.x; self.dragNode.fy = p.y;
        self.sim.alpha = self.mode === 'global' ? 0.08 : 0.06; self.sim.running = true;
        self.wake();
      } else if (self._panning && self._panStart) {
        var nx = self._panStart.panX + (e.clientX - self._panStart.x) * self.dpr;
        var ny = self._panStart.panY + (e.clientY - self._panStart.y) * self.dpr;
        self.panvX = self.panvX * 0.5 + (nx - self.panX) * 0.5;
        self.panvY = self.panvY * 0.5 + (ny - self.panY) * 0.5;
        self.panX = nx; self.panY = ny;
        self.wake();
      } else {
        var n = self.pick(e.clientX, e.clientY);
        if (n !== self.hover) { self.hover = n; c.style.cursor = n ? 'pointer' : 'grab'; self.showTip(n, e.clientX, e.clientY); self.wake(); }
      }
    });
    window.addEventListener('mouseup', h.up = function (e) {
      if (self.dragNode) {
        if (self._moved === false && self.dragNode.href) { var go = window.__PB_NAVIGATE__; if (go) go(self.dragNode.href); else location.href = self.dragNode.href; }
        self.dragNode.fx = null; self.dragNode.fy = null; self.dragNode = null;
        self.sim.alphaTarget = 0; c.style.cursor = 'grab';
      }
      self._panning = false; self._panStart = null;
      if (!self.dragNode) { self.panvX *= 0.35; self.panvY *= 0.35; }
      c.style.cursor = self.hover ? 'pointer' : 'grab';
      self.wake();
    });
    c.addEventListener('mouseleave', h.leave = function () { self.hover = null; self.hideTip(); self.wake(); });
    c.addEventListener('wheel', h.wheel = function (e) {
      e.preventDefault();
      var factor = Math.pow(1.5, -e.deltaY / 120);
      self.targetScale = Math.min(8, Math.max(1 / 128, self.targetScale * factor));
      if (self.targetScale < self.scale) { self.zoomCenterX = 0; self.zoomCenterY = 0; }
      else {
        var r = c.getBoundingClientRect();
        self.zoomCenterX = (e.clientX - r.left) * self.dpr;
        self.zoomCenterY = (e.clientY - r.top) * self.dpr;
      }
      self.idleFrames = 0;
      self.wake();
    }, { passive: false });
    // keyboard: pan / zoom when graph is focused (modal) or hovered
    window.addEventListener('keydown', h.keydown = function (e) {
      if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
      var active = document.querySelector('.modal-container.graph-modal');
      if (!active || !active.contains(self.canvas)) return;
      var step = e.shiftKey ? 24 : 8;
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
    // tooltip element
    this.tip = document.createElement('div');
    this.tip.className = 'graph-tooltip';
    document.body.appendChild(this.tip);
  };
  GraphView.prototype.showTip = function (n, x, y) {
    if (!n) { this.hideTip(); return; }
    this.tip.textContent = n.label;
    this.tip.style.left = (x + 12) + 'px';
    this.tip.style.top = (y + 12) + 'px';
    this.tip.style.display = 'block';
  };
  GraphView.prototype.hideTip = function () { this.tip.style.display = 'none'; };
  GraphView.prototype.render = function () {
    if (!this.ctx) return;
    var ctx = this.ctx, dpr = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    var cols = this.colors || { fill: { r: 130, g: 130, b: 130, a: 1 }, line: { r: 180, g: 180, b: 180, a: 1 }, text: { r: 60, g: 60, b: 60, a: 1 } };
    function rgba(c, a) { return 'rgba(' + Math.round(c.r) + ',' + Math.round(c.g) + ',' + Math.round(c.b) + ',' + (a == null ? c.a : a) + ')'; }
    var hi = this.getHighlightNode();
    var dim = hi && !this.noLinks;
    var related = {};
    if (hi) {
      related[hi.id] = true;
      for (var r = 0; r < this.links.length; r++) {
        var l = this.links[r];
        if (l.source.id === hi.id) related[l.target.id] = true;
        if (l.target.id === hi.id) related[l.source.id] = true;
      }
    }
    var sc = this.scale, nodeScale = Math.sqrt(1 / sc);
    var W = this.canvas.width, H = this.canvas.height, pad = 60;
    // --graph-line is already a very light grey (rgb(218,218,218)); the
    // zoom-based fade that suits the dense global graph would erase inline
    // links entirely at scale < .5, so inline panels draw it at full alpha.
    var lineFade = (this.w < 500 && this.mode !== 'global') ? 1 :
      Math.min(1, Math.max(0, (sc - 0.3) * 2)) * (this.mode === 'global' ? 0.45 : 1);
    // lines (skip segments entirely outside the viewport)
    ctx.lineWidth = (this.w < 500 && this.mode !== 'global') ? 1 : Math.max(0.6, 1 / sc);
    for (var i = 0; i < this.links.length; i++) {
      var link = this.links[i], s = link.source, t = link.target;
      var sx = this.panX + s.x * sc, sy = this.panY + s.y * sc;
      var tx = this.panX + t.x * sc, ty = this.panY + t.y * sc;
      if ((sx < -pad && tx < -pad) || (sx > W + pad && tx > W + pad) ||
          (sy < -pad && ty < -pad) || (sy > H + pad && ty > H + pad)) continue;
      var isHi = hi && (s === hi || t === hi);
      var alpha = dim ? (isHi ? 1 : 0.2) : 1;
      var lineCol = (isHi && cols.lineHighlight) ? cols.lineHighlight : cols.line;
      ctx.strokeStyle = rgba(lineCol, alpha * lineCol.a * lineFade);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    }
    // nodes + labels (font is constant, set it once instead of per node)
    var textAlpha = (this.w < 500 && this.mode !== 'global') ? 1 :
      Math.min(1, Math.max(0.55, Math.log(Math.max(sc, 0.6)) / Math.log(2) + 1));
    ctx.font = (10 * (this.fontScale || 1)) + 'px ui-sans-serif, -apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", Roboto, "Inter", "Microsoft YaHei Light", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    var labelQueue = [];
    for (var j = 0; j < this.nodes.length; j++) {
      var n = this.nodes[j];
      var x = this.panX + n.x * sc, y = this.panY + n.y * sc;
      if (x < -pad || x > W + pad || y < -pad || y > H + pad) continue;
      var size = this.nodeSize(n) * nodeScale * sc * (this.nodeSizeMult || 1);
      var isRel = !hi || related[n.id];
      var isHiNode = n === hi;
      var fill = isHiNode ? cols.fillHighlight : cols.fill;
      var a = dim ? (isRel ? 1 : 0.2) : 1;
      if (isHiNode && cols.circle) {
        ctx.strokeStyle = rgba(cols.circle, cols.circle.a);
        ctx.lineWidth = Math.max(1, 1 / sc);
        ctx.beginPath(); ctx.arc(x, y, size + 3, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = rgba(fill, a * fill.a);
      ctx.beginPath(); ctx.arc(x, y, Math.max(1.5, size), 0, Math.PI * 2); ctx.fill();
      var ta = textAlpha * (dim ? (isRel ? 1 : 0.2) : 1);
      if (ta > 0.02 && (this.labelIds == null || this.labelIds[n.id])) {
        // Reference pushes the label down while a node is highlighted.
        labelQueue.push({ label: n.label, x: x, y: y + size + 4 * nodeScale + (isHiNode ? 15 : 0), a: ta });
      }
    }
    // Labels last, so a dot drawn later can never paint over the text.
    labelQueue.forEach(function (t) {
      ctx.fillStyle = rgba(cols.text, t.a * cols.text.a);
      ctx.fillText(t.label, t.x, t.y);
    });
  };
  GraphView.prototype.getHighlightNode = function () { return this.dragNode || this.hover; };
  GraphView.prototype.loop = function () {
    var self = this;
    if (self._raf != null) return;
    function frame() {
      self._raf = null;
      var busy = false;
      if (self.sim && (self.sim.running || self.dragNode)) { self.sim.step(); busy = true; }
      // pan inertia
      if (!self._panning && (Math.abs(self.panvX) > 0.1 || Math.abs(self.panvY) > 0.1)) {
        self.panX += self.panvX; self.panY += self.panvY;
        self.panvX *= 0.9; self.panvY *= 0.9; busy = true;
      } else { self.panvX = self.panvY = 0; }
      // smooth zoom
      if (Math.abs(self.scale - self.targetScale) > self.targetScale * 0.01) {
        var zx = self.zoomCenterX || (self.w * self.dpr / 2);
        var zy = self.zoomCenterY || (self.h * self.dpr / 2);
        var worldX = (zx - self.panX) / self.scale, worldY = (zy - self.panY) / self.scale;
        self.scale = self.scale * 0.85 + self.targetScale * 0.15;
        self.panX = zx - worldX * self.scale;
        self.panY = zy - worldY * self.scale;
        busy = true;
      }
      self.render();
      // Idle: no animation in flight -> stop the rAF loop entirely.
      if (busy) self._raf = requestAnimationFrame(frame);
    }
    self._raf = requestAnimationFrame(frame);
  };
  GraphView.prototype.destroy = function () {
    if (this._raf != null) cancelAnimationFrame(this._raf);
    this._raf = null;
    window.removeEventListener('resize', this._resizeHandler);
    var h = this._handlers || {}, c = this.canvas;
    if (h.down) c.removeEventListener('mousedown', h.down);
    if (h.move) window.removeEventListener('mousemove', h.move);
    if (h.up) window.removeEventListener('mouseup', h.up);
    if (h.leave) c.removeEventListener('mouseleave', h.leave);
    if (h.wheel) c.removeEventListener('wheel', h.wheel);
    if (h.keydown) window.removeEventListener('keydown', h.keydown);
    this._handlers = null;
    if (this.tip) this.tip.remove();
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
      if (exp) exp.addEventListener('click', function () { expand(gv, false); });
      if (glo) glo.addEventListener('click', function () { expand(gv, true); });
    });
  }
  function expand(gv, global) {
    var modal = document.createElement('div');
    modal.className = 'modal-container graph-modal';
    modal.innerHTML = '<div class="modal-bg"></div><div class="graph-view-container mod-expanded"><div class="graph-view" style="padding:0;overflow:hidden;position:relative"></div></div>';
    document.body.appendChild(modal);
    var host = $('.graph-view', modal);
    var big = new GraphView(host, { mode: global ? 'global' : 'local' });
    if (!global) {
      // Keep the captured world layout as a centred cluster in the much
      // larger modal (the reference does not stretch it edge to edge).
      big.nodeSizeMult = 0.7;
      var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      big.nodes.forEach(function (n) { minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x); minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y); });
      var span = Math.max(maxX - minX, maxY - minY, 1);
      var s = Math.min(1.6, Math.max(0.4, (big.h * big.dpr * 0.52) / span));
      big.scale = big.targetScale = s;
      big.panX = (big.w * big.dpr) / 2 - ((minX + maxX) / 2) * s;
      big.panY = (big.h * big.dpr) / 2 - ((minY + maxY) / 2) * s;
    }
    mounted.push(big);
    function close() {
      big.destroy();
      var i = mounted.indexOf(big);
      if (i >= 0) mounted.splice(i, 1);
      modal.remove();
      document.removeEventListener('keydown', esc);
    }
    function esc(e) { if (e.key === 'Escape') close(); }
    modal.querySelector('.modal-bg').addEventListener('click', function (e) { if (e.button === 0) close(); });
    document.addEventListener('keydown', esc);
  }

  window.__PB_GRAPH_SETPAGE__ = function () {
    mounted.forEach(function (g) {
      if (g.mode === 'local') g.setData('local', false);
      else if (g.wake) g.wake();
    });
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
