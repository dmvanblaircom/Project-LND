/* TeamOS - a depth chart on the field (David, 2026-12-11; proposal and
   review: docs/design/depth-field/README.md).

   A team's configuration names the structure each unit lines up in, as
   football the league already knows (leagues/college-football-formations.js),
   and, where its chart does not say who plays where, which of its chart
   spots fills which spot of that structure:

     TEAM_CONFIG.depthField = {
       offense: { formation: "spread-11", map: { x: "WR#3", z: "WR#1" } },
       defense: { formation: "4-2-5" } }

   Here the chart's unit (TeamOS.roster.depth: slots of label + ordinal,
   each with levels of players, "or" as more than one) meets the formation:

     TeamOS.depthField.unit(config, formations, depthUnit) -> null, or
       { formation, people: [{ spot, slot, starters, backups }] }
     TeamOS.depthField.cast(formation, slots, map) -> the people
     TeamOS.depthField.check(formation, slots, map) ->
       { ok, missing: [spot ids no chart spot fills],
              unplaced: [chart spots with a first team that no spot takes] }

   A unit is drawn only when the check passes: every spot of the formation
   has its player on the chart, and every first-team spot on the chart has
   a place on the field. A chart that adds a fullback, or drops the tight
   end, fails it and the view keeps its cards - a wrong picture is never
   drawn. Pure; names no team, fetches nothing. */

var TeamOS = TeamOS || {};

TeamOS.depthField = (function () {
  "use strict";

  function key(s) { return s.label + "#" + s.ordinal; }

  function cast(f, slots, map) {
    var by = {};
    (slots || []).forEach(function (s) { by[key(s)] = s; });
    return f.spots.map(function (sp) {
      var keys = map && map[sp.id] ? [map[sp.id]] : sp.fill;
      var slot = keys.map(function (k) { return by[k]; }).filter(Boolean)[0] || null;
      var lv = slot ? slot.levels || [] : [];
      return { spot: sp, slot: slot,
               starters: lv[0] ? lv[0].players : [],
               backups: lv.slice(1).map(function (l) { return { level: l.level, players: l.players }; }) };
    });
  }

  function check(f, slots, map) {
    var people = cast(f, slots, map), used = {};
    people.forEach(function (p) { if (p.slot) used[key(p.slot)] = true; });
    var missing = people.filter(function (p) { return !p.slot || !p.starters.length; }).map(function (p) { return p.spot.id; });
    // a chart spot the team's configuration leaves off the field (a second
    // tight end when the field shows 11 personnel) is not a misfit: it
    // keeps its card in the list beside the field
    var off = (map && map.offField) || [];
    var unplaced = (slots || []).filter(function (s) {
      return !used[key(s)] && off.indexOf(key(s)) < 0 && s.levels && s.levels[0] && s.levels[0].players.length;
    }).map(key);
    var twice = people.filter(function (p, i) { return p.slot && people.some(function (q, j) { return j < i && q.slot === p.slot; }); }).map(function (p) { return p.spot.id; });
    return { ok: !missing.length && !unplaced.length && !twice.length, missing: missing, unplaced: unplaced, twice: twice };
  }

  // One unit of the chart ("offense" / "defense"), as its configuration
  // places it, or null: no configuration, no such formation, the unit is
  // not on the chart, or the chart does not fit the formation.
  function unit(config, formations, u) {
    var c = config && config.depthField && u ? config.depthField[u.key] : null;
    var f = c && formations ? formations[c.formation] : null;
    if (!f || f.unit !== u.key) return null;
    var k = check(f, u.slots, c.map);
    if (!k.ok) return null;
    return { formation: f, id: c.formation, people: cast(f, u.slots, c.map) };
  }

  return { cast: cast, check: check, unit: unit };
})();
