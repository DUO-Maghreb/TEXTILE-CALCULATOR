(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const cfg = window.DUO_CONFIG || {};
  let historyData = [];
  let lastCalculation = null;
  let staleBackend = false;
  let editingTest = null;            // {testId, createdAt} en mode modification
  const pendingUpserts = new Map();  // enregistrements locaux en attente de confirmation serveur
  const pendingDeletes = new Set();  // tests supprimés localement en attente de confirmation
  const STALE_MSG = "⚠ Le déploiement Apps Script est une ancienne version (modification, suppression et élasticité indisponibles). Redéployer Code.gs (Déployer > Gérer les déploiements > Modifier > Nouvelle version).";

  const num = id => {
    const value = $(id).value.trim();
    return value === "" ? NaN : Number(value);
  };
  const fmt = (n, digits=2) => Number.isFinite(n) ? n.toFixed(digits) : "—";
  const hasVal = v => v !== "" && v !== null && v !== undefined && Number.isFinite(Number(v));
  const fmtPct = v => hasVal(v) ? pct(Number(v)) : "—";
  const pct = n => `${n >= 0 ? "+" : ""}${n.toFixed(2)} %`;
  const validPositive = n => Number.isFinite(n) && n > 0;
  const apiReady = () => cfg.APPS_SCRIPT_URL && cfg.APPS_SCRIPT_URL.startsWith("https://script.google.com/");

  function makeId() {
    const d = new Date();
    const stamp = [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("");
    const suffix = Math.random().toString(36).slice(2,7).toUpperCase();
    return `DUO-${stamp}-${suffix}`;
  }

  function setMessage(id, message, error=false) {
    const el = $(id);
    el.textContent = message;
    el.classList.toggle("error", error);
  }

  function orientationAxes(orientation) {
    return orientation === "vertical"
      ? { width:"CD", height:"MD" }
      : { width:"MD", height:"CD" };
  }

  function axisValue(axis, md, cd) { return axis === "MD" ? md : cd; }

  function updateAxisLabels() {
    const pw = num("paperW"), ph = num("paperH");
    const opts = $("testOrientation").options;
    const f = v => Number.isFinite(v) ? ` (${v} cm)` : "";
    opts[0].textContent = `La largeur papier${f(pw)}`;
    opts[1].textContent = `La longueur papier${f(ph)}`;
    const orientation = $("testOrientation").value;
    const cd = orientation === "vertical" ? "largeur" : "longueur";
    const md = orientation === "vertical" ? "longueur" : "largeur";
    const wAxis = orientation === "vertical" ? "CD" : "MD";
    const hAxis = orientation === "vertical" ? "MD" : "CD";
    const txt = a => a === "CD" ? "CD · en travers (largeur calandre)" : "MD · sens de déroulement";
    const setBadge = (id, a) => { const el = $(id); el.textContent = txt(a); el.className = "axis-badge " + a.toLowerCase(); };
    setBadge("badge_paperW", wAxis); setBadge("badge_afterW", wAxis);
    setBadge("badge_paperH", hAxis); setBadge("badge_afterH", hAxis);
    $("initW").textContent = Number.isFinite(pw) ? `· initiale : ${pw} cm` : "";
    $("initH").textContent = Number.isFinite(ph) ? `· initiale : ${ph} cm` : "";
    $("axisHint").textContent = `La ${cd} papier traverse la calandre (sens transversal, CD) ; la ${md} papier avance dans le sens de déroulement (MD).`;
  }

  function calculateThermal() {
    updateAxisLabels();
    const orientation = $("testOrientation").value;
    const pw = num("paperW"), ph = num("paperH"), aw = num("afterW"), ah = num("afterH");
    if (![pw,ph,aw,ah].every(validPositive)) {
      $("thermalMD").textContent = "—";
      $("thermalCD").textContent = "—";
      return null;
    }
    // Correspondance explicite visuel -> axes physiques.
    const beforeMD = orientation === "vertical" ? ph : pw;
    const beforeCD = orientation === "vertical" ? pw : ph;
    const afterMD = orientation === "vertical" ? ah : aw;
    const afterCD = orientation === "vertical" ? aw : ah;
    const kMD = afterMD / beforeMD;
    const kCD = afterCD / beforeCD;
    const vMD = (kMD - 1) * 100;
    const vCD = (kCD - 1) * 100;
    $("thermalMD").textContent = pct(vMD);
    $("thermalCD").textContent = pct(vCD);
    $("thermalMDLabel").textContent = `MD · coefficient ${kMD.toFixed(4)}`;
    $("thermalCDLabel").textContent = `CD · coefficient ${kCD.toFixed(4)}`;
    const laize = num("rollWidth");
    const calW = Number(cfg.CALENDER_WIDTH_CM) || 250;
    const limit = validPositive(laize) ? Math.min(laize, calW) : calW;
    const paperWidthOnRoll = orientation === "vertical" ? pw : ph;
    const warning = $("laizeWarning");
    if (paperWidthOnRoll > limit) {
      warning.textContent = `Attention : la dimension placée en travers (${paperWidthOnRoll.toFixed(2)} cm) dépasse ${validPositive(laize) && laize < calW ? "la laize déclarée" : "la largeur de la calandre"} (${limit.toFixed(2)} cm). Vérifier le choix de la dimension ou la mesure.`;
      warning.classList.remove("hidden");
    } else {
      warning.classList.add("hidden");
    }
    return {orientation, beforeMD, beforeCD, afterMD, afterCD, kMD, kCD, variationMD:vMD, variationCD:vCD};
  }

  function calculateElastic(axis) {
    const rest = num(axis === "MD" ? "restMD":"restCD");
    const pull = num(axis === "MD" ? "pullMD":"pullCD");
    const releaseRaw = $(axis === "MD" ? "releaseMD":"releaseCD").value.trim();
    const release = releaseRaw === "" ? NaN : Number(releaseRaw);
    const elasticEl = $(axis === "MD" ? "elasticMD":"elasticCD");
    const residualEl = $(axis === "MD" ? "residualMD":"residualCD");
    if (!validPositive(rest) || !validPositive(pull)) {
      elasticEl.textContent = "—";
      residualEl.textContent = "—";
      return {rest:rest||null, pull:pull||null, release:Number.isFinite(release)?release:null, elongationPct:null, residualPct:null};
    }
    const elongation = (pull-rest)/rest*100;
    elasticEl.textContent = pct(elongation);
    const residual = validPositive(release) ? (release-rest)/rest*100 : NaN;
    residualEl.textContent = Number.isFinite(residual) ? pct(residual) : "Non mesuré";
    return {rest, pull, release:Number.isFinite(release)?release:null, elongationPct:elongation, residualPct:Number.isFinite(residual)?residual:null};
  }

  function refreshTestPreview() {
    if (!$("testIdPreview")) return;
    $("testIdPreview").textContent = $("testIdPreview").dataset.id || "Généré à l'enregistrement";
  }

  function thermalPayload() { return calculateThermal(); }

  function readTestForm() {
    const thermal = thermalPayload();
    const fabric = $("fabric").value.trim();
    const supplier = $("supplier").value.trim();
    const rollWidth = num("rollWidth");
    const date = $("testDate").value;
    if (!fabric || !supplier || !validPositive(rollWidth) || !date) throw new Error("Complète le nom du tissu, le fournisseur, la laize et la date.");
    if (!thermal) throw new Error("Complète les quatre dimensions du test thermique avec des valeurs positives.");
    const elasticityMD = calculateElastic("MD");
    const elasticityCD = calculateElastic("CD");
    if ((elasticityMD.rest && !validPositive(elasticityMD.pull)) || (elasticityCD.rest && !validPositive(elasticityCD.pull))) {
      throw new Error("Pour chaque axe du test d'élasticité commencé, renseigne une dimension au repos et une dimension sous traction.");
    }
    const editing = editingTest;
    const stamp = new Date();
    return {
      type: editing ? "test_update" : "test",
      testId: editing ? editing.testId : makeId(),
      fabric, supplier, rollWidth, testDate:date,
      calenderSetting:$("calenderSetting").value.trim(),
      orientation:thermal.orientation,
      paperWidth:num("paperW"), paperLength:num("paperH"),
      afterWidth:num("afterW"), afterLength:num("afterH"),
      beforeMD:thermal.beforeMD, beforeCD:thermal.beforeCD,
      afterMD:thermal.afterMD, afterCD:thermal.afterCD,
      thermalKMD:thermal.kMD, thermalKCD:thermal.kCD,
      thermalVariationMD:thermal.variationMD, thermalVariationCD:thermal.variationCD,
      elasticityMD, elasticityCD,
      createdAt: editing ? editing.createdAt : stamp.toISOString(),
      updatedAt: editing ? `${stamp.toISOString().slice(0,19).replace("T"," ")} [${stamp.getTime()}]` : ""
    };
  }

  async function saveToSheet(payload) {
    if (!apiReady()) throw new Error("Google Sheets n'est pas configuré. Ajoute l'URL Apps Script dans config.js.");
    // Apps Script Web Apps doPost reçoit un formulaire simple. no-cors évite le blocage CORS
    // du navigateur, mais ne permet pas de lire la réponse : l'envoi reste à vérifier dans Sheets.
    const body = new URLSearchParams({payload:JSON.stringify(payload)});
    await fetch(cfg.APPS_SCRIPT_URL, {method:"POST", mode:"no-cors", body});
    return {sent:true};
  }

  function payloadToRecord(p) {
    const md = p.elasticityMD || {}, cd = p.elasticityCD || {};
    return {
      testId:p.testId, testDate:p.testDate, fabric:p.fabric, supplier:p.supplier, rollWidth:p.rollWidth,
      calenderSetting:p.calenderSetting, orientation:p.orientation,
      paperWidth:p.paperWidth, paperLength:p.paperLength, afterWidth:p.afterWidth, afterLength:p.afterLength,
      thermalKMD:p.thermalKMD, thermalKCD:p.thermalKCD,
      thermalVariationMD:p.thermalVariationMD, thermalVariationCD:p.thermalVariationCD,
      elasticMDRest:md.rest ?? "", elasticMDPull:md.pull ?? "", elasticMDRelease:md.release ?? "",
      elasticMDPct:md.elongationPct ?? "", residualMDPct:md.residualPct ?? "",
      elasticCDRest:cd.rest ?? "", elasticCDPull:cd.pull ?? "", elasticCDRelease:cd.release ?? "",
      elasticCDPct:cd.elongationPct ?? "", residualCDPct:cd.residualPct ?? "",
      createdAt:p.createdAt, updatedAt:p.updatedAt || ""
    };
  }

  function upsertLocal(p) {
    const rec = payloadToRecord(p);
    pendingUpserts.set(rec.testId, rec);
    const i = historyData.findIndex(t => t.testId === rec.testId);
    if (i >= 0) historyData[i] = rec; else historyData.unshift(rec);
    populateTestSelect(); renderHistory();
    if ($("calcTestSelect").value === rec.testId) loadTestIntoCalculator(rec);
  }

  // Fusionne la réponse serveur avec les modifications locales encore non confirmées.
  function mergeServer(server) {
    [...pendingDeletes].forEach(id => { if (!server.some(t => t.testId === id)) pendingDeletes.delete(id); });
    const out = [];
    server.forEach(t => {
      if (pendingDeletes.has(t.testId)) return;
      const loc = pendingUpserts.get(t.testId);
      if (loc) {
        if (!loc.updatedAt || String(t.updatedAt || "") === loc.updatedAt) pendingUpserts.delete(t.testId);
        else { out.push(loc); return; }
      }
      out.push(t);
    });
    [...pendingUpserts.values()].reverse().forEach(loc => { if (!server.some(t => t.testId === loc.testId)) out.unshift(loc); });
    return out;
  }

  async function pollServer(check) {
    for (let i = 0; i < 4; i++) {
      await new Promise(r => setTimeout(r, 2500));
      try {
        const res = await jsonp(cfg.APPS_SCRIPT_URL);
        if (res && res.ok && check(res.tests || [])) {
          historyData = mergeServer(res.tests || []); populateTestSelect(); renderHistory();
          return true;
        }
      } catch (e) { /* nouvel essai */ }
    }
    return false;
  }

  function enterEditMode(t) {
    const set = (id, v) => { $(id).value = (v === null || v === undefined) ? "" : v; };
    set("fabric",t.fabric); set("supplier",t.supplier); set("rollWidth",t.rollWidth); set("testDate",t.testDate);
    set("calenderSetting",t.calenderSetting); set("testOrientation",t.orientation || "vertical");
    set("paperW",t.paperWidth); set("paperH",t.paperLength); set("afterW",t.afterWidth); set("afterH",t.afterLength);
    set("restMD",t.elasticMDRest); set("pullMD",t.elasticMDPull); set("releaseMD",t.elasticMDRelease);
    set("restCD",t.elasticCDRest); set("pullCD",t.elasticCDPull); set("releaseCD",t.elasticCDRelease);
    editingTest = { testId:t.testId, createdAt:t.createdAt || new Date().toISOString() };
    $("editId").textContent = t.testId;
    $("editBanner").classList.remove("hidden");
    $("testIdPreview").textContent = t.testId;
    $("submitTest").textContent = "Mettre à jour le test";
    setMessage("testMessage","");
    calculateThermal(); calculateElastic("MD"); calculateElastic("CD");
  }

  function startEdit(id) {
    const t = historyData.find(x => x.testId === id);
    if (!t) return;
    if (staleBackend || t.paperWidth === undefined) return setMessage("historyMessage", STALE_MSG, true);
    switchView("testView");
    enterEditMode(t);
    window.scrollTo({top:0, behavior:"smooth"});
  }

  async function deleteTest(id) {
    const t = historyData.find(x => x.testId === id);
    if (!t) return;
    if (!confirm(`Supprimer définitivement le test ${t.testId} (${t.fabric} · ${t.supplier}) ?\nCette action supprime aussi la ligne dans Google Sheets.`)) return;
    try {
      await saveToSheet({type:"test_delete", testId:id});
    } catch (err) { return setMessage("historyMessage", err.message, true); }
    pendingUpserts.delete(id); pendingDeletes.add(id);
    historyData = historyData.filter(x => x.testId !== id);
    if (editingTest && editingTest.testId === id) resetTest();
    if ($("calcTestSelect").value === id) { $("calcTestSelect").value = ""; $("calcTestSelect").dispatchEvent(new Event("change")); }
    populateTestSelect(); renderHistory();
    setMessage("historyMessage", `Suppression envoyée pour ${id}. Vérification…`);
    const ok = await pollServer(tests => !tests.some(x => x.testId === id));
    setMessage("historyMessage", ok ? `Test ${id} supprimé.` : `Suppression envoyée pour ${id}, mais non confirmée. Vérifie l'onglet TESTS dans Google Sheets.`, !ok);
  }

  function resetTest() {
    $("testForm").reset();
    editingTest = null;
    $("editBanner").classList.add("hidden");
    $("submitTest").textContent = "Enregistrer le test";
    $("testDate").value = new Date().toISOString().slice(0,10);
    ["thermalMD","thermalCD","elasticMD","elasticCD","residualMD","residualCD"].forEach(id => $(id).textContent="—");
    $("laizeWarning").classList.add("hidden");
    $("testIdPreview").textContent = "Généré à l'enregistrement";
    setMessage("testMessage","");
    updateAxisLabels();
  }

  function updateFrameAxisLabels() {
    const fw = num("frameW"), fh = num("frameH");
    const opts = $("calcOrientation").options;
    const f = v => Number.isFinite(v) ? ` (${v} cm)` : "";
    opts[0].textContent = `La largeur du cadre${f(fw)}`;
    opts[1].textContent = `La hauteur du cadre${f(fh)}`;
    const o = $("calcOrientation").value;
    const wAxis = o === "vertical" ? "CD" : "MD", hAxis = o === "vertical" ? "MD" : "CD";
    const txt = a => a === "CD" ? "CD · en travers (laize)" : "MD · sens de déroulement";
    [["badge_frameW",wAxis],["badge_frameH",hAxis]].forEach(([id,a]) => { const el=$(id); el.textContent=txt(a); el.className="axis-badge "+a.toLowerCase(); });
    $("frameAxisHint").textContent = `La ${o === "vertical" ? "largeur" : "hauteur"} du cadre traverse la bobine (sens transversal, CD) ; la ${o === "vertical" ? "hauteur" : "largeur"} avance dans le sens de déroulement (MD).`;
  }

  function setResultAxes(wAxis, hAxis) {
    const txt = a => a === "CD" ? "CD · en travers" : "MD · sens de déroulement";
    [["outWAxis",wAxis],["outHAxis",hAxis]].forEach(([id,a]) => {
      const el = $(id);
      el.textContent = a ? txt(a) : "";
      el.className = "axis-badge" + (a ? " " + a.toLowerCase() : "");
    });
  }

  function renderCalculation() {
    updateFrameAxisLabels();
    if (!$("calcTestSelect").value) {
      $("outW").textContent = $("outH").textContent = "—";
      $("outWPercent").textContent = $("outHPercent").textContent = "Choisir un test enregistré";
      $("outWCoef").textContent = $("outHCoef").textContent = ""; setResultAxes(null,null);
      $("calcBreakdown").textContent = "Choisis d'abord un test de bobine : ses coefficients thermiques et son élasticité sont nécessaires au calcul.";
      $("rollWarning").classList.add("hidden");
      lastCalculation = null;
      return;
    }
    const frameW = num("frameW"), frameH = num("frameH");
    const kMD = num("calcKMD"), kCD = num("calcKCD");
    const elMD = num("calcElMD"), elCD = num("calcElCD");
    const bleed = num("bleed");
    const orientation = $("calcOrientation").value;
    if (![frameW,frameH,kMD,kCD,elMD,elCD,bleed].every(Number.isFinite) ||
        !validPositive(frameW) || !validPositive(frameH) || !validPositive(kMD) ||
        !validPositive(kCD) || elMD < 0 || elCD < 0 || bleed < 0) {
      $("outW").textContent = $("outH").textContent = "—";
      $("outWPercent").textContent = $("outHPercent").textContent = "Paramètres à vérifier";
      $("outWCoef").textContent = $("outHCoef").textContent = ""; setResultAxes(null,null);
      $("rollWarning").classList.add("hidden");
      lastCalculation = null;
      return;
    }
    const axes = orientationAxes(orientation);
    const kWidth = axisValue(axes.width,kMD,kCD);
    const kHeight = axisValue(axes.height,kMD,kCD);
    // Élasticité : le tissu est imprimé plus petit puis tendu au montage (allongement mesuré au test).
    const elWidth = 1 + axisValue(axes.width,elMD,elCD)/100;
    const elHeight = 1 + axisValue(axes.height,elMD,elCD)/100;
    // Le fond perdu est une cible FINALE (tissu tendu) : intégré avant le calcul inverse.
    const finalTargetW = frameW + 2*(bleed/10);
    const finalTargetH = frameH + 2*(bleed/10);
    const outW = finalTargetW / (kWidth * elWidth);
    const outH = finalTargetH / (kHeight * elHeight);
    const correctionW = (outW/frameW - 1)*100;
    const correctionH = (outH/frameH - 1)*100;
    const coefW = outW/frameW, coefH = outH/frameH;
    $("outW").textContent = `${outW.toFixed(2)} cm`;
    $("outH").textContent = `${outH.toFixed(2)} cm`;
    $("outWPercent").textContent = `Correction vs gorge : ${pct(correctionW)}`;
    $("outHPercent").textContent = `Correction vs gorge : ${pct(correctionH)}`;
    $("outWCoef").textContent = `Coefficient de correction : ${coefW.toFixed(4)}`;
    $("outHCoef").textContent = `Coefficient de correction : ${coefH.toFixed(4)}`;
    setResultAxes(axes.width, axes.height);
    $("calcBreakdown").textContent =
      `Cible finale (tissu tendu, fond perdu inclus) : ${finalTargetW.toFixed(2)} × ${finalTargetH.toFixed(2)} cm. `+
      `Largeur = axe ${axes.width}, hauteur = axe ${axes.height}. `+
      `Coefficient thermique : ${kWidth.toFixed(4)} / ${kHeight.toFixed(4)} · élasticité : ${elWidth.toFixed(4)} / ${elHeight.toFixed(4)}. `+
      `Formule : cible ÷ (coefficient thermique × coefficient d'élasticité).`;
    // Contrôle laize : la dimension transversale (CD) doit rentrer dans la bobine.
    const test = historyData.find(t => t.testId === $("calcTestSelect").value);
    const roll = test ? Number(test.rollWidth) : NaN;
    const cdDim = axes.width === "CD" ? outW : outH;
    const rw = $("rollWarning");
    if (validPositive(roll) && cdDim > roll) {
      rw.textContent = `Attention : la dimension transversale à imprimer (${cdDim.toFixed(2)} cm) dépasse la laize de la bobine (${roll.toFixed(2)} cm). Changer l'orientation ou la bobine.`;
      rw.classList.remove("hidden");
    } else rw.classList.add("hidden");
    lastCalculation = {
      type:"calculation", calculationId:makeId(), createdAt:new Date().toISOString(),
      selectedTestId:$("calcTestSelect").value || "",
      orientation, frameWidth:frameW, frameHeight:frameH, bleedPerSideMm:bleed,
      printerScalePercent:0, sewKMD:1, sewKCD:1, thermalKMD:kMD, thermalKCD:kCD,
      elasticMDPct:elMD, elasticCDPct:elCD, tensionPct:100,
      illustratorWidth:outW, illustratorHeight:outH,
      correctionWidthPercent:correctionW, correctionHeightPercent:correctionH,
      correctionWidthCoef:coefW, correctionHeightCoef:coefH,
      widthAxis:axes.width, heightAxis:axes.height
    };
  }

  function loadTestIntoCalculator(test) {
    $("calcKMD").value = Number(test.thermalKMD).toFixed(4);
    $("calcKCD").value = Number(test.thermalKCD).toFixed(4);
    $("calcElMD").value = hasVal(test.elasticMDPct) ? Number(test.elasticMDPct).toFixed(2) : 0;
    $("calcElCD").value = hasVal(test.elasticCDPct) ? Number(test.elasticCDPct).toFixed(2) : 0;
    $("elasticNote").textContent = staleBackend ? STALE_MSG : (hasVal(test.elasticMDPct) || hasVal(test.elasticCDPct))
      ? "🔒 Valeurs issues du test sélectionné, non modifiables."
      : "🔒 Aucune élasticité enregistrée pour ce test (non mesurée) : élasticité à 0. Refaire le test pour l'inclure.";
    renderCalculation();
  }

  function jsonp(url) {
    return new Promise((resolve,reject) => {
      const callback = `duoCallback_${Date.now()}_${Math.floor(Math.random()*10000)}`;
      const script = document.createElement("script");
      const timer = setTimeout(() => { cleanup(); reject(new Error("Délai dépassé lors de la lecture de Google Sheets.")); }, 15000);
      function cleanup(){ clearTimeout(timer); delete window[callback]; script.remove(); }
      window[callback] = data => { cleanup(); resolve(data); };
      script.onerror = () => { cleanup(); reject(new Error("Impossible de lire Google Sheets. Vérifie le déploiement Apps Script.")); };
      script.src = `${url}?action=list&callback=${callback}&_=${Date.now()}`;
      document.body.appendChild(script);
    });
  }

  async function refreshHistory() {
    if (!apiReady()) {
      $("historyBody").innerHTML = '<tr><td colspan="14" class="empty">Configure l’URL Apps Script dans config.js pour charger l’historique.</td></tr>';
      return;
    }
    $("historyCount").textContent = "Chargement…";
    try {
      const response = await jsonp(cfg.APPS_SCRIPT_URL);
      if (!response || !response.ok) throw new Error(response?.error || "Réponse invalide.");
      const server = response.tests || [];
      staleBackend = server.length > 0 && !("paperWidth" in server[0]);
      historyData = mergeServer(server);
      renderHistory();
      populateTestSelect();
      if (staleBackend) {
        $("historyCount").textContent = STALE_MSG;
        $("elasticNote").textContent = STALE_MSG;
      }
    } catch (err) {
      $("historyCount").textContent = "Erreur de connexion";
      $("historyBody").innerHTML = `<tr><td colspan="14" class="empty">${escapeHtml(err.message)}</td></tr>`;
    }
  }

  function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  }

  function renderHistory() {
    const query = $("historySearch").value.toLowerCase().trim();
    const rows = historyData.filter(t => [t.testId,t.fabric,t.supplier,t.testDate].join(" ").toLowerCase().includes(query));
    $("historyCount").textContent = `${rows.length} test(s)`;
    const m = v => hasVal(v) ? String(Number(v)) : "—";
    const meas = (r,p,l) => `${m(r)} / ${m(p)} / ${m(l)}`;
    $("historyBody").innerHTML = rows.length ? rows.map(t => `<tr>
      <td>${escapeHtml(t.testId)}</td><td>${escapeHtml(t.testDate)}</td>
      <td>${escapeHtml(t.fabric)}</td><td>${escapeHtml(t.supplier)}</td>
      <td>${fmt(Number(t.rollWidth),1)} cm</td>
      <td>${fmt(Number(t.thermalVariationMD))}%</td><td>${fmt(Number(t.thermalVariationCD))}%</td>
      <td class="meas">${meas(t.elasticMDRest,t.elasticMDPull,t.elasticMDRelease)}</td><td>${fmtPct(t.elasticMDPct)}</td><td>${fmtPct(t.residualMDPct)}</td>
      <td class="meas">${meas(t.elasticCDRest,t.elasticCDPull,t.elasticCDRelease)}</td><td>${fmtPct(t.elasticCDPct)}</td><td>${fmtPct(t.residualCDPct)}</td>
      <td><div class="row-actions"><button type="button" class="mini-btn" data-act="edit" data-id="${escapeHtml(t.testId)}">Modifier</button><button type="button" class="mini-btn danger" data-act="delete" data-id="${escapeHtml(t.testId)}">Supprimer</button></div></td>
    </tr>`).join("") : '<tr><td colspan="14" class="empty">Aucun résultat.</td></tr>';
  }

  function populateTestSelect() {
    const select = $("calcTestSelect");
    const current = select.value;
    select.innerHTML = '<option value="">Choisir une bobine / un test…</option>' +
      historyData.map(t => `<option value="${escapeHtml(t.testId)}">${escapeHtml(t.fabric)} · ${escapeHtml(t.supplier)} · ${escapeHtml(t.testId)}</option>`).join("");
    if (historyData.some(t => t.testId === current)) select.value = current;
  }

  function switchView(viewId) {
    document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active",b.dataset.view===viewId));
    document.querySelectorAll(".view").forEach(v => v.classList.toggle("active",v.id===viewId));
    if (viewId==="historyView" || viewId==="calcView") refreshHistory();
  }

  function downloadCsv() {
    const headers = ["testId","testDate","fabric","supplier","rollWidth","orientation","paperWidth","paperLength","afterWidth","afterLength","thermalKMD","thermalKCD","thermalVariationMD","thermalVariationCD"];
    const lines = [headers.join(";"), ...historyData.map(t=>headers.map(h=>String(t[h]??"").replace(/;/g,",")).join(";"))];
    const blob = new Blob(["\uFEFF"+lines.join("\n")],{type:"text/csv;charset=utf-8"});
    const a = document.createElement("a"); a.href=URL.createObjectURL(blob); a.download="DUO_historique_tests.csv"; a.click(); URL.revokeObjectURL(a.href);
  }

  document.querySelectorAll(".tab").forEach(b => b.addEventListener("click",()=>switchView(b.dataset.view)));
  ["testOrientation","paperW","paperH","afterW","afterH","rollWidth"].forEach(id => $(id).addEventListener("input",calculateThermal));
  ["restMD","pullMD","releaseMD"].forEach(id => $(id).addEventListener("input",()=>calculateElastic("MD")));
  ["restCD","pullCD","releaseCD"].forEach(id => $(id).addEventListener("input",()=>calculateElastic("CD")));
  $("testForm").addEventListener("submit",async e=>{
    e.preventDefault(); setMessage("testMessage","Préparation de l'enregistrement…");
    try {
      const payload = readTestForm();
      const isUpdate = payload.type === "test_update";
      if (isUpdate && staleBackend) throw new Error(STALE_MSG);
      $("testIdPreview").textContent = payload.testId;
      await saveToSheet(payload);
      upsertLocal(payload);
      if (isUpdate) {
        resetTest(); switchView("historyView");
        setMessage("historyMessage",`Mise à jour envoyée pour ${payload.testId}. Vérification…`);
        const ok = await pollServer(tests => tests.some(t => t.testId === payload.testId && String(t.updatedAt||"") === payload.updatedAt));
        setMessage("historyMessage", ok ? `Test ${payload.testId} mis à jour et confirmé dans Google Sheets.` : `Mise à jour envoyée pour ${payload.testId}, mais non confirmée. Vérifie la ligne dans Google Sheets.`, !ok);
      } else {
        setMessage("testMessage",`Envoi effectué pour ${payload.testId}. Vérification dans Google Sheets…`);
        const ok = await pollServer(tests => tests.some(t => t.testId === payload.testId));
        setMessage("testMessage", ok
          ? `Test ${payload.testId} enregistré et confirmé dans Google Sheets.`
          : `Envoi effectué pour ${payload.testId}, mais non confirmé. Vérifie la ligne dans Google Sheets.`, !ok);
      }
    } catch(err) { setMessage("testMessage",err.message,true); }
  });
  $("cancelEdit").addEventListener("click",()=>{ resetTest(); switchView("historyView"); });
  $("historyBody").addEventListener("click",e=>{
    const btn = e.target.closest("button[data-act]");
    if (!btn) return;
    if (btn.dataset.act === "edit") startEdit(btn.dataset.id);
    else if (btn.dataset.act === "delete") deleteTest(btn.dataset.id);
  });
  $("resetTest").addEventListener("click",resetTest);
  ["frameW","frameH","calcOrientation","bleed"].forEach(id=>$(id).addEventListener("input",renderCalculation));
  $("calcTestSelect").addEventListener("change",()=>{
    const test=historyData.find(t=>t.testId===$("calcTestSelect").value);
    if(test) loadTestIntoCalculator(test);
    else {
      $("calcKMD").value = 1; $("calcKCD").value = 1; $("calcElMD").value = 0; $("calcElCD").value = 0;
      renderCalculation();
    }
  });
  $("copyCalc").addEventListener("click",()=>{
    if(!lastCalculation) return setMessage("calcMessage","Renseigne les paramètres du calcul.",true);
    const c=lastCalculation;
    const text=`DUO TEXTILE CALCULATOR\nTest : ${c.selectedTestId}\nCoefficients thermiques : MD ${Number(c.thermalKMD).toFixed(4)} / CD ${Number(c.thermalKCD).toFixed(4)}\nÉlasticité : MD ${c.elasticMDPct} % / CD ${c.elasticCDPct} %\nOrientation : ${c.orientation}\nCadre entre gorges : ${c.frameWidth} x ${c.frameHeight} cm\nFond perdu final : ${c.bleedPerSideMm} mm/côté\nDimensions Illustrator : ${c.illustratorWidth.toFixed(2)} x ${c.illustratorHeight.toFixed(2)} cm\nAxes : largeur = ${c.widthAxis} / hauteur = ${c.heightAxis}\nCorrections : largeur ${c.correctionWidthPercent.toFixed(2)} % (coef. ${c.correctionWidthCoef.toFixed(4)}) / hauteur ${c.correctionHeightPercent.toFixed(2)} % (coef. ${c.correctionHeightCoef.toFixed(4)})`;
    navigator.clipboard.writeText(text).then(()=>setMessage("calcMessage","Résultats copiés.")).catch(()=>setMessage("calcMessage","Copie non disponible dans ce navigateur.",true));
  });
  $("saveCalc").addEventListener("click",async()=>{
    if(!lastCalculation) return setMessage("calcMessage","Renseigne les paramètres du calcul.",true);
    try { await saveToSheet(lastCalculation); setMessage("calcMessage","Calcul envoyé. Vérifie l'onglet CALCULS dans Google Sheets."); }
    catch(err){ setMessage("calcMessage",err.message,true); }
  });
  $("refreshHistory").addEventListener("click",refreshHistory);
  $("historySearch").addEventListener("input",renderHistory);

  $("testDate").value = new Date().toISOString().slice(0,10);
  $("bleed").value = cfg.DEFAULT_BLEED_MM ?? 5;
  $("testIdPreview").textContent = "Généré à l'enregistrement";
  $("appVersion").textContent = "Version 1.2 · Prototype";
  updateAxisLabels();
  renderCalculation();
  refreshHistory();
})();
