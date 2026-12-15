/* Bookflix — opslag en inloggen.
   Met Firebase-gegevens in config.js logt de leerkracht in met Google en bewaart Firestore de stand.
   iPads van de klas doen mee met de klascode (anoniem inloggen). Zonder gegevens draait Bookflix
   als demo en blijft de stand op dit apparaat.
   Het scorebord (index.html) wacht op window.bookflixOpslag; dit bestand vult die in met
   { ref, klas, rol } of met null (demo). */
import { firebaseConfig } from "./config.js";

const zet = window.bookflixZet || (() => {});
const $ = (id) => document.getElementById(id);
const CODETEKENS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const KLAS_SLEUTEL = "bookflix.klas";

function nieuweCode() {
  let s = "";
  for (const x of crypto.getRandomValues(new Uint8Array(5))) s += CODETEKENS[x % CODETEKENS.length];
  return s;
}
function lees(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }
function bewaar(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) {} }
/* Duidelijke melding bij een fout, met de code erbij zodat je weet waar het zit */
function foutTekst(e) {
  const c = (e && e.code) || "";
  if (/closed-by-user|cancelled-popup/.test(c)) return "";
  if (c === "auth/configuration-not-found" || c === "auth/operation-not-allowed" || c === "auth/admin-restricted-operation")
    return "Deze manier van inloggen staat nog uit. Zet in Firebase bij Authentication 'Google' en 'Anonymous' aan.";
  if (c === "auth/unauthorized-domain")
    return "Dit adres mag nog niet inloggen. Voeg het in Firebase toe bij Authentication > Settings > Authorized domains.";
  if (c === "auth/popup-blocked") return "Het inlogvenster werd tegengehouden. Sta pop-ups toe voor deze site.";
  if (c === "permission-denied" || c === "firestore/permission-denied")
    return "Inloggen is gelukt, maar de database weigert nog. Staan de regels er al? (GitHub Actions moet helemaal groen zijn.)";
  if (c === "not-found" || c === "failed-precondition" || c === "firestore/not-found")
    return "De database bestaat nog niet. Maak in Firebase een Firestore Database aan.";
  if (c === "traag") return "De database reageert niet. Maak in Firebase een Firestore Database aan (Databases & Storage > Firestore) en probeer het opnieuw.";
  if (c === "unavailable") return "Geen verbinding met de database. Controleer de internetverbinding.";
  return "Dat lukte niet" + (c ? " (" + c + ")" : "") + ". Probeer het nog eens.";
}
function schoon(c) { return String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5); }

/* ?voorbeeld: een voorbeeldklas om te bekijken, los van de echte klas (alleen op dit apparaat) */
const VOORBEELD = new URLSearchParams(location.search).has("voorbeeld");
if (!firebaseConfig || !firebaseConfig.apiKey || VOORBEELD) {
  document.body.classList.add("demo");
  zet(null);
} else {
  begin().catch((e) => { console.warn(e); zet(null); });
}

async function begin() {
  /* Kleine Firebase-bundel (inloggen + database). De AI-module komt pas binnen als er vragen gemaakt worden.
     De bestandsnamen bevatten een vingerafdruk: de browser mag ze dus een jaar bewaren. */
  /* Dezelfde openbare sleutel geeft Bookflix een eigen limiet bij Google Boeken (zie googleZoek in index.html) */
  window.bookflixSleutel = firebaseConfig.apiKey;
  const F = await import("./vendor/fb-kern-IJN5K6LU.js");
  const app = F.initializeApp(firebaseConfig);
  const auth = F.getAuth(app);
  const db = F.initializeFirestore(app, {});
  const d = (...p) => F.doc(db, ...p);
  /* Antwoordt de database niet binnen 10 seconden, dan zeggen we dat (meestal bestaat hij dan nog niet) */
  const traag = (p) => Promise.race([p, new Promise((_, nee) => setTimeout(() => nee({ code: "traag" }), 10000))]);
  const haal = async (r) => { const s = await traag(F.getDoc(r)); return s.exists() ? s.data() : null; };
  let klaar = false, bezig = false, klasData = null, klasId = "";

  /* ---------- Poort: inloggen of klascode ---------- */
  function poortMeld(t) { $("poortMeld").textContent = t || ""; }
  /* iPad, telefoon of als app op het beginscherm: eerst de klascode voor de kinderen */
  const isTablet = /iPad|iPhone|iPod|Android/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const alsApp = (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
  let ikJuf = false;
  try { ikJuf = localStorage.getItem("bookflix.leerkracht") === "1"; } catch (e) {}
  function toonPoort(t) {
    $("poort").classList.toggle("kind", (isTablet || alsApp) && !ikJuf);
    $("poort").hidden = false;
    if (t !== undefined) poortMeld(t);
    const c = schoon(new URLSearchParams(location.search).get("code"));
    if (c && !$("poortCode").value) $("poortCode").value = c;
  }
  function verbergPoort() { $("poort").hidden = true; }

  $("poortIkJuf").addEventListener("click", () => { $("poort").classList.remove("kind"); poortMeld(""); });
  /* Vijf tekens ingetikt? Dan meteen koppelen */
  $("poortCode").addEventListener("input", () => {
    const c = schoon($("poortCode").value);
    if (c.length === 5 && !bezig) $("poortForm").requestSubmit ? $("poortForm").requestSubmit() : $("poortForm").dispatchEvent(new Event("submit", { cancelable: true }));
  });
  $("poortJuf").addEventListener("click", async () => {
    if (bezig) return; bezig = true; poortMeld("Bezig met inloggen…");
    const pr = new F.GoogleAuthProvider();
    pr.setCustomParameters({ prompt: "select_account" });
    poortMeld("Kies je Google-account in het venster dat opent…");
    try {
      if (auth.currentUser && auth.currentUser.isAnonymous) await F.signOut(auth);
      const r = await F.signInWithPopup(auth, pr);
      await alsLeerkracht(r.user);
    } catch (e) {
      if (e && e.code === "auth/popup-blocked") { await F.signInWithRedirect(auth, pr); return; }
      console.warn(e);
      poortMeld(foutTekst(e));
    }
    bezig = false;
  });
  $("poortForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const c = schoon($("poortCode").value);
    if (c.length !== 5) { poortMeld("Een klascode heeft 5 tekens."); return; }
    if (bezig) return; bezig = true; poortMeld("Bezig met koppelen…");
    try { await meedoen(c); } catch (err) { console.warn(err); poortMeld(foutTekst(err)); }
    bezig = false;
  });

  /* ---------- Leerkracht: eigen klas met een klascode ---------- */
  /* Duo-collega: klassen waar deze leerkracht aan is toegevoegd */
  let gedeeld = [], eigenKlas = null, ikCollega = false;
  async function gedeeldeKlassen(u) {
    const mail = String(u.email || "").toLowerCase();
    if (!mail) return [];
    try {
      const q = await traag(F.getDocs(F.query(F.collection(db, "klassen"), F.where("collegas", "array-contains", mail))));
      return q.docs.filter((x) => x.id !== u.uid).map((x) => Object.assign({ id: x.id }, x.data()));
    } catch (e) { console.warn(e); return []; }
  }
  async function alsLeerkracht(u) {
    const kid = u.uid;
    bewaar("bookflix.leerkracht", "1");
    const [k0, gd] = await Promise.all([haal(d("klassen", kid)), gedeeldeKlassen(u)]);
    gedeeld = gd; eigenKlas = k0;
    const keuze = lees("bookflix.klaskeuze");
    const gekozen = gedeeld.find((x) => x.id === keuze);
    /* Een gedeelde klas als die gekozen is, of als deze leerkracht nog geen eigen klas heeft */
    if (gekozen || (!k0 && gedeeld.length && keuze !== kid)) {
      const g = gekozen || gedeeld[0];
      ikCollega = true; klasData = g;
      klaarMet(g.id, "juf");
      return;
    }
    let k = k0;
    if (!k) {
      k = { owner: kid, code: "", t: Date.now() };
      await F.setDoc(d("klassen", kid), k);
      eigenKlas = k;
    }
    if (!k.code) k.code = await maakCode(kid);
    /* Het e-mailadres van de eigenaar, zodat een collega ziet van wie de klas is */
    const mail = String(u.email || "").toLowerCase();
    if (mail && k.ownerMail !== mail) { k.ownerMail = mail; F.updateDoc(d("klassen", kid), { ownerMail: mail }).catch(() => {}); }
    klasData = k;
    klaarMet(kid, "juf");
  }
  async function maakCode(kid) {
    for (let i = 0; i < 8; i++) {
      const c = nieuweCode();
      if (await haal(d("codes", c))) continue;
      await F.setDoc(d("codes", c), { klas: kid, owner: kid });
      await F.updateDoc(d("klassen", kid), { code: c });
      return c;
    }
    throw new Error("Geen vrije klascode gevonden");
  }

  /* ---------- iPad: meedoen met de klascode ---------- */
  async function meedoen(c) {
    if (!auth.currentUser) await F.signInAnonymously(auth);
    const u = auth.currentUser;
    const info = await haal(d("codes", c));
    if (!info) { poortMeld("Deze klascode bestaat niet. Kijk nog eens op het digibord."); return false; }
    await F.setDoc(d("klassen", info.klas, "leden", u.uid), { code: c, t: Date.now() });
    bewaar(KLAS_SLEUTEL, info.klas);
    if (location.search) history.replaceState(null, "", location.pathname);
    klaarMet(info.klas, "lid");
    return true;
  }
  async function nogLid(kid) {
    try { return !!(await haal(d("klassen", kid))); } catch (e) { return false; }
  }

  /* ---------- Klaar: het scorebord krijgt zijn opslag ---------- */
  function klaarMet(kid, rol) {
    if (klaar) return;
    klaar = true; klasId = kid;
    verbergPoort();
    document.body.classList.add(rol === "juf" ? "juf" : "lid");
    const r = d("klassen", kid, "bord", "seizoen");
    zet({
      klas: kid,
      rol,
      ref: {
        set: (body) => F.setDoc(r, body),
        /* Lezen en schrijven in één keer: wijzigingen gaan op de nieuwste stand, niemand overschrijft een ander */
        transact: (fn) => F.runTransaction(db, async (tx) => {
          const s = await tx.get(r);
          const nieuw = fn(s.exists() ? s.data() : null);
          tx.set(r, nieuw);
          return nieuw;
        }),
        onSnapshot: (cb, fout) => F.onSnapshot(r,
          (s) => cb({ exists: s.exists(), data: () => s.data(), metadata: s.metadata }),
          (e) => { console.warn(e); if (fout) fout(e); })
      },
      /* Antwoorden op de leesvragen: aparte documenten. iPads mogen ze alleen toevoegen, de leerkracht leest ze. */
      ai: maakAI(),
      /* Foto's van kaften die niet online te vinden zijn (klein, als tekst in de database) */
      fotos: {
        zet: (id, data) => F.setDoc(d("klassen", kid, "kaftfotos", id), data),
        luister: (cb) => F.onSnapshot(F.collection(db, "klassen", kid, "kaftfotos"),
          (s) => cb(s.docs.map((x) => x.data())), (e) => console.warn(e))
      },
      antwoorden: {
        voegToe: (data) => F.addDoc(F.collection(db, "klassen", kid, "antwoorden"), data),
        luister: (cb) => F.onSnapshot(F.collection(db, "klassen", kid, "antwoorden"),
          (s) => cb(s.docs.map((x) => Object.assign({ id: x.id }, x.data()))),
          (e) => console.warn(e)),
        zet: (id, data) => F.updateDoc(d("klassen", kid, "antwoorden", id), data),
        weg: (id) => F.deleteDoc(d("klassen", kid, "antwoorden", id))
      }
    });
    if (rol === "juf") { vulKlasBlok(); vulDuo(); }
  }

  /* ---------- Duo-collega's beheren (alleen de eigenaar) en wisselen tussen klassen ---------- */
  function vulDuo() {
    const blok = $("duoBlok"); if (!blok) return;
    blok.hidden = false;
    const lijst = $("duoLijst"); lijst.textContent = "";
    const isEigenaar = !ikCollega;
    $("duoForm").hidden = !isEigenaar;
    $("nieuweCode").hidden = !isEigenaar;
    if (isEigenaar) {
      (klasData.collegas || []).forEach((m) => {
        const li = document.createElement("li"), t = document.createElement("span"), weg = document.createElement("button");
        t.textContent = m; weg.type = "button"; weg.className = "tekstknop"; weg.textContent = "Weghalen";
        weg.addEventListener("click", () => duoZet((klasData.collegas || []).filter((x) => x !== m), m + " is weggehaald."));
        li.appendChild(t); li.appendChild(weg); lijst.appendChild(li);
      });
      $("duoMeld").textContent = (klasData.collegas || []).length ? "" : "Nog geen collega toegevoegd.";
    } else {
      $("duoMeld").textContent = "Je beheert de klas van " + (klasData.ownerMail || "een collega") + ".";
    }
    /* Meer dan één klas? Dan kun je wisselen */
    const klassen = [];
    if (eigenKlas || !ikCollega) klassen.push({ id: auth.currentUser.uid, naam: "Mijn eigen klas" });
    gedeeld.forEach((g) => klassen.push({ id: g.id, naam: "Klas van " + (g.ownerMail || "een collega") }));
    if (klassen.length > 1) {
      klassen.filter((x) => x.id !== klasId).forEach((x) => {
        const li = document.createElement("li"), t = document.createElement("span"), ga = document.createElement("button");
        t.textContent = x.naam; ga.type = "button"; ga.className = "knop"; ga.textContent = "Wissel naar deze klas";
        ga.addEventListener("click", () => { bewaar("bookflix.klaskeuze", x.id); location.reload(); });
        li.appendChild(t); li.appendChild(ga); lijst.appendChild(li);
      });
    }
  }
  async function duoZet(nieuw, melding) {
    try {
      await F.updateDoc(d("klassen", klasId), { collegas: nieuw });
      klasData.collegas = nieuw; vulDuo(); $("duoMeld").textContent = melding;
    } catch (e) { console.warn(e); $("duoMeld").textContent = "Dat lukte niet. Probeer het nog eens."; }
  }
  $("duoForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const m = String($("duoMail").value || "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m)) { $("duoMeld").textContent = "Vul een geldig e-mailadres in."; return; }
    if (auth.currentUser && m === String(auth.currentUser.email || "").toLowerCase()) { $("duoMeld").textContent = "Dat is je eigen adres."; return; }
    const lijst = klasData.collegas || [];
    if (lijst.includes(m)) { $("duoMeld").textContent = "Die collega staat er al bij."; return; }
    if (lijst.length >= 4) { $("duoMeld").textContent = "Er kunnen maximaal vier collega's bij."; return; }
    $("duoMail").value = "";
    duoZet(lijst.concat([m]), m + " is toegevoegd. Die kan nu inloggen met Google en ziet dan deze klas.");
  });

  /* ---------- AI voor leesvragen (Firebase AI Logic, Gemini Developer API) ----------
     Werkt alleen als AI Logic in de Firebase-console aanstaat. Lukt het niet, dan gebruikt
     Bookflix de standaardvragen. Modelnamen veranderen in de loop van de tijd: we proberen ze op volgorde. */
  /* Openbare sitesleutel van reCAPTCHA / Fraud Defense (project Bookflix, domein bookflix-a358c.web.app) */
  const RECAPTCHA_SLEUTEL = "6Lf9iEcuAAAAAIHnddwDMwyzZLNq4-LCE8BOKRti";
  const MODELLEN = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-2.5-flash"];
  function maakAI() {
    let laden = null;
    /* Google verplicht App Check voor AI Logic: met reCAPTCHA (Fraud Defense) bewijst Bookflix dat de vraag echt van deze site komt.
       Alleen geladen op het moment dat er vragen gemaakt worden (op het apparaat van de leerkracht). */
    let check = false;
    const laad = () => laden || (laden = import("./vendor/fb-ai-LTWRIMRT.js").then((A) => {
      if (!check) {
        try { A.initializeAppCheck(app, { provider: new A.ReCaptchaEnterpriseProvider(RECAPTCHA_SLEUTEL), isTokenAutoRefreshEnabled: true }); check = true; }
        catch (e) { if (/already/i.test(String(e && e.message))) check = true; else console.warn("App Check:", e); }
      }
      return { A, ai: A.getAI(app, { backend: new A.GoogleAIBackend() }) };
    }).catch((e) => { laden = null; throw e; }));
    let begin = Math.max(0, MODELLEN.indexOf(lees("bookflix.model")));
    const overslaan = new Set(); /* modellen die deze sessie 'vol' of te traag waren */
    return {
      async vraag(prompt) {
        const { A, ai } = await laad();
        let laatste = null;
        for (let i = begin; i < MODELLEN.length; i++) {
          if (overslaan.has(MODELLEN[i]) && i < MODELLEN.length - 1) continue;
          try {
            const m = A.getGenerativeModel(ai, { model: MODELLEN[i], generationConfig: { responseMimeType: "application/json", temperature: 0.4 } }, { timeout: 9000 });
            /* Niet eindeloos wachten als een model het druk heeft of zijn tegoed op is */
            const r = await Promise.race([m.generateContent(prompt), new Promise((_, nee) => setTimeout(() => nee(new Error("429 te traag")), 10000))]);
            if (i !== begin && !(laatste && /429|quota|resource.?exhausted|rate.?limit|too many/i.test(String(laatste.message || laatste.code)))) { begin = i; bewaar("bookflix.model", MODELLEN[i]); }
            return r.response.text();
          } catch (e) {
            laatste = e;
            const t = String((e && (e.message || e.code)) || "");
            /* Model bestaat niet (meer): voortaan het volgende gebruiken */
            if (/not.?found|404|is not supported|unsupported|deprecat|no longer available/i.test(t)) continue;
            /* Gratis tegoed van dit model op (429): voor deze vraag het volgende model proberen */
            if (/429|quota|resource.?exhausted|rate.?limit|too many requests|te traag|timed? ?out|abort/i.test(t)) { overslaan.add(MODELLEN[i]); continue; }
            throw e;
          }
        }
        throw laatste || new Error("geen model");
      }
    };
  }

  /* ---------- Instellen: klascode, QR-code, nieuwe code, uitloggen ---------- */
  function adres() { return location.origin + location.pathname; }
  let ledenStop = null;
  function vulKlasBlok() {
    $("klasBlok").hidden = false;
    $("koppelKnop").hidden = false;
    const vak = $("koppelCode"); vak.textContent = ""; vak.setAttribute("aria-label", "Klascode " + klasData.code.split("").join(" "));
    klasData.code.split("").forEach((ch) => { const s = document.createElement("span"); s.textContent = ch; s.setAttribute("aria-hidden", "true"); vak.appendChild(s); });
    /* Hoeveel iPads zijn er gekoppeld? */
    if (!ledenStop) ledenStop = F.onSnapshot(F.collection(db, "klassen", klasId, "leden"), (s) => {
      const n = s.size;
      $("koppelTel").textContent = n ? n + (n === 1 ? " iPad gekoppeld" : " iPads gekoppeld") : "";
      /* Zijn er iPads gekoppeld? Dan wordt de knop in de kop een klein pictogram */

    }, (e) => console.warn(e));
    $("klasCode").textContent = klasData.code;
    $("klasAdres").textContent = location.host;
    tekenQR();
  }
  let qrLaden = null;
  function laadQR() {
    if (!qrLaden) qrLaden = new Promise((res) => {
      if (window.qrcode) return res();
      const s = document.createElement("script");
      s.src = "vendor/qrcode.js"; s.onload = () => res(); s.onerror = () => res();
      document.head.appendChild(s);
    });
    return qrLaden;
  }
  async function tekenQR() {
    await laadQR();
    if (!window.qrcode || !klasData) return;
    const q = window.qrcode(0, "M");
    q.addData(adres() + "?code=" + klasData.code);
    q.make();
    const svg = q.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
    $("klasQR").innerHTML = svg;
    $("koppelQR").innerHTML = svg;
  }
  /* Het grote koppelscherm voor het digibord */
  function koppelOpen() { if (!klasData) return; $("koppelScherm").hidden = false; tekenQR(); setTimeout(() => $("koppelDicht").focus(), 30); }
  function koppelDicht() { $("koppelScherm").hidden = true; }
  $("koppelKnop").addEventListener("click", koppelOpen);
  $("koppelGroot").addEventListener("click", () => { const d = $("instellen"); if (d && d.open) d.close(); koppelOpen(); });
  $("koppelDicht").addEventListener("click", koppelDicht);
  $("koppelScherm").addEventListener("click", (e) => { if (e.target === $("koppelScherm")) koppelDicht(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("koppelScherm").hidden) koppelDicht(); });
  $("nieuweCode").addEventListener("click", async () => {
    if (!klasData || bezig) return;
    bezig = true; $("klasMeld").textContent = "Nieuwe code maken…";
    try {
      const oud = klasData.code;
      const leden = await F.getDocs(F.collection(db, "klassen", klasId, "leden"));
      await Promise.all(leden.docs.map((x) => F.deleteDoc(x.ref)));
      if (oud) await F.deleteDoc(d("codes", oud)).catch(() => {});
      klasData.code = await maakCode(klasId);
      vulKlasBlok();
      $("klasMeld").textContent = "Nieuwe code klaar. De iPads moeten opnieuw koppelen.";
    } catch (e) { console.warn(e); $("klasMeld").textContent = "Dat lukte niet. Probeer het nog eens."; }
    bezig = false;
  });
  async function uitloggen() {
    if (document.body.classList.contains("lid") && auth.currentUser) {
      await F.deleteDoc(d("klassen", klasId, "leden", auth.currentUser.uid)).catch(() => {});
      bewaar(KLAS_SLEUTEL, "");
    }
    await F.signOut(auth).catch(() => {});
    location.replace(adres());
  }
  $("uitloggen").addEventListener("click", uitloggen);
  /* Ontkoppelen op de iPad: twee keer tikken, zodat een kind het niet per ongeluk doet */
  let zekerKlok = null;
  $("ontkoppel").addEventListener("click", () => {
    const k = $("ontkoppel");
    if (k.classList.contains("zeker")) { uitloggen(); return; }
    k.classList.add("zeker"); k.dataset.svg = k.innerHTML; k.textContent = "Tik nog eens om te ontkoppelen";
    clearTimeout(zekerKlok);
    zekerKlok = setTimeout(() => { k.classList.remove("zeker"); k.innerHTML = k.dataset.svg; }, 4000);
  });

  /* ---------- Begin: wie is er al ingelogd? ---------- */
  const eerste = await new Promise((res) => { const stop = F.onAuthStateChanged(auth, (u) => { stop(); res(u); }); });
  const linkCode = schoon(new URLSearchParams(location.search).get("code"));
  if (eerste && !eerste.isAnonymous) {
    try { await alsLeerkracht(eerste); } catch (e) { console.warn(e); toonPoort(foutTekst(e)); }
    return;
  }
  if (eerste && eerste.isAnonymous) {
    const kid = lees(KLAS_SLEUTEL);
    if (kid && !linkCode && await nogLid(kid)) { klaarMet(kid, "lid"); return; }
    if (kid && !linkCode) { bewaar(KLAS_SLEUTEL, ""); toonPoort("Deze iPad is niet meer gekoppeld. Vul de klascode van het digibord in."); return; }
  }
  if (linkCode) {
    bezig = true;
    try { if (await meedoen(linkCode)) { bezig = false; return; } } catch (e) { console.warn(e); poortMeld(foutTekst(e)); }
    bezig = false;
  }
  toonPoort();
}
