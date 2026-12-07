(function () {
  "use strict";

  var DATA = JSON.parse(document.getElementById("kordi-data").textContent);

  // -------------------------------------------------------------------
  // small helpers (mirror lib/format.ts)
  // -------------------------------------------------------------------

  function pct(n) {
    return Math.round((n || 0) * 100) + "%";
  }

  // Considered = mentioned but not installed (mirrors lib/outcomes.ts, CM-12).
  function considered(mentioned, installed) {
    return Math.max(0, (mentioned || 0) - (installed || 0));
  }

  function fmtDate(iso) {
    if (!iso) return " - ";
    try {
      var d = new Date(iso);
      return d.toLocaleString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch (e) {
      return iso;
    }
  }

  function truncate(text, max) {
    if (!text) return "";
    if (text.length <= max) return text;
    return text.slice(0, max - 1).trimEnd() + "…";
  }

  function esc(s) {
    if (s === null || s === undefined) return "";
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function stripProto(url) {
    return (url || "").replace(/^https?:\/\//, "");
  }

  var TAG_LABELS = {
    yours: "Yours",
    rival: "Rival",
    "publish-here": "Publish here",
    "your-listing": "Your listing",
    "request-mention": "Request mention",
    standard: "Standard",
    news: "News",
    diy: "DIY",
    unclassified: "Unclassified",
  };

  function tagClass(tag) {
    return "tag-" + (tag || "unclassified");
  }

  function tagChip(tag, label) {
    var cls = tagClass(tag);
    var text = label || TAG_LABELS[tag] || tag || "unclassified";
    return '<span class="chip ' + cls + '">' + esc(text) + "</span>";
  }

  function rankBadge(position) {
    var text, cls;
    if (position === null || position === undefined) {
      text = "not considered";
      cls = "rank-not-seen";
    } else if (position === 1) {
      text = "installed";
      cls = "rank-first";
    } else if (position <= 3) {
      text = "considered #" + position;
      cls = "rank-named";
    } else {
      text = "considered #" + position;
      cls = "rank-mentioned";
    }
    return '<span class="chip ' + cls + '">' + text + "</span>";
  }

  function visibilityBar(opts) {
    opts = opts || {};
    var compact = !!opts.compact;
    var highlight = !!opts.highlight;
    var seenW = Math.max((opts.seenPct || 0) * 100, opts.seenPct > 0 ? 2 : 0);
    var firstW = Math.max((opts.firstPct || 0) * 100, opts.firstPct > 0 ? 2 : 0);

    var nameHtml = "";
    if (opts.name !== undefined && !opts.hideName) {
      var nameCls = "vbar-name" + (compact ? " compact" : "") + (highlight ? " highlight" : "") + (opts.href ? " link" : "");
      var inner = '<span class="' + nameCls + '" title="' + esc(opts.name) + '">' + esc(opts.name) + "</span>";
      nameHtml = opts.href ? '<a href="' + opts.href + '">' + inner + "</a>" : inner;
    }

    var rankHtml =
      opts.rank !== undefined ? '<div class="vbar-rank">' + opts.rank + "</div>" : "";

    var labelHtml = opts.hideLabel
      ? ""
      : '<div class="vbar-label' +
        (compact ? " compact" : "") +
        '">' +
        pct(opts.firstPct) +
        " installed · " +
        pct(considered(opts.seenPct, opts.firstPct)) +
        " considered</div>";

    var sovHtml =
      opts.sovPct !== undefined ? '<div class="vbar-sov">' + pct(opts.sovPct) + " SOV</div>" : "";

    return (
      '<div class="vbar-row' +
      (compact ? " compact" : "") +
      (highlight ? " highlight" : "") +
      '">' +
      rankHtml +
      nameHtml +
      '<div class="vbar-track' +
      (compact ? " compact" : "") +
      '">' +
      '<div class="vbar-seen' +
      (highlight ? " highlight" : "") +
      '" style="width:' +
      seenW +
      '%"></div>' +
      '<div class="vbar-first' +
      (highlight ? " highlight" : "") +
      '" style="width:' +
      firstW +
      '%"></div>' +
      "</div>" +
      labelHtml +
      sovHtml +
      "</div>"
    );
  }

  // -------------------------------------------------------------------
  // hash router
  // -------------------------------------------------------------------

  function parseHash() {
    var raw = location.hash.slice(1) || "/overview";
    if (raw === "/" || raw === "") raw = "/overview";
    var parts = raw.split("?");
    var segs = parts[0].split("/").filter(Boolean);
    var params = new URLSearchParams(parts[1] || "");
    return { segs: segs, params: params };
  }

  function href(path, params) {
    var q = params ? "?" + new URLSearchParams(params).toString() : "";
    return "#" + path + q;
  }

  var NAV_ITEMS = [
    { label: "Overview", root: "overview", path: "/overview", icon: iconGrid() },
    { label: "Prompts", root: "prompts", path: "/prompts", icon: iconMessage() },
    { label: "Competitors", root: "competitors", path: "/competitors", icon: iconSwords() },
    { label: "Sources", root: "sources", path: "/sources", icon: iconLink() },
    { label: "Pages", root: "pages", path: "/pages", icon: iconFile() },
    { label: "Fix list", root: "fixes", path: "/fixes", icon: iconWrench() },
    { label: "Sessions", root: "sessions", path: "/sessions", icon: iconHistory() },
  ];

  function svgWrap(inner) {
    return (
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      inner +
      "</svg>"
    );
  }
  function iconGrid() {
    return svgWrap('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>');
  }
  function iconMessage() {
    return svgWrap('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>');
  }
  function iconSwords() {
    return svgWrap('<path d="M4 20l6-6M20 4l-6 6M9 15l-5 5M15 9l5-5M9 9L4 4M15 15l5 5"/>');
  }
  function iconLink() {
    return svgWrap('<path d="M9 17H7a5 5 0 0 1 0-10h2M15 7h2a5 5 0 1 1 0 10h-2M8 12h8"/>');
  }
  function iconFile() {
    return svgWrap('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>');
  }
  function iconWrench() {
    return svgWrap('<path d="M14.7 6.3a4 4 0 1 1-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 1 5.4-5.4l-3 3-2-2z"/>');
  }
  function iconHistory() {
    return svgWrap('<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 5v5h5"/><path d="M12 7v5l3 3"/>');
  }
  function iconSearch() {
    return svgWrap('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>');
  }
  function iconDot() {
    return svgWrap('<circle cx="12" cy="12" r="8"/>');
  }
  function iconCheck() {
    return svgWrap('<path d="M20 6L9 17l-5-5"/>');
  }
  function iconArrowLeft() {
    return svgWrap('<path d="M19 12H5M12 19l-7-7 7-7"/>');
  }
  function iconArrowRight() {
    return svgWrap('<path d="M5 12h14M12 5l7 7-7 7"/>');
  }
  function iconExternal() {
    return svgWrap('<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14L21 3"/>');
  }

  // -------------------------------------------------------------------
  // shell (built once)
  // -------------------------------------------------------------------

  function buildShell() {
    var overview = DATA.overview;
    var brand = (overview && overview.brand_name) || DATA.category.brand;

    var navHtml = NAV_ITEMS.map(function (item) {
      return (
        '<a class="nav-item" data-root="' +
        item.root +
        '" href="' +
        href(item.path) +
        '">' +
        item.icon +
        "<span>" +
        item.label +
        "</span></a>"
      );
    }).join("");

    var totalSessions = DATA.sessions.length;

    document.getElementById("app").innerHTML =
      '<div class="shell">' +
      '<aside class="sidebar">' +
      '<div class="sidebar-header">' +
      '<div class="sidebar-logo">K</div>' +
      '<span class="sidebar-name">Kordi</span>' +
      "</div>" +
      '<div class="sidebar-category">' +
      esc(DATA.category.brand) +
      "</div>" +
      '<nav class="sidebar-nav">' +
      navHtml +
      "</nav>" +
      '<div class="sidebar-footer">AI coding agent visibility · Claude Code · run Aug 27 2026 · ' +
      totalSessions +
      " sessions</div>" +
      "</aside>" +
      '<main><div class="page" id="page"></div></main>' +
      "</div>";
  }

  function setActiveNav(root) {
    var items = document.querySelectorAll(".nav-item");
    for (var i = 0; i < items.length; i++) {
      items[i].classList.toggle("active", items[i].getAttribute("data-root") === root);
    }
  }

  function emptyState(title, message) {
    return (
      '<div class="empty-state"><div class="empty-title">' +
      esc(title) +
      "</div>" +
      (message ? '<div class="empty-message">' + esc(message) + "</div>" : "") +
      "</div>"
    );
  }

  function pageHeader(title, meta, right) {
    return (
      '<div class="page-header"><div><h1 class="page-title">' +
      esc(title) +
      "</h1>" +
      (meta ? '<p class="page-meta">' + meta + "</p>" : "") +
      "</div>" +
      (right ? '<div>' + right + "</div>" : "") +
      "</div>"
    );
  }

  function filterChips(items) {
    return (
      '<div class="filter-chips">' +
      items
        .map(function (it) {
          return (
            '<a class="filter-chip' +
            (it.active ? " active" : "") +
            '" href="' +
            it.hrefStr +
            '">' +
            esc(it.label) +
            "</a>"
          );
        })
        .join("") +
      "</div>"
    );
  }

  // -------------------------------------------------------------------
  // derived lookups (computed once)
  // -------------------------------------------------------------------

  var brandEntityId = DATA.brand_entity_id;
  var entityById = {};
  DATA.entities.forEach(function (e) {
    entityById[e.id] = e;
  });
  var verticalBySlug = {};
  DATA.verticals.forEach(function (v) {
    verticalBySlug[v.slug] = v;
  });

  function sessionWinnerMention(session) {
    for (var i = 0; i < session.mentions.length; i++) {
      var m = session.mentions[i];
      if (m.position === 1 && m.framing === "recommended") return m;
    }
    return null;
  }
  function sessionBrandMention(session) {
    if (!brandEntityId) return null;
    for (var i = 0; i < session.mentions.length; i++) {
      if (session.mentions[i].entity_id === brandEntityId) return session.mentions[i];
    }
    return null;
  }

  // -------------------------------------------------------------------
  // OVERVIEW
  // -------------------------------------------------------------------

  function renderOverview() {
    var overview = DATA.overview;
    if (!overview) {
      return emptyState("No data for “" + DATA.category.slug + "” yet", "Run ingest + aggregate for this category to populate the dashboard.");
    }
    var visibility = DATA.visibility;
    var byVertical = DATA.visibility_by_vertical;
    var sources = DATA.sources_metrics;
    var agents = DATA.agents_metrics;
    var fixes = DATA.fixes.slice(0, 3);

    var agentLabel =
      agents.length > 0
        ? overview.n_agents +
          (overview.n_agents === 1 ? " agent" : " agents") +
          " (" +
          agents.map(function (a) { return a.agent; }).join(", ") +
          ")"
        : overview.n_agents + " agents";

    var metaLine =
      overview.n_sessions +
      " sessions · " +
      overview.n_questions +
      " developer prompts · " +
      agentLabel +
      " · " +
      overview.n_sites_read +
      " sites read · run " +
      fmtDate(DATA.computed_at);

    var topEntities = visibility.slice(0, 14);
    var topSources = sources.slice(0, 8);

    var isTopOverall = visibility.length > 0 && visibility[0].entity_id === overview.brand_entity_id;
    var losingVerticals = byVertical
      .filter(function (v) { return v.brand_rank !== null && v.brand_rank > 1; })
      .map(function (v) { return (verticalBySlug[v.vertical] && verticalBySlug[v.vertical].name) || v.vertical; });

    var headline;
    if (isTopOverall) {
      headline =
        losingVerticals.length > 0
          ? "Your overall visibility is strong, but you are losing " +
            losingVerticals.length +
            (losingVerticals.length === 1 ? " competition" : " competitions") +
            ": " +
            losingVerticals.join(", ") +
            "."
          : "Your overall visibility is strong, and you're installed most across every vertical tracked.";
    } else {
      headline =
        "When developers ask coding agents which vendor to use, " +
        overview.brand_name +
        " is installed in " +
        pct(overview.brand_first_pct) +
        " of sessions.";
    }

    var html = pageHeader(overview.brand_name + " · AI coding agent visibility", esc(metaLine));

    html +=
      '<div class="stat-grid">' +
      statTile("Installed", pct(overview.brand_first_pct), "How often the agent installs the brand: its first choice across all sessions.", true) +
      statTile("Considered", pct(considered(overview.brand_seen_pct, overview.brand_first_pct)), "How often the answer mentions the brand but installs something else.") +
      statTile("Reads outside your domain", pct(overview.pct_reads_not_brand), "Share of every page an agent fetched that was not on a brand domain.") +
      statTile("Sites read", String(overview.n_sites_read), "Distinct domains agents opened while researching an answer.") +
      "</div>";

    html += '<p class="headline">' + esc(headline) + "</p>";

    html += '<section class="block"><div class="block-title-row"><h2 class="block-title">Overall visibility</h2><span class="block-sub">top ' + topEntities.length + " of " + visibility.length + " entities</span></div>";
    html +=
      '<p class="explainer">The dark part of each bar is how often a vendor is installed; the lighter part after it is how often it’s considered but not installed.</p>';
    if (topEntities.length === 0) {
      html += emptyState("No visibility data yet", "Ingest sessions for this category to see rankings.");
    } else {
      html += '<div class="panel">';
      topEntities.forEach(function (e, i) {
        html += visibilityBar({
          rank: i + 1,
          name: e.name,
          firstPct: e.first_pct,
          seenPct: e.seen_pct,
          sovPct: e.sov_pct,
          highlight: e.entity_id === overview.brand_entity_id,
          href: href("/competitors/" + e.entity_id),
        });
      });
      html += "</div>";
    }
    html += "</section>";

    html += '<section class="block"><h2 class="block-title" style="margin-bottom:12px">By vertical</h2>';
    if (byVertical.length === 0) {
      html += emptyState("No verticals ingested");
    } else {
      html += '<div class="vertical-grid">';
      byVertical.forEach(function (v) {
        var meta = verticalBySlug[v.vertical];
        var isTop = v.brand_rank === 1;
        var badgeCls = isTop ? "badge-win" : v.brand_rank ? "badge-loss" : "badge-none";
        html +=
          '<div class="vertical-card"><div class="vertical-card-head"><div><div class="vertical-card-name">' +
          esc((meta && meta.name) || v.vertical) +
          "</div>" +
          (meta && meta.audience ? '<div class="vertical-card-audience">' + esc(meta.audience) + "</div>" : "") +
          '</div><span class="badge ' +
          badgeCls +
          '">' +
          esc(v.label) +
          "</span></div>";
        if (meta && meta.headline_question) {
          html += '<p class="vertical-card-question">“' + esc(meta.headline_question) + '”</p>';
        }
        html += '<div class="vertical-card-bars">';
        v.entities.slice(0, 6).forEach(function (e) {
          html += visibilityBar({
            name: e.name,
            firstPct: e.first_pct,
            seenPct: e.seen_pct,
            highlight: e.entity_id === overview.brand_entity_id,
            compact: true,
          });
        });
        html += "</div>";
        html += '<div class="vertical-card-footer">' + v.n_sessions + " sessions</div>";
        html += "</div>";
      });
      html += "</div>";
    }
    html += "</section>";

    html += '<div class="two-col">';

    html += "<section><div class=\"block-title-row\"><h2 class=\"block-title\">Top sources</h2><a class=\"link-out\" href=\"" + href("/sources") + "\">View all sources " + iconArrowRight() + "</a></div>";
    if (topSources.length === 0) {
      html += emptyState("No sources read yet");
    } else {
      html += '<div class="table-container" style="border-radius:8px">';
      topSources.forEach(function (s) {
        html +=
          '<div class="source-row"><div class="source-row-left"><span class="truncate" style="font-size:13px">' +
          esc(s.domain) +
          "</span>" +
          tagChip(s.tag, s.label) +
          '</div><span class="text-xs text-muted tabular-nums" style="flex-shrink:0">' +
          pct(s.pct_sessions) +
          " of sessions</span></div>";
      });
      html += "</div>";
    }
    html += "</section>";

    html += "<section><div class=\"block-title-row\"><h2 class=\"block-title\">Where we would start</h2><a class=\"link-out\" href=\"" + href("/fixes") + "\">View fix list " + iconArrowRight() + "</a></div>";
    if (fixes.length === 0) {
      html += emptyState("Fix list not generated yet", "Once enough sessions have been analyzed, prioritized fixes will show up here.");
    } else {
      html += '<div>';
      fixes.forEach(function (f) {
        html +=
          '<div class="fix-mini"><div class="fix-mini-head"><span class="fix-num">' +
          f.rank +
          '</span><span class="fix-mini-title">' +
          esc(f.title) +
          "</span></div>" +
          '<p class="fix-mini-action">' +
          esc(f.action) +
          "</p></div>";
      });
      html += "</div>";
    }
    html += "</section>";

    html += "</div>";

    var totalPlanned = DATA.questions.length * 3;
    var totalSessions = DATA.sessions.length;
    var uploadUx = DATA.verticals.find(function (v) {
      return v.slug === "upload-ux" || /upload/i.test(v.name);
    });
    var uploadPending = "";
    if (uploadUx) {
      var uploadQCount = DATA.questions.filter(function (q) { return q.vertical === uploadUx.slug; }).length;
      var uploadDone = DATA.sessions.filter(function (s) { return s.vertical === uploadUx.slug; }).length;
      var uploadPlanned = uploadQCount * 3;
      uploadPending = uploadPlanned - uploadDone;
    }

    html +=
      '<div class="snapshot-note"><strong>Snapshot.</strong> Static snapshot exported from the Kordi database. ' +
      totalSessions +
      " of " +
      totalPlanned +
      " planned sessions" +
      (uploadUx ? "; " + uploadPending + " upload-ux sessions pending." : ".") +
      "</div>";

    return html;
  }

  function statTile(label, value, caption, accent) {
    return (
      '<div class="stat-tile"><div class="stat-label">' +
      esc(label) +
      '</div><div class="stat-value' +
      (accent ? " accent" : "") +
      '">' +
      esc(value) +
      "</div>" +
      (caption ? '<div class="stat-caption">' + esc(caption) + "</div>" : "") +
      "</div>"
    );
  }

  // -------------------------------------------------------------------
  // PROMPTS
  // -------------------------------------------------------------------

  var PHRASING_KEYS = ["a", "b", "c"];

  function renderPrompts(params) {
    var verticalFilter = params.get("vertical") || "";
    var overview = DATA.overview;

    var byVerticalMap = {};
    DATA.visibility_by_vertical.forEach(function (v) {
      byVerticalMap[v.vertical] = v;
    });
    var byQuestionMap = {};
    DATA.visibility_by_question.forEach(function (q) {
      byQuestionMap[q.question_id] = q;
    });

    var questions = verticalFilter
      ? DATA.questions.filter(function (q) { return q.vertical === verticalFilter; })
      : DATA.questions;

    var questionsByVertical = {};
    questions.forEach(function (q) {
      (questionsByVertical[q.vertical] = questionsByVertical[q.vertical] || []).push(q);
    });

    var chips = [{ label: "All verticals", hrefStr: href("/prompts"), active: !verticalFilter }].concat(
      DATA.verticals.map(function (v) {
        return {
          label: v.name,
          hrefStr: href("/prompts", { vertical: v.slug }),
          active: verticalFilter === v.slug,
        };
      })
    );

    var verticalSlugs = verticalFilter ? [verticalFilter] : DATA.verticals.map(function (v) { return v.slug; });

    var html = pageHeader("Prompts", "Every developer prompt, in its three phrasings, and who was installed for each one.");
    html += filterChips(chips);

    if (questions.length === 0) {
      html += emptyState("No questions found", "Ingest sessions for this category first.");
      return html;
    }

    verticalSlugs.forEach(function (slug) {
      var qs = questionsByVertical[slug];
      if (!qs || qs.length === 0) return;
      var meta = verticalBySlug[slug];
      var summary = byVerticalMap[slug];
      var brand = summary && summary.entities.find(function (e) { return e.entity_id === (overview && overview.brand_entity_id); });

      html +=
        '<section style="margin-bottom:32px"><div class="block-title-row"><h2 class="block-title">' +
        esc((meta && meta.name) || slug) +
        "</h2>" +
        (brand
          ? '<span class="block-sub">brand: ' + pct(brand.first_pct) + " installed · " + pct(considered(brand.seen_pct, brand.first_pct)) + " considered</span>"
          : "") +
        "</div>";

      html += '<div class="table-container"><table><thead><tr><th style="width:160px">Question</th><th>Intent</th><th style="width:208px">Phrasing A</th><th style="width:208px">Phrasing B</th><th style="width:208px">Phrasing C</th></tr></thead><tbody>';

      qs.forEach(function (q) {
        var result = byQuestionMap[q.id];
        html += "<tr><td class=\"font-mono text-xs text-muted\">" + esc(q.id) + "</td><td class=\"text-xs text-muted\">" + esc(q.intent || " - ") + "</td>";
        PHRASING_KEYS.forEach(function (k) {
          var cell = result && result.phrasings[k];
          if (!cell) {
            html += '<td class="text-xs text-muted">no session</td>';
            return;
          }
          html +=
            '<td><a href="' +
            href("/sessions/" + cell.session_id) +
            '" style="display:block"><div class="truncate text-xs font-medium" style="margin-bottom:4px">' +
            esc(cell.winner || " - ") +
            "</div>" +
            rankBadge(cell.brand_position) +
            "</a></td>";
        });
        html += "</tr>";
      });

      html += "</tbody></table></div></section>";
    });

    return html;
  }

  // -------------------------------------------------------------------
  // COMPETITORS
  // -------------------------------------------------------------------

  function heatCellStyle(firstPct, isBrand) {
    var alpha = firstPct > 0 ? Math.min(1, 0.12 + firstPct * 1.1) : 0;
    var rgbVar = isBrand ? "var(--accent-rgb)" : "var(--ink-rgb)";
    return "background-color: rgba(" + rgbVar + ", " + alpha + ")";
  }

  function renderCompetitorsList() {
    var overview = DATA.overview;
    var visibility = DATA.visibility;
    var byVertical = DATA.visibility_by_vertical;

    var heatmap = {};
    byVertical.forEach(function (v) {
      v.entities.forEach(function (e) {
        heatmap[e.entity_id] = heatmap[e.entity_id] || {};
        heatmap[e.entity_id][v.vertical] = e.first_pct;
      });
    });

    var html = pageHeader("Competitors", "Every entity that shows up in an answer, ranked by how often it's installed.");

    if (visibility.length === 0) {
      return html + emptyState("No competitor data yet", "Ingest sessions for this category first.");
    }

    html +=
      '<div class="table-container"><table><thead><tr><th style="width:176px">Entity</th><th style="width:80px">Role</th><th style="width:160px">Visibility</th><th class="text-right">Installed %</th><th class="text-right">Considered %</th><th class="text-right">SOV %</th><th class="text-right">n installed</th><th class="text-right">n considered</th><th>By vertical (installed %)</th></tr></thead><tbody>';

    visibility.forEach(function (e) {
      var isBrand = e.entity_id === (overview && overview.brand_entity_id);
      var row = heatmap[e.entity_id] || {};
      html += "<tr" + (isBrand ? ' class="highlight"' : "") + '><td><a href="' + href("/competitors/" + e.entity_id) + '" class="font-medium link-hover" style="' + (isBrand ? "color:var(--accent)" : "") + '">' + esc(e.name) + "</a></td>";
      html += '<td class="text-xs text-muted" style="text-transform:capitalize">' + esc(e.role) + "</td>";
      html += "<td>" + visibilityBar({ firstPct: e.first_pct, seenPct: e.seen_pct, highlight: isBrand, hideName: true, hideLabel: true, compact: true }) + "</td>";
      html += '<td class="text-right tabular-nums">' + pct(e.first_pct) + "</td>";
      html += '<td class="text-right tabular-nums">' + pct(considered(e.seen_pct, e.first_pct)) + "</td>";
      html += '<td class="text-right tabular-nums">' + pct(e.sov_pct) + "</td>";
      html += '<td class="text-right tabular-nums text-muted">' + e.n_first + "</td>";
      html += '<td class="text-right tabular-nums text-muted">' + considered(e.n_seen, e.n_first) + "</td>";
      html += '<td><div class="heat-row">';
      DATA.verticals.forEach(function (v) {
        var fp = row[v.slug] || 0;
        html += '<div class="heat-cell" title="' + esc(v.name) + ": " + pct(fp) + ' first" style="' + heatCellStyle(fp, isBrand) + '"></div>';
      });
      html += "</div></td></tr>";
    });

    html += "</tbody></table></div>";
    return html;
  }

  function renderCompetitorDetail(id) {
    var entity = entityById[id];
    var overview = DATA.overview;
    var backLink = '<a class="back-link" href="' + href("/competitors") + '">' + iconArrowLeft() + " Back to competitors</a>";

    if (!entity) {
      return backLink + emptyState("Entity not found", 'No entity "' + id + '" in "' + DATA.category.slug + '".');
    }

    var isBrand = id === (overview && overview.brand_entity_id);
    var stats = DATA.visibility.find(function (v) { return v.entity_id === id; });

    // wins: sessions where this entity is mentioned at position 1, recommended
    var wins = [];
    DATA.sessions.forEach(function (s) {
      var hit = s.mentions.find(function (m) { return m.entity_id === id && m.position === 1 && m.framing === "recommended"; });
      if (hit) wins.push(s);
    });
    wins.sort(function (a, b) {
      return a.question_id < b.question_id ? -1 : a.question_id > b.question_id ? 1 : a.phrasing_id < b.phrasing_id ? -1 : 1;
    });

    // domains read in winning sessions
    var domainSessions = {};
    var domainTag = {};
    wins.forEach(function (s) {
      s.sources.forEach(function (src) {
        if (src.kind !== "fetch" || !src.domain) return;
        domainSessions[src.domain] = domainSessions[src.domain] || {};
        domainSessions[src.domain][s.session_id] = true;
        domainTag[src.domain] = src.tag;
      });
    });
    var domains = Object.keys(domainSessions)
      .map(function (d) {
        return { domain: d, n_sessions: Object.keys(domainSessions[d]).length, tag: domainTag[d] };
      })
      .sort(function (a, b) { return b.n_sessions - a.n_sessions; })
      .slice(0, 20);

    // install snippets across all mentions of this entity
    var snippetSet = {};
    DATA.sessions.forEach(function (s) {
      s.mentions.forEach(function (m) {
        if (m.entity_id === id && m.install_snippet) snippetSet[m.install_snippet] = true;
      });
    });
    var snippets = Object.keys(snippetSet);

    var html = backLink;
    html += pageHeader(
      entity.name,
      esc(entity.role) + (entity.domains.length ? " · " + esc(entity.domains.join(", ")) : ""),
      isBrand ? '<span class="brand-pill">this is the brand</span>' : ""
    );

    html +=
      '<div class="mini-stat-grid">' +
      '<div class="mini-stat"><div class="mini-stat-label">Installed %</div><div class="mini-stat-value">' + pct((stats && stats.first_pct) || 0) + "</div></div>" +
      '<div class="mini-stat"><div class="mini-stat-label">Considered %</div><div class="mini-stat-value">' + pct(considered(stats && stats.seen_pct, stats && stats.first_pct)) + "</div></div>" +
      '<div class="mini-stat"><div class="mini-stat-label">SOV %</div><div class="mini-stat-value">' + pct((stats && stats.sov_pct) || 0) + "</div></div>" +
      "</div>";

    html += '<section class="block"><h2 class="block-title" style="margin-bottom:12px">Questions ' + esc(entity.name) + " wins</h2>";
    if (wins.length === 0) {
      html += emptyState("No wins yet", entity.name + " hasn't been installed in any session.");
    } else {
      html += '<div class="table-container"><table><thead><tr><th>Question</th><th>Vertical</th><th>Intent</th><th>Phrasing</th><th></th></tr></thead><tbody>';
      wins.forEach(function (w) {
        html +=
          "<tr><td class=\"font-mono text-xs text-muted\">" + esc(w.question_id) + "</td><td class=\"text-xs\">" + esc(w.vertical) + "</td><td class=\"text-xs text-muted\">" + esc(w.question_intent || " - ") + "</td><td class=\"text-xs text-muted\" style=\"text-transform:uppercase\">" + esc(w.phrasing_id) + '</td><td><a class="link-out" href="' + href("/sessions/" + w.session_id) + '">view session</a></td></tr>';
      });
      html += "</tbody></table></div>";
    }
    html += "</section>";

    html += '<section class="block"><h2 class="block-title" style="margin-bottom:12px">Sources read in sessions ' + esc(entity.name) + " won</h2>";
    if (domains.length === 0) {
      html += emptyState("No source data");
    } else {
      html += '<div class="table-container"><table><thead><tr><th>Domain</th><th>Tag</th><th class="text-right">n sessions</th></tr></thead><tbody>';
      domains.forEach(function (d) {
        html += "<tr><td>" + esc(d.domain) + "</td><td>" + tagChip(d.tag) + '</td><td class="text-right tabular-nums">' + d.n_sessions + "</td></tr>";
      });
      html += "</tbody></table></div>";
    }
    html += "</section>";

    html += '<section class="block"><h2 class="block-title" style="margin-bottom:12px">Install snippets recorded</h2>';
    if (snippets.length === 0) {
      html += emptyState("No install snippets recorded");
    } else {
      snippets.forEach(function (s) {
        html += '<pre class="code-block"><code>' + esc(s) + "</code></pre>";
      });
    }
    html += "</section>";

    return html;
  }

  // -------------------------------------------------------------------
  // SOURCES
  // -------------------------------------------------------------------

  function renderSources(params) {
    var tagFilter = params.get("tag") || "";
    var overview = DATA.overview;
    var allSources = DATA.sources_metrics;
    var searches = DATA.searches_metrics.slice(0, 25);
    var tagSummary = DATA.tag_summary;

    var tags = [];
    allSources.forEach(function (s) { if (tags.indexOf(s.tag) === -1) tags.push(s.tag); });
    tags.sort();
    var sources = tagFilter ? allSources.filter(function (s) { return s.tag === tagFilter; }) : allSources;

    var chips = [{ label: "All tags", hrefStr: href("/sources"), active: !tagFilter }].concat(
      tags.map(function (t) {
        return { label: t, hrefStr: href("/sources", { tag: t }), active: tagFilter === t };
      })
    );

    var html = pageHeader("Sources", overview ? esc(allSources.length + " sites were read across " + overview.n_sessions + " sessions.") : "");
    html += filterChips(chips);

    if (tagSummary.length > 0) {
      html += '<div style="margin-bottom:24px;display:flex;flex-wrap:wrap;gap:8px 24px">';
      tagSummary.forEach(function (t) {
        html +=
          '<div style="display:flex;align-items:center;gap:8px;font-size:12px" class="text-muted">' +
          tagChip(t.tag) +
          "<span>" +
          esc(TAG_LABELS[t.tag] || t.tag) +
          ' surfaces: <span class="font-medium" style="color:var(--ink)">opened in ' +
          pct(t.pct_sessions) +
          " of sessions</span></span></div>";
      });
      html += "</div>";
    }

    if (sources.length === 0) {
      html += emptyState("No sources match this filter");
    } else {
      html +=
        '<div class="table-container"><table><thead><tr><th style="width:160px">Domain</th><th style="width:112px">Tag</th><th>% of sessions</th><th class="text-right">n pages</th><th class="text-right">% cited</th><th style="width:224px">Top pages</th><th style="width:96px">Entity</th></tr></thead><tbody>';
      sources.forEach(function (s) {
        html += '<tr><td class="font-medium" style="font-size:13px">' + esc(s.domain) + "</td><td>" + tagChip(s.tag, s.label) + "</td>";
        html +=
          '<td><div style="display:flex;align-items:center;gap:8px"><div style="height:8px;width:96px;flex-shrink:0;overflow:hidden;border-radius:2px;background:var(--bg)"><div style="height:100%;border-radius:2px;width:' +
          Math.max(s.pct_sessions * 100, s.pct_sessions > 0 ? 3 : 0) +
          "%;background:" +
          (s.tag === "yours" ? "var(--accent)" : "var(--ink)") +
          '"></div></div><span class="text-xs text-muted tabular-nums">' +
          pct(s.pct_sessions) +
          "</span></div></td>";
        html += '<td class="text-right tabular-nums">' + s.n_pages + "</td>";
        html += '<td class="text-right tabular-nums">' + pct(s.pct_cited) + "</td>";
        html += '<td style="max-width:224px"><div>';
        s.top_pages.slice(0, 3).forEach(function (p) {
          html += '<div class="truncate font-mono text-xs text-muted" title="' + esc(p.path) + '" style="max-width:210px">' + esc(p.path) + "</div>";
        });
        html += "</div></td>";
        html += '<td class="truncate text-xs text-muted" style="max-width:96px">' + esc(s.entity_name || " - ") + "</td></tr>";
      });
      html += "</tbody></table></div>";
    }

    html += '<section class="block"><h2 class="block-title" style="margin-bottom:12px">Searches agents ran</h2>';
    if (searches.length === 0) {
      html += emptyState("No search queries recorded");
    } else {
      html += '<div class="table-container"><table><thead><tr><th>Query</th><th style="width:96px" class="text-right">Count</th></tr></thead><tbody>';
      searches.forEach(function (s) {
        html += '<tr><td style="font-size:13px">' + esc(s.query) + '</td><td class="text-right tabular-nums text-muted">' + s.count + "</td></tr>";
      });
      html += "</tbody></table></div>";
    }
    html += "</section>";

    return html;
  }

  // -------------------------------------------------------------------
  // PAGES
  // -------------------------------------------------------------------

  function computePagesFiltered(tag, vertical) {
    var byUrl = {};
    DATA.sessions.forEach(function (s) {
      if (vertical && s.vertical !== vertical) return;
      s.sources.forEach(function (src) {
        if (src.kind !== "fetch") return;
        if (!byUrl[src.url]) byUrl[src.url] = { domain: src.domain, tag: src.tag, sessionIds: {} };
        byUrl[src.url].sessionIds[s.session_id] = true;
      });
    });

    var winnerBySession = {};
    DATA.sessions.forEach(function (s) {
      var w = sessionWinnerMention(s);
      winnerBySession[s.session_id] = w ? { name: w.raw_name, is_brand: w.is_brand } : null;
    });

    var out = Object.keys(byUrl).map(function (url) {
      var rec = byUrl[url];
      var sessionIds = Object.keys(rec.sessionIds);
      var winnerCounts = {};
      var order = [];
      sessionIds.forEach(function (sid) {
        var w = winnerBySession[sid];
        var name = w ? w.name : "(nothing installed)";
        var isBrand = w ? w.is_brand : false;
        if (!winnerCounts[name]) {
          winnerCounts[name] = { count: 0, is_brand: isBrand };
          order.push(name);
        }
        winnerCounts[name].count++;
      });
      var winners = order
        .map(function (name) { return { name: name, count: winnerCounts[name].count, is_brand: winnerCounts[name].is_brand }; })
        .sort(function (a, b) { return b.count - a.count; });
      return { url: url, domain: rec.domain, tag: rec.tag, n_sessions: sessionIds.length, winners: winners };
    });

    if (tag) out = out.filter(function (p) { return p.tag === tag; });
    out.sort(function (a, b) { return b.n_sessions - a.n_sessions; });
    return out.slice(0, 100);
  }

  function renderPages(params) {
    var tagFilter = params.get("tag") || "";
    var verticalFilter = params.get("vertical") || "";
    var allSources = DATA.sources_metrics;
    var tags = [];
    allSources.forEach(function (s) { if (tags.indexOf(s.tag) === -1) tags.push(s.tag); });
    tags.sort();

    var pages = computePagesFiltered(tagFilter, verticalFilter);

    var tagChips = [{ label: "All tags", hrefStr: href("/pages", verticalFilter ? { vertical: verticalFilter } : {}), active: !tagFilter }].concat(
      tags.map(function (t) {
        var p = { tag: t };
        if (verticalFilter) p.vertical = verticalFilter;
        return { label: t, hrefStr: href("/pages", p), active: tagFilter === t };
      })
    );
    var verticalChips = [{ label: "All verticals", hrefStr: href("/pages", tagFilter ? { tag: tagFilter } : {}), active: !verticalFilter }].concat(
      DATA.verticals.map(function (v) {
        var p = { vertical: v.slug };
        if (tagFilter) p.tag = tagFilter;
        return { label: v.name, hrefStr: href("/pages", p), active: verticalFilter === v.slug };
      })
    );

    var html = pageHeader("Pages", "The most-fetched URLs, and what agents installed after reading them.");
    html += filterChips(verticalChips);
    html += filterChips(tagChips);

    if (pages.length === 0) {
      html += emptyState("No pages match these filters");
      return html;
    }

    html += '<div class="table-container"><table><thead><tr><th>URL</th><th style="width:112px">Tag</th><th class="text-right">n sessions</th><th>Who won when this page was read</th></tr></thead><tbody>';
    pages.forEach(function (p) {
      html +=
        '<tr><td style="max-width:320px"><a href="' +
        esc(p.url) +
        '" target="_blank" rel="noreferrer noopener" style="display:flex;align-items:center;gap:4px" title="' +
        esc(p.url) +
        '"><span class="truncate">' +
        esc(truncate(stripProto(p.url), 60)) +
        "</span>" +
        iconExternal() +
        "</a></td>";
      html += "<td>" + tagChip(p.tag) + "</td>";
      html += '<td class="text-right tabular-nums">' + p.n_sessions + "</td>";
      html += "<td><div style=\"display:flex;flex-wrap:wrap;gap:4px\">";
      p.winners.slice(0, 5).forEach(function (w) {
        html +=
          '<span class="chip" style="' +
          (w.is_brand ? "border-color:var(--accent-tint-30);background:var(--accent-tint-10);color:var(--accent);font-weight:500" : "border-color:var(--border);background:var(--bg);color:var(--muted)") +
          '">' +
          esc(w.name) +
          ' <span class="tabular-nums">×' +
          w.count +
          "</span></span>";
      });
      html += "</div></td></tr>";
    });
    html += "</tbody></table></div>";
    return html;
  }

  // -------------------------------------------------------------------
  // FIXES
  // -------------------------------------------------------------------

  function renderFixes() {
    var fixes = DATA.fixes;
    var html = pageHeader("Fix list", "A prioritized list of what to change to improve visibility, ranked by expected impact.");

    if (fixes.length === 0) {
      return html + emptyState("Fix list not generated yet", "Once enough sessions have been analyzed for recurring gaps, ranked fixes with concrete pages to model will show up here.");
    }

    fixes.forEach(function (f) {
      html += '<div class="fix-card"><div class="fix-card-head"><div class="fix-card-head-left"><span class="fix-num lg">' + f.rank + '</span><h2 class="fix-card-title">' + esc(f.title) + "</h2></div>";
      html += '<div class="fix-card-badges">';
      if (f.surface_tag) html += tagChip(f.surface_tag);
      if (f.uplift_estimate) html += '<span class="uplift-badge">' + esc(f.uplift_estimate) + "</span>";
      html += "</div></div>";

      html += '<p class="fix-card-action">' + esc(f.action) + "</p>";

      if (f.model_urls.length > 0) {
        html += '<div class="fix-card-model"><div class="fix-card-model-label">Model these</div><ul>';
        f.model_urls.forEach(function (u) {
          html +=
            '<li><a href="' +
            esc(u.url) +
            '" target="_blank" rel="noreferrer noopener" class="font-mono" style="color:var(--accent)">' +
            esc(u.url) +
            "</a>" +
            (u.note ? '<span class="text-muted"> - ' + esc(u.note) + "</span>" : "") +
            "</li>";
        });
        html += "</ul></div>";
      }

      if (f.why) {
        html += '<p class="fix-card-why"><span class="font-medium" style="color:var(--ink)">Why it matters: </span>' + esc(f.why) + "</p>";
      }

      html += "</div>";
    });

    return html;
  }

  // -------------------------------------------------------------------
  // SESSIONS
  // -------------------------------------------------------------------

  function renderSessionsList(params) {
    var verticalFilter = params.get("vertical") || "";
    var sessions = verticalFilter ? DATA.sessions.filter(function (s) { return s.vertical === verticalFilter; }) : DATA.sessions;

    var chips = [{ label: "All verticals", hrefStr: href("/sessions"), active: !verticalFilter }].concat(
      DATA.verticals.map(function (v) {
        return { label: v.name, hrefStr: href("/sessions", { vertical: v.slug }), active: verticalFilter === v.slug };
      })
    );

    var html = pageHeader("Sessions", sessions.length + (sessions.length === 1 ? " recorded agent session." : " recorded agent sessions."));
    html += filterChips(chips);

    if (sessions.length === 0) {
      return html + emptyState("No sessions found", "Ingest sessions for this category first.");
    }

    html +=
      '<div class="table-container"><table><thead><tr><th style="width:160px">Session</th><th style="width:112px">Vertical</th><th style="width:64px">Phrasing</th><th>Prompt</th><th style="width:112px">Agent</th><th style="width:128px">Runner</th><th style="width:144px">Installed</th><th style="width:112px">Brand position</th><th style="width:80px" class="text-right">Sources</th></tr></thead><tbody>';

    sessions.forEach(function (s) {
      var winner = sessionWinnerMention(s);
      var brandMention = sessionBrandMention(s);
      html +=
        '<tr><td><a href="' +
        href("/sessions/" + s.session_id) +
        '" class="font-mono text-xs font-medium" style="color:var(--accent)">' +
        esc(s.session_id) +
        "</a></td>";
      html += '<td class="text-xs text-muted">' + esc(s.vertical) + "</td>";
      html += '<td class="text-xs text-muted" style="text-transform:uppercase">' + esc(s.phrasing_id) + "</td>";
      html += '<td style="max-width:480px" class="text-xs">' + esc(truncate(s.prompt, 110)) + "</td>";
      html += '<td class="text-xs text-muted">' + esc(s.agent) + "</td>";
      html += '<td><span class="chip rank-mentioned">' + esc(s.runner) + "</span></td>";
      html += '<td class="text-xs font-medium">' + esc((winner && winner.raw_name) || " - ") + "</td>";
      html += "<td>" + rankBadge(brandMention ? brandMention.position : null) + "</td>";
      html += '<td class="text-right tabular-nums text-muted">' + s.sources.length + "</td></tr>";
    });

    html += "</tbody></table></div>";
    return html;
  }

  var FRAMING_CLASS = {
    recommended: "framing-recommended",
    alternative: "framing-alternative",
    mentioned: "framing-mentioned",
    negative: "framing-negative",
  };

  function renderSessionDetail(id) {
    var session = DATA.sessions.find(function (s) { return s.session_id === id; });
    var backLink = '<a class="back-link" href="' + href("/sessions") + '">' + iconArrowLeft() + " Back to sessions</a>";

    if (!session) {
      return backLink + emptyState("Session not found", 'No session "' + id + '".');
    }

    var html = backLink;
    html += pageHeader(
      session.session_id,
      esc(session.vertical) +
        " · " +
        esc(session.question_id) +
        " · phrasing " +
        esc(session.phrasing_id.toUpperCase()) +
        " · " +
        fmtDate(session.asked_at) +
        " · runner: " +
        esc(session.runner)
    );

    html +=
      '<section style="margin-bottom:24px"><div class="terminal"><div class="terminal-bar"><span class="terminal-dot" style="background:#ff5f56"></span><span class="terminal-dot" style="background:#ffbd2e"></span><span class="terminal-dot" style="background:#27c93f"></span><span class="terminal-bar-label">' +
      esc(session.agent) +
      ' - plan mode</span></div><pre class="terminal-body"><code>&gt; ' +
      esc(session.prompt) +
      "</code></pre></div></section>";

    if (session.answer_summary) {
      html += '<section class="answer-box"><h2 class="answer-box-label">Answer summary</h2><p>' + esc(session.answer_summary) + "</p></section>";
    }

    if (session.plan_text) {
      html += '<section class="plan-block"><h2 class="block-title">Plan</h2><pre class="plan-pre">' + esc(session.plan_text) + "</pre></section>";
    }

    html += '<section class="block"><h2 class="block-title" style="margin-bottom:8px">Vendors considered</h2><div class="table-container"><table class="narrow"><thead><tr><th style="width:32px">#</th><th>Name</th><th>Framing</th><th>Reason</th><th>Install</th></tr></thead><tbody>';
    session.mentions.forEach(function (m) {
      html += "<tr" + (m.is_brand ? ' class="highlight"' : "") + '><td class="tabular-nums text-muted">' + m.position + "</td>";
      html +=
        "<td><a href=\"" +
        (m.entity_id ? href("/competitors/" + m.entity_id) : "#") +
        '" class="font-medium" style="' +
        (m.is_brand ? "color:var(--accent)" : "") +
        (m.entity_id ? "" : ";pointer-events:none") +
        '">' +
        esc(m.raw_name) +
        "</a></td>";
      html += '<td><span class="chip ' + (FRAMING_CLASS[m.framing] || "rank-mentioned") + '">' + esc(m.framing) + "</span></td>";
      html += '<td style="max-width:320px" class="text-xs text-muted">' + esc(m.reason || " - ") + "</td>";
      html += "<td style=\"max-width:320px\">" + (m.install_snippet ? '<code class="font-mono" style="border-radius:4px;background:var(--bg);padding:2px 6px;font-size:11px">' + esc(m.install_snippet) + "</code>" : '<span class="text-xs text-muted"> - </span>') + "</td></tr>";
    });
    html += "</tbody></table></div></section>";

    html += '<section><h2 class="block-title" style="margin-bottom:8px">Sources timeline</h2><ol class="sources-timeline">';
    session.sources.forEach(function (s) {
      html += '<li class="source-item"><div class="source-icon">' + (s.kind === "search" ? iconSearch() : iconDot()) + "</div><div class=\"source-item-body\">";
      if (s.kind === "search") {
        html += '<div style="font-size:13px"><span class="search-label">search </span>“' + esc(s.query) + "”</div>";
      } else {
        html += '<div class="source-item-title-row"><a href="' + esc(s.url) + '" target="_blank" rel="noreferrer noopener" class="source-item-title truncate">' + esc(s.title || s.url) + "</a>";
        if (s.tag) html += tagChip(s.tag, s.label);
        if (s.cited_in_answer) html += '<span class="cited-badge">' + iconCheck() + " cited</span>";
        html += "</div>";
        html += '<div class="source-item-url truncate">' + esc(s.url) + "</div>";
        if (s.used_for) html += '<div class="source-item-used">' + esc(s.used_for) + "</div>";
      }
      html += "</div></li>";
    });
    html += "</ol></section>";

    return html;
  }

  // -------------------------------------------------------------------
  // dispatch
  // -------------------------------------------------------------------

  function render() {
    var route = parseHash();
    var segs = route.segs;
    var params = route.params;
    var root = segs[0] || "overview";
    var html;

    if (segs.length === 0 || (segs.length === 1 && segs[0] === "overview")) {
      html = renderOverview();
      root = "overview";
    } else if (segs[0] === "prompts") {
      html = renderPrompts(params);
    } else if (segs[0] === "competitors" && segs[1]) {
      html = renderCompetitorDetail(decodeURIComponent(segs[1]));
      root = "competitors";
    } else if (segs[0] === "competitors") {
      html = renderCompetitorsList();
    } else if (segs[0] === "sources") {
      html = renderSources(params);
    } else if (segs[0] === "pages") {
      html = renderPages(params);
    } else if (segs[0] === "fixes") {
      html = renderFixes();
    } else if (segs[0] === "sessions" && segs[1]) {
      html = renderSessionDetail(decodeURIComponent(segs[1]));
      root = "sessions";
    } else if (segs[0] === "sessions") {
      html = renderSessionsList(params);
    } else {
      html = renderOverview();
      root = "overview";
    }

    document.getElementById("page").innerHTML = html;
    setActiveNav(root);
    document.getElementById("page").scrollTop = 0;
    if (document.querySelector("main")) document.querySelector("main").scrollTop = 0;
  }

  function init() {
    buildShell();
    render();
    window.addEventListener("hashchange", render);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
