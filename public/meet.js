/* Bookflix snelheidsmeter. Alleen actief met ?meet in het adres (bijv. bookflix-a358c.web.app/?meet).
   Meet op het apparaat zelf hoe snel Bookflix tekent en rekent, en of de wazige effecten het verschil maken.
   Verandert niets aan de stand en niets aan het uiterlijk (het uitzetten van de effecten is tijdelijk). */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var wacht = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var tweeBeelden = function () { return new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); }); };
  var nav = performance.getEntriesByType("navigation")[0];
  var opslagKlaar = null;
  if (window.bookflixOpslag) window.bookflixOpslag.then(function () { opslagKlaar = performance.now(); });

  /* ---------- Paneel ---------- */
  var css = document.createElement("style");
  css.textContent =
    "#meetPaneel{position:fixed;z-index:9999;right:16px;bottom:16px;width:min(440px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow:auto;" +
    "background:#18171c;color:#f7f5f2;border:1px solid #3a3840;border-radius:14px;box-shadow:0 20px 60px rgb(0 0 0 / .6);font:15px/1.45 Nunito,system-ui,sans-serif;padding:16px 18px}" +
    "#meetPaneel h2{margin:0 0 .3em;font:700 1.15em/1.2 Nunito,system-ui,sans-serif;letter-spacing:.02em}" +
    "#meetPaneel p{margin:.3em 0;color:#bdb8c4}#meetPaneel .rij{display:flex;justify-content:space-between;gap:1em;padding:.25em 0;border-top:1px solid #2a2830}" +
    "#meetPaneel .rij b{color:#fff;white-space:nowrap}#meetPaneel .goed{color:#5ad17a}#meetPaneel .matig{color:#f4c542}#meetPaneel .traag{color:#ff6b6b}" +
    "#meetPaneel button{font:inherit;font-weight:800;border:0;border-radius:9px;padding:.55em 1em;margin:.5em .4em 0 0;cursor:pointer;background:#f7f5f2;color:#121115}" +
    "#meetPaneel button.licht{background:#2a2830;color:#f7f5f2}#meetPaneel .conclusie{margin-top:.6em;padding:.6em .8em;border-radius:9px;background:#24222a;color:#fff}" +
    "html.meet-zonder-waas *, html.meet-zonder-waas *::before, html.meet-zonder-waas *::after{filter:none!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important}";
  document.head.appendChild(css);
  var p = document.createElement("section");
  p.id = "meetPaneel"; p.setAttribute("role", "dialog"); p.setAttribute("aria-label", "Snelheidsmeter");
  p.innerHTML = "<h2>Snelheidsmeter</h2><p>Zet Bookflix op het scorebord en druk op Start. De test duurt ongeveer 30 seconden; raak het scherm zolang niet aan.</p>" +
    "<div id='meetUit'></div><div><button id='meetStart' type='button'>Start de test</button><button id='meetKopie' class='licht' type='button' hidden>Kopieer resultaat</button>" +
    "<button id='meetDicht' class='licht' type='button'>Sluiten</button></div>";
  function plaats() { if (document.body) document.body.appendChild(p); else setTimeout(plaats, 50); }
  plaats();
  p.querySelector("#meetDicht").addEventListener("click", function () { p.remove(); });

  var regels = [];
  function rij(naam, waarde, oordeel) {
    regels.push(naam + ": " + waarde);
    var d = document.createElement("div"); d.className = "rij";
    var a = document.createElement("span"); a.textContent = naam;
    var b = document.createElement("b"); b.textContent = waarde; if (oordeel) b.className = oordeel;
    d.appendChild(a); d.appendChild(b); p.querySelector("#meetUit").appendChild(d);
  }
  function conclusie(t) {
    regels.push("Conclusie: " + t);
    var d = document.createElement("p"); d.className = "conclusie"; d.textContent = t; p.querySelector("#meetUit").appendChild(d);
  }
  var oordeelMs = function (ms, goed, matig) { return ms <= goed ? "goed" : ms <= matig ? "matig" : "traag"; };
  var oordeelFps = function (f) { return f >= 50 ? "goed" : f >= 30 ? "matig" : "traag"; };

  /* Beelden per seconde tijdens een handeling: gemiddelde en langste haper */
  function metBeelden(ms, doe) {
    return new Promise(function (klaar) {
      var n = 0, start = performance.now(), vorig = start, langste = 0;
      function f(t) {
        n++; langste = Math.max(langste, t - vorig); vorig = t;
        if (t - start < ms) requestAnimationFrame(f);
        else klaar({ fps: Math.round(n * 1000 / (t - start)), langste: Math.round(langste) });
      }
      requestAnimationFrame(f);
      if (doe) doe();
    });
  }
  /* Hoe lang duurt een handeling tot het nieuwe beeld er staat */
  async function tijd(doe) { var t0 = performance.now(); doe(); await tweeBeelden(); return performance.now() - t0; }
  function mediaan(a) { a = a.slice().sort(function (x, y) { return x - y; }); return a[Math.floor(a.length / 2)]; }

  /* Een reeks handelingen die het scherm opnieuw laten tekenen: tabbladen wisselen en Instellen openen/sluiten */
  async function reeks() {
    var wissel = [], instel = [];
    for (var i = 0; i < 3; i++) {
      if ($("tabLijst")) wissel.push(await tijd(function () { $("tabLijst").click(); }));
      await wacht(250);
      if ($("tabBord")) wissel.push(await tijd(function () { $("tabBord").click(); }));
      await wacht(250);
      var d = $("instellen");
      if (d && typeof d.showModal === "function" && !document.body.classList.contains("lid")) {
        instel.push(await tijd(function () { d.showModal(); }));
        await wacht(200);
        instel.push(await tijd(function () { d.close(); }));
        await wacht(200);
      }
    }
    /* Beweging over het scorebord: een klein vlak schuift heen en weer, zodat de browser steeds opnieuw moet tekenen */
    var v = document.createElement("div");
    v.style.cssText = "position:fixed;z-index:50;top:30%;left:0;width:22vw;height:22vh;background:rgb(229 9 20 / .25);border-radius:12px;pointer-events:none";
    document.body.appendChild(v);
    var t0 = performance.now(), loop = true;
    (function stap(t) { if (!loop) return; var f = ((t - t0) / 2000) % 1; v.style.left = (Math.sin(f * Math.PI * 2) * 0.5 + 0.5) * 70 + "vw"; requestAnimationFrame(stap); })(t0);
    var beweging = await metBeelden(2500);
    loop = false; v.remove();
    return { wissel: mediaan(wissel), instel: instel.length ? mediaan(instel) : null, beweging: beweging };
  }

  p.querySelector("#meetStart").addEventListener("click", async function () {
    var knop = this; knop.disabled = true; knop.textContent = "Bezig…";
    p.querySelector("#meetUit").textContent = ""; regels = [];
    regels.push("Bookflix snelheidsmeter · " + new Date().toLocaleString("nl-NL"));
    try {
      /* Apparaat */
      rij("Scherm", innerWidth + " × " + innerHeight + " (pixeldichtheid " + (window.devicePixelRatio || 1) + ")");
      rij("Processorkernen", String(navigator.hardwareConcurrency || "?") + (navigator.deviceMemory ? " · " + navigator.deviceMemory + " GB geheugen" : ""));
      var br = (navigator.userAgent.match(/(Edg|Chrome|Firefox|Version)\/[\d.]+/) || [""])[0].replace("Version", "Safari").replace("Edg", "Edge");
      rij("Browser", br || navigator.userAgent.slice(0, 40));
      /* Openen */
      if (nav) {
        rij("Pagina geladen", Math.round(nav.domContentLoadedEventEnd) + " ms", oordeelMs(nav.domContentLoadedEventEnd, 1200, 2500));
      }
      if (opslagKlaar) rij("Verbonden met de opslag", Math.round(opslagKlaar) + " ms na openen", oordeelMs(opslagKlaar, 2000, 4000));
      /* Netwerk: vijf keer een klein bestand van de eigen site */
      var ping = [];
      for (var i = 0; i < 5; i++) {
        var t0 = performance.now();
        try { await fetch("favicon.svg?meet=" + Date.now() + i, { cache: "no-store" }); ping.push(performance.now() - t0); } catch (e) {}
      }
      if (ping.length) rij("Netwerk (heen en terug)", Math.round(mediaan(ping)) + " ms", oordeelMs(mediaan(ping), 150, 400));

      /* Tekenen: met en zonder wazige effecten */
      var met = await reeks();
      document.documentElement.classList.add("meet-zonder-waas");
      await wacht(400);
      var zonder = await reeks();
      document.documentElement.classList.remove("meet-zonder-waas");
      await wacht(300);
      rij("Wisselen Score ↔ Boeken", Math.round(met.wissel) + " ms", oordeelMs(met.wissel, 120, 300));
      if (met.instel != null) rij("Instellen openen/sluiten", Math.round(met.instel) + " ms", oordeelMs(met.instel, 120, 300));
      rij("Beweging over het scorebord", met.beweging.fps + " beelden/s (langste haper " + met.beweging.langste + " ms)", oordeelFps(met.beweging.fps));
      rij("…zonder wazige effecten", zonder.beweging.fps + " beelden/s · wisselen " + Math.round(zonder.wissel) + " ms", oordeelFps(zonder.beweging.fps));

      /* Kampvuur en leeslamp */
      if (window.Sfeer) {
        var c = document.createElement("canvas");
        c.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;z-index:9000";
        document.body.appendChild(c);
        var stop = window.Sfeer.start(c, "vuur", [0.7, 0.5], 900);
        await wacht(1500);
        var vuur = await metBeelden(3000);
        if (stop) stop();
        c.remove();
        rij("Kampvuur", vuur.fps + " beelden/s (het vuur zelf tekent 30/s)", vuur.fps >= 28 ? "goed" : vuur.fps >= 18 ? "matig" : "traag");
      }

      /* Wat betekent het? */
      var winst = zonder.beweging.fps - met.beweging.fps, wisselWinst = met.wissel - zonder.wissel;
      if (met.beweging.fps >= 50 && met.wissel <= 150) conclusie("Dit apparaat is snel genoeg. Hapert het toch? Dan ligt het waarschijnlijk aan het netwerk of aan een drukke computer (veel tabbladen of programma's open).");
      else if (winst >= 10 || wisselWinst >= 80) conclusie("De wazige effecten (filmposter, kaftenmuur, duimtellers) kosten dit apparaat duidelijk tijd. Met een eenvoudiger achtergrond wordt het merkbaar sneller.");
      else conclusie("De wazige effecten maken weinig uit. Dit apparaat is in het algemeen wat traag; minder tabbladen en programma's open helpt, en een snellere browser (Chrome of Edge) ook.");
      p.querySelector("#meetKopie").hidden = false;
    } catch (e) {
      conclusie("De test liep vast: " + (e && e.message || e));
    }
    document.documentElement.classList.remove("meet-zonder-waas");
    knop.disabled = false; knop.textContent = "Nog een keer";
  });
  p.querySelector("#meetKopie").addEventListener("click", function () {
    var t = regels.join("\n"), k = this;
    var klaar = function () { k.textContent = "Gekopieerd!"; setTimeout(function () { k.textContent = "Kopieer resultaat"; }, 2000); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(klaar, function () { prompt("Kopieer dit:", t); });
    else prompt("Kopieer dit:", t);
  });
})();
