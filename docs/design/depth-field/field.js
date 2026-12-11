/* The depth chart on a field (PROTOTYPE for review, 2026-12-11; see
   README.md here). Draws one unit of a team's depth chart in the formation
   its configuration names (leagues/college-football-formations.js). Names
   no team; reads the depth chart's own shape (decision 0019: units of
   slots, each slot levels of players, "or" as more than one player).

     DepthField.svg({ formation, slots, map, mode, width, team }) -> SVG
     DepthField.cast(formation, slots, map) -> [{ spot, slot, starters, backups }]

   The field is drawn to football: the line of scrimmage, every yard line,
   the college hashes; players are placed by their yards from the ball.
   Across the field, spots are pulled apart just enough that names do not
   collide - by a blend of true position and even spacing, never
   reordering anyone - and the field's marks are drawn through the same
   mapping, so the hashes stay where the players' hashes are. */
var DepthField = (function () {
  "use strict";
  var HALF = 160 / 6, HASH = 20 / 3;          // 26.67 yd middle to sideline; hashes 6.67 from the middle
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function last(n) {
    var w = String(n || "").replace(/\s+(Jr\.|Sr\.|II|III|IV)$/i, "").split(/\s+/);
    return w[w.length - 1] || "";
  }

  // which chart spot fills each formation spot
  function cast(f, slots, map) {
    var by = {};
    (slots || []).forEach(function (s) { by[s.label + "#" + s.ordinal] = s; });
    return f.spots.map(function (sp) {
      var keys = map && map[sp.id] ? [map[sp.id]] : sp.fill;
      var slot = keys.map(function (k) { return by[k]; }).filter(Boolean)[0] || null;
      var lv = slot ? slot.levels : [];
      return { spot: sp, slot: slot,
               starters: lv[0] ? lv[0].players : [],
               backups: lv.slice(1).map(function (l) { return l.players; }) };
    });
  }

  var SIZE = {
    // a phone sets names in the condensed display face, in capitals
    phone:   { r: 13.5, num: 13, name: 12, back: 0, tag: 8.5, vy: 24, pad: 6, gap: 4, cond: true },
    desktop: { r: 21, num: 19, name: 15,   back: 12, tag: 10, vy: 34, pad: 28, gap: 14 }
  };
  // a label's width: measured in the page's own fonts where there is a
  // page, else from the font's average advance
  var ctx2d = null;
  function wide(text, px, k, font) {
    try {
      if (!ctx2d && typeof document !== "undefined") ctx2d = document.createElement("canvas").getContext("2d");
      if (ctx2d) { ctx2d.font = font.replace("{px}", px + "px"); return ctx2d.measureText(String(text)).width * 1.04; }
    } catch (e) {}
    return String(text).length * px * (k || 0.56);
  }
  var FACE = { name: "700 {px} 'Instrument Sans',sans-serif", cond: "700 {px} 'Instrument Display',sans-serif", back: "500 {px} 'Instrument Sans',sans-serif" };

  function svg(o) {
    var f = o.formation, Z = SIZE[o.mode] || SIZE.desktop, W = o.width, team = o.team || {};
    var ballX = f.ball === "left-hash" ? -HASH : 0, off = f.unit === "offense";
    var people = cast(f, o.slots, o.map);
    people.forEach(function (p) {
      var s = p.starters;
      p.name = s.length ? last(s[0].name) : (o.placeholder ? "Starter" : "—");
      p.more = s.length > 1 ? s.length - 1 : 0;
      p.no = s.length ? s[0].no : (o.placeholder ? "" : "");
      p.backs = p.backups.slice(0, 1).map(function (g) { return g.map(function (x) { return last(x.name); }).join(" / "); });
      if (o.placeholder && !s.length) p.backs = ["Backup"];
      p.tag = p.slot ? p.slot.label : p.spot.tag;
      p.fx = ballX + p.spot.x;
      // on a phone the OR chip says there is more than one; the "+2" is for room to spare
      p.label = p.name + (p.more && o.mode !== "phone" ? " +" + p.more : "");
      var nm = p.label;
      p.w = Math.max(2 * Z.r, wide(Z.cond ? nm.toUpperCase() : nm, Z.name, Z.cond ? 0.5 : 0.62, Z.cond ? FACE.cond : FACE.name) + (Z.cond ? nm.length * 0.24 : 0),
                     Z.back ? wide(p.backs.join(" · "), Z.back, 0.56, FACE.back) : 0);
    });

    // ---- across: anchors are the distinct field positions players stand at
    var xs = people.map(function (p) { return p.fx; }).sort(function (a, b) { return a - b; });
    var anchors = [];
    xs.forEach(function (x) { if (!anchors.length || x - anchors[anchors.length - 1].x > 0.6) anchors.push({ x: x }); });
    people.forEach(function (p) {
      p.ai = anchors.indexOf(anchors.filter(function (q) { return Math.abs(q.x - p.fx) <= 0.6; })[0]);
      // names go away from the line of scrimmage's busy side: above the
      // offensive line and the whole defense, below the offense's backs
      p.up = off ? !!p.spot.line : true;
    });
    // rows: players close enough front to back that their markers could touch
    var ys = people.map(function (p) { return p.spot.y; }).sort(function (a, b) { return a - b; }), bands = [];
    ys.forEach(function (y) { if (!bands.length || y - bands[bands.length - 1].hi > 2.2) bands.push({ lo: y, hi: y }); else bands[bands.length - 1].hi = y; });
    function band(p) { for (var b = 0; b < bands.length; b++) if (p.spot.y >= bands[b].lo && p.spot.y <= bands[b].hi) return b; }
    // every pair of neighbours in a row needs room for both markers, and
    // for both names when their names sit on the same side and level. When
    // that will not fit, the names in a row alternate between two levels
    // (a printed depth chart's stagger), and only every other one must
    // clear its neighbour's name.
    function needsFor(tiered) {
      var out = [];
      bands.forEach(function (_, b) {
        var row = people.filter(function (p) { return band(p) === b; }).sort(function (u, v) { return u.fx - v.fx; });
        [true, false].forEach(function (side) {
          var same = row.filter(function (p) { return p.up === side; });
          same.forEach(function (p, k) { p.tier = tiered ? k % 2 : 0; });
        });
        row.forEach(function (p, k) {
          for (var j = k - 1; j >= 0 && j >= k - 3; j--) {
            var q = row[j];
            if (q.ai === p.ai) continue;
            var labels = q.up === p.up && q.tier === p.tier;
            if (j === k - 1) out.push({ a: q.ai, b: p.ai, need: labels ? (q.w + p.w) / 2 + Z.gap : 2 * Z.r + Z.gap });
            else if (labels) out.push({ a: q.ai, b: p.ai, need: (q.w + p.w) / 2 + Z.gap });
          }
        });
      });
      return out;
    }
    var needs = needsFor(false), tiered = false;
    // a receiver's split is the formation (the football review, 2026-12-11:
    // a Z twelve yards out drawn as close as a wingback reads as a wing):
    // any gap of four yards or more draws at least twice a line split, and
    // where a screen cannot hold that, the gap is drawn short with a break
    // and its true yardage, never silently squeezed
    var ratio = 2, broken = false;
    var n = anchors.length, x0 = anchors[0].x, x1 = anchors[n - 1].x;
    var edgeL = Math.max.apply(null, people.filter(function (p) { return p.ai === 0; }).map(function (p) { return p.w; })) / 2;
    var edgeR = Math.max.apply(null, people.filter(function (p) { return p.ai === n - 1; }).map(function (p) { return p.w; })) / 2;
    var avail = W - 2 * Z.pad - edgeL - edgeR;
    // segment lengths at a base rate of px per yard, each row's needs met;
    // the largest base rate whose total fits the width
    function segs(rate) {
      var sg = anchors.slice(1).map(function (a, k) { return (a.x - anchors[k].x) * rate; });
      needs.slice().sort(function (u, v) { return (u.b - u.a) - (v.b - v.a); }).forEach(function (c) {
        var have = 0, k;
        for (k = c.a; k < c.b; k++) have += sg[k];
        if (have >= c.need) return;
        var add = (c.need - have) / (c.b - c.a);
        for (k = c.a; k < c.b; k++) sg[k] += add;
      });
      // the five interior linemen keep even splits, as a real line does
      var ol = ["lt", "lg", "c", "rg", "rt"].map(function (id) { return people.filter(function (p) { return p.spot.id === id; })[0]; }).filter(Boolean);
      if (ol.length === 5) {
        var ks = [];
        for (var k2 = ol[0].ai; k2 < ol[4].ai; k2++) ks.push(k2);
        var widest = Math.max.apply(null, [1, 2, 3, 4].map(function (i) {
          var t = 0; for (var k3 = ol[i - 1].ai; k3 < ol[i].ai; k3++) t += sg[k3]; return t;
        }));
        [1, 2, 3, 4].forEach(function (i) {
          var span = [], t = 0;
          for (var k4 = ol[i - 1].ai; k4 < ol[i].ai; k4++) { span.push(k4); t += sg[k4]; }
          span.forEach(function (k5) { sg[k5] *= widest / t; });
        });
        for (var k6 = 0; k6 < sg.length; k6++) {
          if (k6 >= ol[0].ai && k6 < ol[4].ai) continue;
          if (anchors[k6 + 1].x - anchors[k6].x >= 4) sg[k6] = Math.max(sg[k6], ratio * widest);
        }
        sg.split = widest;
      }
      return sg;
    }
    function total(sg) { return sg.reduce(function (t, v) { return t + v; }, 0); }
    if (total(segs(0)) > avail) { tiered = true; needs = needsFor(true); }
    if (total(segs(0)) > avail) ratio = 1.6;
    if (total(segs(0)) > avail) { ratio = 1.3; broken = true; }
    // still too wide for the screen: the field grows and scrolls sideways,
    // and no name ever shrinks below its size
    if (total(segs(0)) > avail) { W += Math.ceil(total(segs(0)) - avail); avail = W - 2 * Z.pad - edgeL - edgeR; }
    var lr = 0, hr = avail / Math.max(1, x1 - x0), sg = segs(0);
    for (var it = 0; it < 30; it++) { var mr = (lr + hr) / 2, t = segs(mr); if (total(t) <= avail) { lr = mr; sg = t; } else hr = mr; }
    var used = total(sg), start = Z.pad + edgeL + (avail - used) / 2;
    anchors.forEach(function (a, k) { a.px = k ? anchors[k - 1].px + sg[k - 1] : start; });
    // beyond the outermost players the field runs on at the outer
    // segments' own rate, so a sideline is drawn only where it truly is
    function rateAt(k) { return sg[k] / Math.max(0.1, anchors[k + 1].x - anchors[k].x); }
    var rateL = n > 1 ? rateAt(0) : 1, rateR = n > 1 ? rateAt(n - 2) : 1;
    function X(fx) {
      if (fx <= anchors[0].x) return anchors[0].px - (anchors[0].x - fx) * rateL;
      for (var i2 = 1; i2 < n; i2++) if (fx <= anchors[i2].x) {
        var a = anchors[i2 - 1], b = anchors[i2];
        return a.px + (fx - a.x) / (b.x - a.x) * (b.px - a.px);
      }
      return anchors[n - 1].px + (fx - anchors[n - 1].x) * rateR;
    }
    people.forEach(function (p) { p.a = anchors[p.ai]; });

    // ---- depth: yards from the line of scrimmage, a marker never on another
    var stair = tiered ? (Z.name + Z.tag + 8 + (Z.back ? Z.back + 3 : 0)) / Z.vy : 0;   // the second level of names
    var top = (off ? 2.2 : 14.6) + stair, bottom = off ? -6.6 : -1.4;
    var labelH = Z.name + 4 + (Z.back ? Z.back + 3 : 0) + Z.tag + 4;
    var H = Math.round((top - bottom) * Z.vy + (off ? 0 : 0) + labelH * 0.6);
    function Y(y) { return (top - y) * Z.vy; }
    people.forEach(function (p) { p.cx = p.a.px; p.cy = Y(p.spot.y); });
    // under center: the quarterback right behind the center's marker
    people.slice().sort(function (u, v) { return v.spot.y - u.spot.y; }).forEach(function (p) {
      people.forEach(function (q) {
        // behind a teammate at the same spot across: clear his marker, and
        // his name when it hangs below him
        var room = 2 * Z.r + 4 + (q.up ? 0 : labelH + (q.tier || 0) * stair * Z.vy);
        if (p !== q && p.a === q.a && p.spot.y < q.spot.y && p.cy - q.cy < room) p.cy = q.cy + room;
      });
    });
    var losY = Y(0);
    H = Math.max(H, Math.ceil(Math.max.apply(null, people.map(function (p) { return p.cy + Z.r + (p.up ? 0 : labelH + (p.tier || 0) * stair * Z.vy) + 6; }))));

    // ---- the field
    var out = [], id = "f" + Math.round(Math.random() * 1e6);
    out.push('<svg class="df" viewBox="0 0 ' + W + " " + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(f.label + " depth chart on the field") + '">');
    out.push('<defs><linearGradient id="' + id + 'g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f7a3a"/><stop offset="1" stop-color="#25652f"/></linearGradient>' +
             '<radialGradient id="' + id + 'v" cx="50%" cy="45%" r="75%"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.38"/></radialGradient>' +
             '<pattern id="' + id + 't" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="#000" opacity="0"/><path d="M0 6L6 0" stroke="#fff" stroke-opacity="0.025"/></pattern></defs>');
    out.push('<rect width="' + W + '" height="' + H + '" fill="url(#' + id + 'g)"/>');
    // mowing stripes, five yards each
    for (var yd = Math.floor(bottom / 5) * 5; yd < top + 5; yd += 5) {
      var band = Math.floor(yd / 5);
      if (band % 2 === 0) out.push('<rect x="0" y="' + Y(yd + 5) + '" width="' + W + '" height="' + 5 * Z.vy + '" fill="#fff" opacity="0.035"/>');
    }
    out.push('<rect width="' + W + '" height="' + H + '" fill="url(#' + id + 't)"/>');
    var L = X(-HALF), R = X(HALF);
    // yard lines every five, short ticks every yard at the sidelines and hashes
    for (var y5 = Math.ceil(bottom); y5 <= Math.floor(top); y5++) {
      var py = Y(y5) + (off ? 0 : 0);
      if (y5 % 5 === 0) out.push('<line x1="' + Math.max(0, L) + '" x2="' + Math.min(W, R) + '" y1="' + py + '" y2="' + py + '" stroke="#fff" stroke-opacity="0.42" stroke-width="1.5"/>');
      [-HASH, HASH].forEach(function (h) { var hx = X(h); out.push('<line x1="' + (hx - 5) + '" x2="' + (hx + 5) + '" y1="' + py + '" y2="' + py + '" stroke="#fff" stroke-opacity="0.5" stroke-width="1.2"/>'); });
      [L + 2, R - 12].forEach(function (sx) { if (sx > 0 && sx < W - 6) out.push('<line x1="' + sx + '" x2="' + (sx + 10) + '" y1="' + py + '" y2="' + py + '" stroke="#fff" stroke-opacity="0.45" stroke-width="1.2"/>'); });
    }
    if (L > 0) out.push('<rect x="0" y="0" width="' + L + '" height="' + H + '" fill="#0b1f12" opacity="0.55"/><line x1="' + L + '" x2="' + L + '" y1="0" y2="' + H + '" stroke="#fff" stroke-width="3"/>');
    if (R < W) out.push('<rect x="' + R + '" y="0" width="' + (W - R) + '" height="' + H + '" fill="#0b1f12" opacity="0.55"/><line x1="' + R + '" x2="' + R + '" y1="0" y2="' + H + '" stroke="#fff" stroke-width="3"/>');
    // a split drawn shorter than it is: a break across the field, and the yards
    if (broken && sg.split) sg.forEach(function (len, k) {
      var yds = anchors[k + 1].x - anchors[k].x;
      if (yds < 4 || len >= 2 * sg.split) return;
      var mx = (anchors[k].px + anchors[k + 1].px) / 2;
      [-3, 3].forEach(function (d) { out.push('<line x1="' + (mx + d - 3) + '" x2="' + (mx + d + 3) + '" y1="' + (Y(0) + 7) + '" y2="' + (Y(0) - 7) + '" stroke="#fff" stroke-width="2"/>'); });
      out.push('<text x="' + mx + '" y="' + (Y(0) - 10) + '" text-anchor="middle" class="df-yd" font-size="' + Z.tag + '">' + Math.round(yds) + " YD</text>");
    });
    // the line of scrimmage and the ball
    out.push('<line x1="0" x2="' + W + '" y1="' + losY + '" y2="' + losY + '" stroke="#4aa3ff" stroke-width="2.5" stroke-opacity="0.95"/>');
    var bx = X(ballX);
    out.push('<ellipse cx="' + bx + '" cy="' + losY + '" rx="' + (Z.r * 0.42) + '" ry="' + (Z.r * 0.27) + '" fill="#8a4b22" stroke="#fff" stroke-width="1"/>');
    out.push('<rect width="' + W + '" height="' + H + '" fill="url(#' + id + 'v)"/>');

    // ---- the players
    var labelsUp = function (p) { return p.up; };
    people.forEach(function (p, i) {
      var c = p.cx, y = p.cy, r = Z.r, starter = p.starters.length || o.placeholder;
      out.push('<g class="df-p" data-spot="' + esc(p.spot.id) + '" tabindex="0">');
      out.push('<circle cx="' + c + '" cy="' + (y + 2) + '" r="' + r + '" fill="#000" opacity="0.35"/>');
      out.push('<circle cx="' + c + '" cy="' + y + '" r="' + r + '" fill="' + (team.surface || "#0C2340") + '" stroke="' + (starter ? "#fff" : "#9aa") + '" stroke-width="' + (o.mode === "phone" ? 2 : 2.5) + '"/>');
      out.push('<circle cx="' + c + '" cy="' + y + '" r="' + (r - 3.5) + '" fill="none" stroke="' + (team.accent || "#C99700") + '" stroke-width="1.2" stroke-opacity="0.85"/>');
      out.push('<text x="' + c + '" y="' + (y + Z.num * 0.36) + '" text-anchor="middle" class="df-no" font-size="' + Z.num + '">' + esc(p.no || "") + "</text>");
      // the OR chip on the side away from the name
      if (p.more) {
        var cw = Z.tag * 3, ch = Z.tag + 5, cyc = p.up ? y + r + 2 : y - r - ch - 2;
        out.push('<g><rect x="' + (c - cw / 2) + '" y="' + cyc + '" width="' + cw + '" height="' + ch + '" rx="' + (ch / 2) + '" fill="' + (team.accent || "#C99700") + '"/>' +
                 '<text x="' + c + '" y="' + (cyc + Z.tag + 1.5) + '" text-anchor="middle" class="df-or" font-size="' + Z.tag + '">OR</text></g>');
      }
      // label: name, backups (desktop), the position
      var lines = [{ t: Z.cond ? p.label.toUpperCase() : p.label, k: Z.cond ? "df-name df-cond" : "df-name", s: Z.name }];
      if (Z.back && p.backs.length) lines.push({ t: p.backs.join(" · "), k: "df-back", s: Z.back });
      lines.push({ t: p.tag, k: "df-tag", s: Z.tag });
      var up = labelsUp(p), lift = (p.tier || 0) * (Z.name + Z.tag + 8 + (Z.back && p.backs.length ? Z.back + 3 : 0)), cur = up ? y - r - 6 - lift : y + r + 5 + lift;
      if (lift) out.push('<line x1="' + c + '" x2="' + c + '" y1="' + (up ? y - r - 2 : y + r + 2) + '" y2="' + (up ? y - r - 2 - lift + 4 : y + r + 2 + lift - 4) + '" stroke="#fff" stroke-opacity="0.45" stroke-width="1"/>');
      if (up) lines.reverse();
      lines.forEach(function (ln) {
        var ty = up ? cur : cur + ln.s * 0.9;
        out.push('<text x="' + c + '" y="' + ty + '" text-anchor="middle" class="' + ln.k + '" font-size="' + ln.s + '">' + esc(ln.t) + "</text>");
        cur = up ? cur - ln.s - 3 : cur + ln.s + 3;
      });
      out.push("</g>");
    });
    out.push("</svg>");
    return out.join("");
  }

  return { svg: svg, cast: cast };
})();
if (typeof module !== "undefined") module.exports = DepthField;
