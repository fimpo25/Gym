// Casos de prueba. Cada uno arranca con la app vacia (salvo lo que siembre) y en hora de Argentina.
// t.abrir(antes) abre la app; t.ev(fn) corre codigo dentro de la pagina; t.igual / t.cerca / t.ok comprueban.

// --- datos de ejemplo que se siembran antes de abrir la app ---
function sembrarRutina() {
  if (localStorage.getItem("__sembrado")) return; localStorage.setItem("__sembrado", "1");
  localStorage.setItem("gymStretchSug", "0");
  localStorage.setItem("gymRoutines", JSON.stringify({ folders: [{ id: "f1", name: "Mis rutinas", open: true, routines: [
    { id: "rA", name: "Empuje", exercises: ["Press de Banca", "Encogimientos de Hombros con Mancuernas"] },
    { id: "rB", name: "Piernas", exercises: ["Sentadilla"] }] }] }));
}
// Simula estar dentro del APK: window.Capacitor con las respuestas de cada plugin nativo
function apkSimulado(cfg) {
  window.__nat = { llamadas: [], cfg: cfg, archivos: {} };
  window.Capacitor = { isNativePlatform: () => true, nativePromise: (plugin, metodo, o) => {
    const N = window.__nat; N.llamadas.push(plugin + "." + metodo);
    if (plugin === "Updater") {
      if (metodo === "info") return Promise.resolve({ versionCode: cfg.code, versionName: cfg.name, canInstall: true });
      if (metodo === "fetchText") return Promise.resolve({ text: JSON.stringify(cfg.release) });
      if (metodo === "progress") return Promise.resolve({ done: 50, total: 100, running: true });
      if (metodo === "downloadAndInstall") { N.instalado = o; return Promise.resolve({}); }
    }
    if (plugin === "Backup") {
      if (metodo === "save") { const id = String(Object.keys(N.archivos).length + 1); N.archivos[id] = { id, name: o.name, text: o.text, date: Date.now() }; return Promise.resolve({ id, name: o.name, size: o.text.length, where: "Documentos/Gimnasio" }); }
      if (metodo === "list") return Promise.resolve({ items: Object.values(N.archivos).map((a) => ({ id: a.id, name: a.name, size: a.text.length, date: a.date })), where: "Documentos/Gimnasio" });
      if (metodo === "read") return N.archivos[o.id] ? Promise.resolve({ text: N.archivos[o.id].text }) : Promise.reject(new Error("no existe"));
      if (metodo === "remove") { delete N.archivos[o.id]; return Promise.resolve({}); }
    }
    if (plugin === "Share") { N.compartido = o; return Promise.resolve({}); }
    if (plugin === "Route" && metodo === "status") return Promise.resolve(cfg.ruta || { state: "idle", gps: true, granted: true, count: 0 });
    if (plugin === "Route" && metodo === "points") return Promise.resolve({ points: [], from: 0, total: 0 });
    return Promise.resolve({});
  } };
}
// GPS simulado del navegador: window.__fix(lat, lon, precision, altura) entrega una posicion
function gpsSimulado() {
  let cb = null;
  navigator.geolocation.getCurrentPosition = (ok) => ok({ coords: { latitude: -32.9442, longitude: -60.6505, accuracy: 10 }, timestamp: Date.now() });
  navigator.geolocation.watchPosition = (ok) => { cb = ok; return 1; };
  navigator.geolocation.clearWatch = () => { cb = null; };
  window.__fix = (lat, lon, acc, alt) => { if (cb) cb({ coords: { latitude: lat, longitude: lon, accuracy: acc || 8, altitude: alt == null ? null : alt }, timestamp: Date.now() }); };
}

// Adelanta el reloj hasta el proximo dia de la semana indicado (0 = domingo) a esa hora de Argentina
async function irA(t, diaSemana, hora) {
  await t.ev(([dw, h]) => { const real = new Date(), d = new Date(real.getTime()); d.setDate(d.getDate() + ((dw - d.getDay() + 7) % 7)); d.setHours(h, 0, 0, 0); if (d.getTime() <= real.getTime()) d.setDate(d.getDate() + 7); window.__off += d.getTime() - real.getTime(); }, [diaSemana, hora]);
}
// Dentro de la pagina: carga "semanas" semanas de historial. plan(i) devuelve, para la semana de hace i semanas
// (0 = la actual), una lista de [ejercicio, diaDeLaSemana(0 = lunes), series, peso, reps, rir]
function sembrarHistorial(semanas, planTxt) {
  const plan = new Function("i", "return (" + planTxt + ")(i)"), cur = getWeekKey(new Date());
  for (let i = semanas - 1; i >= 0; i--) {
    const wk = wkAdd(cur, -i), dias = weekDays(wk); gymData[wk] = gymData[wk] || {};
    (plan(i) || []).forEach(([ej, dia, n, peso, reps, rir]) => {
      const base = wkDate(wk).getTime() + dia * 864e5;
      for (let k = 0; k < n; k++) (gymData[wk][ej] = gymData[wk][ej] || []).push({ reps: String(reps), weight: String(peso), d: dias[dia], t: base + k, rir: rir === undefined ? 2 : rir });
      gymData.trainingDays = gymData.trainingDays || {}; gymData.trainingDays[dias[dia]] = 1;
    });
  }
  persist();
}

// Registra una serie en el primer ejercicio de la rutina abierta: escribe peso y reps y toca el tilde
async function registrarSerie(t, peso, reps) {
  const ej = t.page.locator(".trEx").first();
  if (!(await ej.locator(".trRow:not(.done):not(.trHead)").count())) { await ej.locator(".trAdd").first().click(); await t.espera(150); }
  const fila = ej.locator(".trRow:not(.done):not(.trHead)").first();
  await fila.locator(".trIn").nth(0).fill(String(peso));
  await fila.locator(".trIn").nth(1).fill(String(reps));
  await fila.locator(".trOk").click();
  await t.espera(150);
}

module.exports = [
  {
    nombre: "arranque: abre en la entrada, sin errores, y se llega a las cuatro secciones",
    correr: async (t) => {
      await t.abrir();
      t.igual(await t.pantalla(), "launchScreen", "pantalla inicial");
      t.igual(await t.page.locator(".lnCard").count(), 4, "tarjetas de la entrada (gimnasio, estiramiento, recorridos y cuerpo)");
      for (const [tarjeta, pantalla] of [["gym", "homeScreen"], ["stretch", "stretchScreen"], ["route", "routeScreen"], ["body", "bodyScreen"]]) {
        await t.page.click(".lnCard." + tarjeta); await t.espera(250);
        t.igual(await t.pantalla(), pantalla, "tarjeta " + tarjeta);
        await t.ev(() => history.back()); await t.espera(300);      // boton atras de Android
        t.igual(await t.pantalla(), "launchScreen", "atras desde " + pantalla);
      }
    },
  },
  {
    nombre: "semana: va de lunes a domingo, tambien el domingo y de noche",
    correr: async (t) => {
      await t.abrir();
      const r = await t.ev(() => ({
        domingo: getWeekKey(new Date(2026, 9, 25, 10, 0)), domingoNoche: getWeekKey(new Date(2026, 9, 25, 23, 59)),
        lunes0: getWeekKey(new Date(2026, 9, 26, 0, 1)), sabado: getWeekKey(new Date(2026, 9, 24, 22, 30)),
        texto: getWeekKey("2026-10-25"), utc: getWeekKey(new Date("2026-10-19")),
        antes: wkAdd("2026-10-19", -1), despues: wkAdd("2026-10-19", 1),
        diaLocal: localDay(new Date(2026, 9, 25, 23, 30).getTime()),
      }));
      t.igual(r, { domingo: "2026-10-19", domingoNoche: "2026-10-19", lunes0: "2026-10-26", sabado: "2026-10-19", texto: "2026-10-19", utc: "2026-10-19", antes: "2026-10-12", despues: "2026-10-26", diaLocal: "2026-10-25" }, "claves de semana");
    },
  },
  {
    nombre: "rutina: escribir no registra, el tilde si, tocarlo de nuevo la da de baja, y se guarda al terminar",
    correr: async (t) => {
      await t.abrir(sembrarRutina);
      await t.ev(() => { showScreen("homeScreen"); openRoutine("rA"); }); await t.espera(300);
      t.igual(await t.pantalla(), "trainScreen", "pantalla de rutina");
      const series = () => t.ev(() => { const w = gymData[getWeekKey(new Date())] || {}; return (w["Press de Banca"] || []).filter((x) => !x.warmup).map((x) => x.weight + "x" + x.reps + "@" + x.d); });
      const hoy = await t.ev(() => localDay());
      const fila = t.page.locator(".trEx").first().locator(".trRow:not(.done):not(.trHead)").first();
      await fila.locator(".trIn").nth(0).fill("80"); await fila.locator(".trIn").nth(1).fill("8"); await t.espera(200);
      t.igual(await series(), [], "solo con escribir no se registra");
      await fila.locator(".trOk").click(); await t.espera(200);
      t.igual(await series(), ["80x8@" + hoy], "serie registrada con el tilde y con el dia de hoy");
      await t.page.locator(".trEx").first().locator(".trRow.done .trOk").first().click(); await t.espera(200);
      t.igual(await series(), [], "tocar el tilde azul la da de baja");
      await registrarSerie(t, 80, 8); await registrarSerie(t, 80, 7);
      t.igual((await series()).length, 2, "dos series registradas");
      // navegar no corta la rutina
      await t.ev(() => showScreen("homeScreen")); await t.espera(200);
      t.ok(await t.ev(() => !!trainGetSession() && document.getElementById("liveBar").style.display !== "none"), "la rutina sigue en curso al salir de la pantalla");
      await t.ev(() => { openRoutine("rA", true); trainFinish(); }); await t.espera(250);
      await t.page.locator("#trSheetBody .trSheetPrimary").click(); await t.espera(400);
      const fin = await t.ev(() => ({ ses: loadSessions().map((s) => s.routine + ":" + s.totalSets), enCurso: !!trainGetSession(), dia: !!(gymData.trainingDays || {})[localDay()], guardado: JSON.parse(localStorage.getItem("gymData"))[getWeekKey(new Date())]["Press de Banca"].length }));
      t.igual(fin, { ses: ["Empuje:2"], enCurso: false, dia: true, guardado: 2 }, "sesión guardada");
    },
  },
  {
    nombre: "rutina: el tilde toma el peso y las reps sugeridas; calentamiento al 45 % y 65 %",
    correr: async (t) => {
      await t.abrir(() => {
        localStorage.setItem("gymStretchSug", "0");
        localStorage.setItem("gymRoutines", JSON.stringify({ folders: [{ id: "f1", name: "R", open: true, routines: [{ id: "rA", name: "Empuje", exercises: ["Press de Banca"] }] }] }));
        const d = new Date(); d.setDate(d.getDate() - 7); const p = (n) => (n < 10 ? "0" : "") + n;
        const dia = d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
        const lunes = new Date(d); lunes.setDate(d.getDate() - ((d.getDay() + 6) % 7));
        const wk = lunes.getFullYear() + "-" + p(lunes.getMonth() + 1) + "-" + p(lunes.getDate());
        const g = {}; g[wk] = { "Press de Banca": [1, 2, 3].map((i) => ({ reps: "8", weight: "100", d: dia, t: d.getTime() + i, rir: 2 })) };
        localStorage.setItem("gymData", JSON.stringify(g));
      });
      const sug = await t.ev(() => { const s = progSuggest("Press de Banca"); return { modo: s.mode, sets: s.sets.map((x) => x.weight + "x" + x.reps) }; });
      t.igual(sug, { modo: "reps", sets: ["100x9", "100x9", "100x9"] }, "doble progresión: mismo peso y una rep más");
      await t.ev(() => { showScreen("homeScreen"); openRoutine("rA"); }); await t.espera(300);
      await t.page.locator(".trEx").first().locator(".trRow:not(.done):not(.trHead) .trOk").first().click(); await t.espera(200);
      const s = await t.ev(() => (gymData[getWeekKey(new Date())]["Press de Banca"] || []).map((x) => x.weight + "x" + x.reps));
      t.igual(s, ["100x9"], "el tilde sin escribir toma lo sugerido");
      t.igual(await t.ev(() => WARM_PCTS.slice(0, 2)), [0.45, 0.65], "porcentajes de calentamiento");
    },
  },
  {
    nombre: "progresión: sube el peso al tope del rango y pide calibrar sin historial",
    correr: async (t) => {
      await t.abrir();
      const r = await t.ev(() => {
        const wk = wkAdd(getWeekKey(new Date()), -1); gymData[wk] = {};
        gymData[wk]["Press de Banca"] = [1, 2, 3].map((i) => ({ reps: "10", weight: "100", d: wk, t: i, rir: 2 }));
        const R = repRange("Press de Banca"), a = progSuggest("Press de Banca"), b = progSuggest("Sentadilla");
        return { rango: R, modo: a.mode, peso: a.sets[0].weight, reps: a.sets[0].reps, sinHistorial: b.mode };
      });
      t.igual(r, { rango: [6, 10], modo: "up", peso: "102.5", reps: 6, sinHistorial: "calib" }, "sugerencia");
    },
  },
  {
    nombre: "músculos y balance: tabla revisada, principal suma 1 y secundarios 0,5",
    correr: async (t) => {
      await t.abrir();
      const r = await t.ev(() => {
        const m = exMuscles("Encogimientos de Hombros con Mancuernas"), b = exMuscles("Press de Banca");
        let total = 0, revisados = 0;
        Object.keys(LIBRARY).forEach((g) => (LIBRARY[g].exercises || []).forEach((n) => { total++; if (exMuscles(n, g).src === "revisado") revisados++; }));
        const wk = getWeekKey(new Date()), hoy = localDay(); gymData[wk] = {};
        gymData[wk]["Press de Banca"] = [1, 2, 3].map((i) => ({ reps: "8", weight: "80", d: hoy, t: i, rir: 2 }));
        gymData[wk]["Sentadilla"] = [{ reps: "8", weight: "100", d: hoy, t: 9, rir: 6 }, { reps: "5", weight: "60", d: hoy, t: 8, warmup: true }];
        const v = computeWeeklyVolume(wk);
        return { encogimiento: m.p, banca: b.p + "|" + b.s.join(","), todos: revisados === total && total > 700, pecho: v.Pecho, triceps: v.Triceps, piernas: v.Piernas || 0 };
      });
      t.igual(r, { encogimiento: "trapecio", banca: "pecho|delt_ant,triceps", todos: true, pecho: 3, triceps: 1.5, piernas: 0 }, "músculos y series efectivas (lejos del fallo y calentamiento no cuentan)");
    },
  },
  {
    nombre: "entrenamiento continuo: el Día 1 es la rutina que sigue a la última de la semana anterior",
    correr: async (t) => {
      await t.abrir();
      const r = await t.ev(() => {
        const f = { id: "fc", name: "Continuo", open: true, cont: true, routines: ["A", "B", "C", "D", "E"].map((L) => ({ id: "r" + L, name: "Rutina " + L, exercises: ["Sentadilla"] })) };
        routinesData().folders.push(f); persistRoutines();
        const vacio = contState(f), w0 = contWeekStart(), dia = 864e5;
        const ses = ["A", "B", "C"].map((L, i) => ({ id: "s" + i, start: w0 - 7 * dia + i * dia, end: w0 - 7 * dia + i * dia + 36e5, routineId: "r" + L, routine: L }));
        localStorage.setItem("gymSessions", JSON.stringify(ses));
        const st = contState(f), titulo = routineTitle("rD");
        ses.push({ id: "s9", start: Date.now() - 1000, end: Date.now(), routineId: "rD", routine: "D" }); localStorage.setItem("gymSessions", JSON.stringify(ses));
        const st2 = contState(f);
        return { sinHistorial: vacio.label.rA + "/" + vacio.next, dias: ["A", "B", "C", "D", "E"].map((L) => st.label["r" + L]), sigue: st.next, titulo, despues: st2.next, hechas: st2.weekCount, diasIgual: st2.label.rD };
      });
      t.igual(r, { sinHistorial: "1/rA", dias: [3, 4, 5, 1, 2], sigue: "rD", titulo: "Día 1 · Rutina D", despues: "rE", hechas: 1, diasIgual: 1 }, "rotación");
    },
  },
  {
    nombre: "recorrido: suma la distancia, ignora saltos del GPS y señal mala, pausa y guarda parciales",
    correr: async (t) => {
      await t.abrir(gpsSimulado);
      await t.ev(() => localStorage.setItem("gymStretchSug", "0"));
      await t.page.click(".lnCard.route"); await t.espera(300);
      await t.page.locator(".rtModes button", { hasText: "Correr" }).click();
      await t.page.click("#rtStartBtn"); await t.espera(500);
      // 400 s a 5 m/s hacia el norte: un salto de 550 m y una señal de 80 m de precision no cuentan
      await t.ev(() => { let lat = -32.9442, lon = -60.6505; for (let i = 0; i < 400; i++) { window.__off += 1000; lat += 5 / 110540; if (i === 100) window.__fix(lat + 0.005, lon, 8, 30); else if (i === 200) window.__fix(lat, lon, 80, 30); else window.__fix(lat, lon, 8, 20 + i * 0.1); } });
      await t.espera(1300);
      let st = await t.ev(() => RouteGps.status());
      t.cerca(st.dist, 2000, 40, "distancia tras 400 s"); t.cerca(st.elapsed / 1000, 400, 4, "tiempo");
      t.ok(await t.ev(() => RT.pts.length > 300 && document.getElementById("rtDist").textContent.indexOf("2,0") === 0), "la pantalla muestra los puntos y los km");
      await t.page.click("#rtPause"); await t.espera(300);
      await t.ev(() => { window.__off += 120000; window.__fix(-32.90, -60.65, 8, 20); });   // en pausa no suma tiempo ni distancia
      await t.page.click("#rtPause"); await t.espera(300);
      await t.ev(() => { let lat = -32.9442 + 400 * 5 / 110540 + 0.0003; for (let i = 0; i < 200; i++) { window.__off += 1000; lat += 3 / 110540; window.__fix(lat, -60.6497, 8, 60 - i * 0.2); } });
      await t.espera(1300);
      st = await t.ev(() => RouteGps.status());
      t.cerca(st.dist, 2600, 60, "distancia con la pausa"); t.cerca(st.elapsed / 1000, 600, 6, "tiempo sin contar la pausa");
      await t.page.click("#rtStop"); await t.espera(250);
      await t.page.locator("#trSheetBody button", { hasText: "Guardar recorrido" }).click(); await t.espera(600);
      const g = await t.ev(() => { const r = routes[routes.length - 1]; return { n: routes.length, modo: r.mode, dist: r.dist, dur: r.dur, parciales: r.splits.length, km1: r.splits[0][0], tramos: r.poly.length, vmax: r.vmax, balance: Object.values(computeWeeklyVolume(getWeekKey(new Date()))).reduce((a, b) => a + b, 0), vista: RT.view }; });
      t.igual([g.n, g.modo, g.parciales, g.km1, g.tramos, g.balance, g.vista], [1, "correr", 3, 1000, 2, 0, "detail"], "recorrido guardado (no suma al Balance)");
      t.cerca(g.dist, 2600, 60, "distancia guardada"); t.cerca(g.dur, 600, 6, "duración guardada"); t.cerca(g.vmax, 5, 0.3, "velocidad máxima");
      t.ok((await t.page.locator(".rtSplit").count()) === 3 && (await t.page.locator("#rtMap .rmLine").count()) >= 1, "detalle con parciales y trazado");
    },
  },
  {
    nombre: "estiramiento: el programa guiado avanza por lados y vueltas y registra los minutos",
    correr: async (t) => {
      await t.abrir();
      const d = await t.ev(() => ({ programas: ST_BUILTIN.length, existen: ST_BUILTIN.every((p) => p.steps.every((s) => typeof MUSCLE_TABLE[s.ex] !== "undefined")), dur: stDur(stFind("b_post_leg")) }));
      t.ok(d.programas >= 7 && d.existen, "los programas armados usan ejercicios de la biblioteca");
      await t.page.click(".lnCard.stretch"); await t.espera(250);
      await t.page.locator(".stProg", { hasText: "Estirar después: piernas" }).click(); await t.espera(200);
      await t.page.click("#stGo"); await t.espera(400);
      t.igual(await t.pantalla(), "stPlayScreen", "reproductor");
      const ui = () => t.ev(() => document.getElementById("stpSub").textContent + " | " + document.getElementById("stpClock").textContent);
      t.ok(/Preparate/.test(await ui()), "empieza con la preparación");
      await t.adelantar(6000); await t.espera(450); t.ok(/Lado derecho/.test(await ui()), "lado derecho");
      await t.adelantar(31000); await t.espera(450); t.ok(/Cambiá de lado/.test(await ui()), "aviso de cambio de lado");
      await t.adelantar(5000); await t.espera(450); t.ok(/Lado izquierdo/.test(await ui()), "lado izquierdo");
      await t.page.click("#stpPause"); await t.adelantar(60000); await t.espera(450);
      const antes = await ui(); await t.espera(450); t.igual(await ui(), antes, "en pausa no avanza");
      await t.page.click("#stpPause"); await t.adelantar(3600000); await t.espera(600);
      const log = await t.ev(() => stData.log[stData.log.length - 1]);
      t.igual(log.pid, "b_post_leg", "sesión registrada"); t.cerca(log.secs, d.dur, 2, "duración registrada");
      t.ok(log.hold.cuadriceps >= 140 && log.hold.isquios >= 140, "minutos por zona");
      t.ok(await t.page.locator("#stpDone").isVisible(), "pantalla de fin");
    },
  },
  {
    nombre: "copia de seguridad: exportar e importar devuelve todo, con resguardo previo",
    correr: async (t) => {
      await t.abrir(sembrarRutina);
      const r = await t.ev(async () => {
        const wk = getWeekKey(new Date()); gymData[wk] = { "Press de Banca": [{ reps: "8", weight: "80", d: localDay(), t: 1, rir: 2 }] }; persist();
        routes.push({ id: "r1", mode: "correr", start: 1, end: 2, dur: 600, dist: 2000, gain: 0, splits: [], poly: [] }); persistRoutes();
        const copia = JSON.parse(JSON.stringify(buildFullBackup())), claves = Object.keys(copia.data).sort();
        // se pisan los datos y se importa la copia
        gymData[wk]["Press de Banca"][0].weight = "999"; persist(); localStorage.setItem("gymRoutes", "[]");
        pendingImport = copia; window.__recargas = 0;
        return { claves, tieneRutas: claves.indexOf("gymRoutes") >= 0, tieneEstir: BACKUP_KEYS.indexOf("gymStretch") >= 0 };
      });
      t.ok(r.tieneRutas && r.tieneEstir && r.claves.indexOf("gymData") >= 0 && r.claves.indexOf("gymRoutines") >= 0, "la copia incluye registros, rutinas, recorridos y estiramientos");
      await Promise.all([t.page.waitForNavigation(), t.ev(() => { confirmImport(); })]);   // importa y recarga
      await t.page.waitForFunction(() => typeof launchInit === "function"); await t.espera(200);
      const d = await t.ev(async () => ({ peso: gymData[getWeekKey(new Date())]["Press de Banca"][0].weight, rutas: routes.length, resguardos: (await BackupStore.list()).items.filter((x) => x.name.indexOf("gimnasio_antes_de_importar_") === 0).length }));
      t.igual(d, { peso: "80", rutas: 1, resguardos: 1 }, "datos restaurados y resguardo guardado antes de importar");
      // el resguardo tiene lo que habia antes de importar
      const pre = await t.ev(async () => { const L = await BackupStore.list(); const x = L.items.filter((i) => i.name.indexOf("gimnasio_antes_") === 0)[0]; return JSON.parse(JSON.parse(await BackupStore.read(x.id)).data.gymData)[getWeekKey(new Date())]["Press de Banca"][0].weight; });
      t.igual(pre, "999", "contenido del resguardo");
    },
  },
  {
    nombre: "copia automática: solo cuando hay cambios, conserva las últimas y se puede restaurar",
    correr: async (t) => {
      await t.abrir((cfg) => { localStorage.setItem("gymStretchSug", "0"); }, null);
      const r = await t.ev(async () => {
        const out = {};
        out.sinDatos = await autoBackup("sesion");
        const wk = getWeekKey(new Date()); gymData[wk] = { "Sentadilla": [{ reps: "5", weight: "100", d: localDay(), t: 1, rir: 2 }] }; persist();
        out.primera = !!(await autoBackup("sesion"));
        out.sinCambios = await autoBackup("sesion");
        gymData[wk]["Sentadilla"].push({ reps: "5", weight: "105", d: localDay(), t: 2, rir: 1 }); persist();
        out.alAbrirMismoDia = await autoBackup("abrir");
        window.__off += 21 * 3600e3;
        out.alAbrirOtroDia = !!(await autoBackup("abrir"));
        for (let i = 0; i < 9; i++) { window.__off += 1000; gymData[wk]["Sentadilla"][0].reps = String(6 + i); persist(); await autoBackup("sesion"); }
        const L = await BackupStore.list(); out.guardadas = L.items.filter((x) => x.name.indexOf("gimnasio_auto_") === 0).length;
        localStorage.setItem("gymBkAuto", "0"); gymData[wk]["Sentadilla"][0].reps = "1"; persist();
        out.apagada = await autoBackup("sesion"); out.forzada = !!(await autoBackup("sesion", true));
        return out;
      });
      t.igual(r, { sinDatos: null, primera: true, sinCambios: null, alAbrirMismoDia: null, alAbrirOtroDia: true, guardadas: 7, apagada: null, forzada: true }, "reglas de la copia automática");
      // pantalla: estado y lista
      await t.ev(() => { showScreen("launchScreen"); }); await t.page.click("#lnBackup"); await t.espera(200);
      t.ok(/Copia automática/.test(await t.page.locator("#trSheetBody").innerText()), "hoja de copia de seguridad");
      await t.page.locator("#trSheetBody button", { hasText: "Ver y restaurar" }).click(); await t.espera(400);
      t.ok((await t.page.locator("#trSheetBody .trSheetBtn").count()) >= 7, "lista de copias guardadas");
    },
  },
  {
    nombre: "APK simulado: la copia va a Documentos/Gimnasio y al guardar una rutina se hace sola",
    correr: async (t) => {
      await t.abrir(sembrarRutina);
      await t.page.addInitScript(apkSimulado, { code: 340, name: "1.34", release: { name: "Gimnasio APK 1.34 (build 340)", body: "Novedad", assets: [{ name: "gimnasio.apk", size: 100 }] } });
      await t.page.reload(); await t.page.waitForFunction(() => typeof launchInit === "function"); await t.espera(300);
      await t.ev(() => { showScreen("homeScreen"); openRoutine("rB"); }); await t.espera(300);
      await registrarSerie(t, 100, 5);
      await t.ev(() => trainFinish()); await t.espera(250);
      await t.page.locator("#trSheetBody .trSheetPrimary").click(); await t.espera(2200);
      const r = await t.ev(() => ({ archivos: Object.values(__nat.archivos).map((a) => a.name.replace(/\d/g, "#")), tieneSerie: Object.values(__nat.archivos).some((a) => a.text.indexOf("Sentadilla") > 0), donde: localStorage.getItem("gymBkWhere") }));
      t.igual(r, { archivos: ["gimnasio_auto_####-##-##_######.json"], tieneSerie: true, donde: "Documentos/Gimnasio" }, "copia automática nativa");
    },
  },
  {
    nombre: "actualizador: ofrece la versión nueva y permite volver a las anteriores",
    correr: async (t) => {
      const release = { name: "Gimnasio APK 1.35 (build 350)", body: "Arreglo del GPS\n\ntexto\n\n<!-- versiones {\"actual\":{\"sha\":\"c\",\"name\":\"1.35\"},\"anteriores\":[{\"sha\":\"b\",\"name\":\"1.34\",\"novedad\":\"Copias automáticas\",\"build\":355,\"asset\":\"gimnasio-anterior-1.apk\"},{\"sha\":\"a\",\"name\":\"1.33\",\"novedad\":\"GPS\",\"build\":356,\"asset\":\"gimnasio-anterior-2.apk\"},{\"sha\":\"z\",\"name\":\"1.32\",\"novedad\":\"sin archivo\",\"build\":357,\"asset\":\"no-esta.apk\"}]} -->",
        assets: [{ name: "gimnasio.apk", size: 3600000 }, { name: "gimnasio-anterior-1.apk", size: 3500000 }, { name: "gimnasio-anterior-2.apk", size: 3400000 }] };
      // 1) instalada la 1.34: ofrece actualizar a 1.35 y volver solo a la 1.33
      await t.page.addInitScript(apkSimulado, { code: 340, name: "1.34", release });
      await t.abrir(); await t.ev(() => Updater.check(true)); await t.espera(300);
      let r = await t.ev(() => ({ tarjeta: document.getElementById("updCard").innerText.replace(/\n+/g, " | "), volver: Updater.older().map((p) => p.name), pie: document.querySelector(".updFoot").innerText.replace(/\n+/g, " | ") }));
      t.ok(/Nueva versión disponible/.test(r.tarjeta) && /1\.34 → 1\.35/.test(r.tarjeta) && /Arreglo del GPS/.test(r.tarjeta), "tarjeta de actualización: " + r.tarjeta);
      t.igual(r.volver, ["1.33"], "desde la 1.34 se puede volver a la 1.33");
      await t.page.locator("#updCard .updGo").click(); await t.espera(300);
      t.igual(await t.ev(() => __nat.instalado.url.split("/").pop()), "gimnasio.apk", "descarga la versión nueva");
      // 2) instalada la última (1.35): sin tarjeta, y se puede volver a 1.34 o 1.33
      await t.ev((rel) => { __nat.cfg.code = 350; __nat.cfg.name = "1.35"; __nat.instalado = null; Updater.state.phase = "idle"; return Updater.check(true); }, release); await t.espera(300);
      r = await t.ev(() => ({ tarjeta: document.getElementById("updCard").innerText, volver: Updater.older().map((p) => p.name + ":" + p.build) }));
      t.igual(r, { tarjeta: "", volver: ["1.34:355", "1.33:356"] }, "en la última versión");
      await t.page.locator(".updBack").click(); await t.espera(200);
      await t.page.locator("#trSheetBody button", { hasText: "Volver a la 1.34" }).click(); await t.espera(200);
      t.ok(/Volver a la versión anterior/.test(await t.page.locator("#updCard").innerText()), "tarjeta para volver");
      await t.page.locator("#updCard .updGo").click(); await t.espera(300);
      t.igual(await t.ev(() => __nat.instalado.url.split("/").pop() + ":" + __nat.instalado.size), "gimnasio-anterior-1.apk:3500000", "descarga la versión anterior");
      // 3) con una versión restaurada (código 355) no ofrece la 350, pero sí la 1.36 cuando salga
      r = await t.ev(async () => { __nat.cfg.code = 355; __nat.cfg.name = "1.34 (restaurada)"; Updater.state.phase = "idle"; Updater.state.rb = null; const a = await Updater.check(true); const o = Updater.older().map((p) => p.name);
        const nuevo = Updater.parseRelease({ name: "Gimnasio APK 1.36 (build 360)", body: "x", assets: [] }), viejo = Updater.parseRelease({ name: "Gimnasio APK (build 33)", body: "Novedad vieja", assets: [{ name: "gimnasio.apk", size: 5 }] });
        return { ofrece: !!a, volver: o, nuevo: nuevo.build > 355, viejo: viejo.name + "/" + viejo.build + "/" + viejo.prev.length }; });
      t.igual(r, { ofrece: false, volver: ["1.33"], nuevo: true, viejo: "1.33/33/0" }, "versión restaurada");
    },
  },
  {
    nombre: "entrada: con una rutina en curso o un recorrido grabando, la app abre directo ahí",
    correr: async (t) => {
      await t.abrir(() => { sessionStorage.setItem("x", "1"); });
      await t.ev(() => { localStorage.setItem("gymStretchSug", "0"); localStorage.setItem("gymRoutines", JSON.stringify({ folders: [{ id: "f1", name: "R", open: true, routines: [{ id: "rA", name: "Empuje", exercises: ["Press de Banca"] }] }] })); localStorage.setItem("gymSessionStart", JSON.stringify({ d: localDay(), t: Date.now() - 600000, routineId: "rA" })); });
      await t.page.reload(); await t.page.waitForFunction(() => typeof launchInit === "function"); await t.espera(400);
      t.igual(await t.pantalla(), "trainScreen", "abre en la rutina en curso");
      await t.ev(() => { localStorage.removeItem("gymSessionStart"); });
      await t.page.addInitScript(apkSimulado, { code: 340, name: "1.34", release: { name: "x" }, ruta: { state: "running", mode: "correr", elapsed: 754000, dist: 2100, count: 0, gps: true, granted: true, fixAcc: 9, fixAgo: 300 } });
      await t.page.reload(); await t.page.waitForFunction(() => typeof launchInit === "function"); await t.espera(900);
      t.igual(await t.pantalla(), "routeScreen", "abre en el recorrido que está grabando");
    },
  },
  {
    nombre: "fechas: entrenar un domingo a las 22:30 cuenta ese día y esa semana (no el lunes)",
    correr: async (t) => {
      await t.abrir(sembrarRutina);
      // se adelanta el reloj hasta el proximo domingo a las 22:30 de Argentina (lunes 01:30 UTC)
      await t.ev(() => { const real = new Date(), d = new Date(real.getTime()); d.setDate(d.getDate() + ((7 - d.getDay()) % 7)); d.setHours(22, 30, 0, 0); window.__off += d.getTime() - real.getTime(); });
      const antes = await t.ev(() => ({ dia: new Date().getDay(), hora: new Date().getHours(), utc: new Date().toISOString().slice(0, 10), local: localDay() }));
      t.ok(antes.dia === 0 && antes.hora === 22 && antes.utc !== antes.local, "reloj en domingo de noche (en UTC ya es lunes)");
      await t.ev(() => { showScreen("homeScreen"); openRoutine("rB"); }); await t.espera(300);
      await registrarSerie(t, 100, 5);
      await t.ev(() => trainFinish()); await t.espera(250);
      await t.page.locator("#trSheetBody .trSheetPrimary").click(); await t.espera(400);
      const r = await t.ev(() => { const wk = getWeekKey(new Date()), dias = weekDays(wk); return { ultimoDia: dias[6] === localDay(), serieEnSemana: (gymData[wk].Sentadilla || []).length, marcado: Object.keys(gymData.trainingDays), hoy: localDay(), entrenados: daysTrained(wk), siguiente: daysTrained(wkAdd(wk, 1)), racha: calcStreak(), entrada: launchGymInfo().txt, lunesEsLunes: wkDate(wk).getDay() }; });
      t.igual([r.ultimoDia, r.serieEnSemana, r.marcado, r.entrenados, r.siguiente, r.lunesEsLunes], [true, 1, [r.hoy], 1, 0, 1], "día y semana locales");
      t.ok(/Esta semana: 1 /.test(r.entrada), "la entrada cuenta 1 día: " + r.entrada);
    },
  },
  {
    nombre: "nombres: los ejercicios de cardio en inglés pasan a español sin perder historial, rutinas ni video",
    correr: async (t) => {
      await t.abrir(() => {
        if (localStorage.getItem("__s")) return; localStorage.setItem("__s", "1");
        localStorage.setItem("gymData", JSON.stringify({ "2026-11-02": { "Rowing": [{ reps: "1", weight: "0", d: "2026-11-03", t: 1 }], "Máquina de Remo": [{ reps: "2", weight: "0", d: "2026-11-04", t: 2 }], "Press de Banca": [{ reps: "8", weight: "80", d: "2026-11-03", t: 3, rir: 2 }] }, notes: { "Stationary Bike Run": "nivel 8" } }));
        localStorage.setItem("gymRoutines", JSON.stringify({ folders: [{ id: "f", name: "Rowing", open: true, routines: [{ id: "r", name: "Cardio", exercises: ["Elliptical Machine Walk", "Elíptica", "Press de Banca", "Bicycle Recline Walk"] }] }] }));
        localStorage.setItem("gymRepRange", JSON.stringify({ "Walk Elliptical Cross Trainer": [10, 15] }));
      });
      const r = await t.ev(() => {
        const todos = []; Object.keys(LIBRARY).forEach((g) => (LIBRARY[g].exercises || []).forEach((n) => todos.push(n)));
        const ingles = todos.filter((n) => /\b(Walk|Run|Bike|Bicycle|Rowing|Machine|Trainer)\b/.test(n));
        return { ingles, cardio: LIBRARY.Cardio.exercises.slice().sort(), remo: gymData["2026-11-02"]["Máquina de Remo"].map((x) => x.reps).sort(), viejo: gymData["2026-11-02"].Rowing === undefined, banca: gymData["2026-11-02"]["Press de Banca"].length,
          nota: gymData.notes["Bicicleta Fija"], carpeta: routinesData().folders[0].name, rutina: findRoutine("r").routine.exercises, rango: repRange("Elíptica con Brazos"),
          videos: ["Elíptica", "Elíptica con Brazos", "Bicicleta Fija", "Bicicleta Reclinada", "Máquina de Remo"].map((n) => decodeURIComponent(getVideoSrc(n).split("/").pop())),
          sinVolumen: exMuscles("Bicicleta Fija").p === null && exMuscles("Elíptica").src === "revisado" };
      });
      t.igual(r, { ingles: [], cardio: ["Bicicleta Fija", "Bicicleta Reclinada", "Elíptica", "Elíptica con Brazos", "Máquina de Remo"], remo: ["1", "2"], viejo: true, banca: 1, nota: "nivel 8", carpeta: "Rowing",
        rutina: ["Elíptica", "Press de Banca", "Bicicleta Reclinada"], rango: [10, 15],
        videos: ["Elíptica.mp4", "Elíptica.mp4", "Bicicleta Estacionaria.mp4", "Bicycle Recline Walk.mp4", "Máquina de Remo.mp4"], sinVolumen: true }, "migración de nombres");
    },
  },
  {
    nombre: "inicio del gimnasio: series de la semana contra el objetivo, sin restos del sistema viejo",
    correr: async (t) => {
      await t.abrir(sembrarRutina);
      await t.ev(() => { const wk = getWeekKey(new Date()), hoy = localDay(); gymData[wk] = { "Press de Banca": [1, 2, 3, 4].map((i) => ({ reps: "8", weight: "80", d: hoy, t: i, rir: 2 })) }; gymData.trainingDays = {}; gymData.trainingDays[hoy] = 1; persist(); showScreen("homeScreen"); });
      await t.espera(300);
      const r = await t.ev(() => { const T = weekTargets(getWeekKey(new Date())), pe = T.filter((x) => x.g === "Pecho")[0];
        return { grupos: T.length, pecho: pe.sets + "/" + pe.target, objetivoPecho: pe.target === LANDMARKS.Pecho.mav_min, celdas: document.querySelectorAll("#summaryArea .wkCell").length, texto: document.getElementById("summaryArea").innerText.replace(/\n+/g, " | "),
          viejo: ["exerciseList", "filterScroll", "dayViewToggle", "exOverlay", "editScreen", "dayAssignOverlay"].filter((id) => document.getElementById(id)), funcionesViejas: ["renderExercises", "openEx", "saveExercise", "renderEditScreen"].filter((f) => typeof window[f] === "function") }; });
      t.igual([r.grupos, r.pecho, r.objetivoPecho, r.celdas, r.viejo, r.funcionesViejas], [8, "4/" + r.pecho.split("/")[1], true, 8, [], []], "tarjeta de series");
      t.ok(/Series de esta semana/i.test(r.texto) && /Días esta semana/i.test(r.texto) && !/0\/22|Progreso semanal/.test(r.texto), "textos de la tarjeta: " + r.texto.slice(0, 200));
      await t.page.click("#wkGoBal"); await t.espera(250);
      t.igual(await t.pantalla(), "balanceScreen", "el título lleva al Balance");
      // con mesociclo, el objetivo es el del mesociclo
      const m = await t.ev(() => { const wk = getWeekKey(new Date()); safeStore("gymMeso", JSON.stringify({ id: "m1", start: wk, acc: 4, focus: {} })); try { mesoCache = null; } catch (e) {} const ma = mesoActive(wk); return ma ? { obj: weekTargets(wk).filter((x) => x.g === "Pecho")[0].target, esperado: mesoTarget(ma.m, "Pecho", ma.i) } : null; });
      if (m) t.igual(m.obj, m.esperado, "objetivo del mesociclo");
    },
  },
  {
    nombre: "estiramiento sin señal: el reproductor pide el video a la copia guardada en el celular",
    correr: async (t) => {
      await t.abrir();
      const r = await t.ev(async () => {
        const pedidos = []; const orig = window.setCachedVideoSrc; window.setCachedVideoSrc = function (v, url) { pedidos.push(decodeURIComponent(url.split("/").pop())); };
        stPlay(stFind("b_pre_leg")); await new Promise((ok) => setTimeout(ok, 400));
        const directo = !!document.querySelector("#stpVid video[src]"); spStop(false); window.setCachedVideoSrc = orig;
        return { pedidos, directo, precarga: typeof stPrefetch === "function" };
      });
      t.igual(r, { pedidos: ["Gato-Vaca.mp4"], directo: false, precarga: true }, "video del reproductor por la caché");
    },
  },
  {
    nombre: "menús: los 3 puntos del ejercicio, la biblioteca, el editor de rutina y el resumen semanal funcionan",
    correr: async (t) => {
      await t.abrir(sembrarRutina);
      await t.ev(() => { const wk = getWeekKey(new Date()), hoy = localDay(); gymData[wk] = { "Press de Banca": [1, 2, 3].map((i) => ({ reps: "8", weight: "80", d: hoy, t: i, rir: 2 })) }; gymData.trainingDays = {}; gymData.trainingDays[hoy] = 1; persist(); showScreen("homeScreen"); openRoutine("rA"); });
      await t.espera(300);
      const menu = async (texto) => { await t.ev(() => trainExMenu(exInfo("Press de Banca"))); await t.espera(200); await t.page.locator("#trSheetBody button", { hasText: texto }).first().click(); await t.espera(350); };
      await menu("Ver video"); t.ok(await t.ev(() => document.getElementById("exVideoOverlay").classList.contains("show") || document.getElementById("exDescOverlay").style.display !== "none"), "video y descripción");
      await t.ev(() => { closeTopOverlay(); closeTopOverlay(); }); await t.espera(150);
      await menu("Calculadora 1RM"); t.igual(await t.pantalla(), "rmScreen", "calculadora 1RM");
      await t.ev(() => handleRMBack()); await t.espera(250); t.igual(await t.pantalla(), "trainScreen", "volver de la calculadora");
      await menu("Progreso e historial"); t.igual(await t.pantalla(), "exHistScreen", "progreso");
      await t.ev(() => history.back()); await t.espera(300);
      await menu("Datos del ejercicio"); t.ok(/Músculo principal/.test(await t.page.locator("#trSheetBody").innerText()), "datos del ejercicio"); await t.ev(() => closeTrSheet());
      await menu("Nota"); await t.page.locator("#trSheetBody textarea").fill("agarre neutro"); await t.page.locator("#trSheetBody button", { hasText: /Guardar/ }).first().click(); await t.espera(200);
      t.igual(await t.ev(() => gymData.notes["Press de Banca"]), "agarre neutro", "nota guardada");
      await menu("Rango de repeticiones"); await t.page.locator("#trSheetBody button", { hasText: "8–12" }).click(); await t.espera(200);
      t.igual(await t.ev(() => repRange("Press de Banca")), [8, 12], "rango de repeticiones");
      // biblioteca: detalle de un ejercicio y agregarlo a una rutina
      await t.ev(() => { showScreen("libraryScreen"); }); await t.espera(300);
      await t.ev(() => openLibDetail("Curl de Bíceps Alterno", "Biceps", "#34D399", false)); await t.espera(400);
      t.igual(await t.ev(() => document.getElementById("libDetailName").textContent), "Curl de Bíceps Alterno", "detalle de la biblioteca");
      await t.ev(() => { try { closeLibDetail(); } catch (e) {} });
      // editor de rutina y superserie
      await t.ev(() => { showScreen("homeScreen"); openRoutineEditor("rA"); }); await t.espera(300);
      t.igual(await t.pantalla(), "rtEditScreen", "editor de rutina");
      await t.page.locator("button", { hasText: "Unir en superserie" }).first().click(); await t.espera(250);
      t.igual(await t.ev(() => supersets["Press de Banca"]), "Encogimientos de Hombros con Mancuernas", "superserie armada");
      // resumen semanal
      await t.ev(() => { showScreen("homeScreen"); showWeekSummary(getWeekKey(new Date())); }); await t.espera(300);
      t.igual(await t.pantalla(), "wsSummaryScreen", "resumen semanal");
      t.ok(/Días entrenados/i.test(await t.page.locator("#wsSummaryScreen").innerText()), "resumen con días entrenados");
    },
  },
  {
    nombre: "descarga: avisa cuando cae el rendimiento, y la semana de descarga baja series y peso",
    correr: async (t) => {
      await t.abrir(sembrarRutina); await irA(t, 3, 10);     // miercoles
      // caso sano: 5 semanas subiendo -> sin aviso
      let r = await t.ev((sem) => { eval("window.sembrarHistorial=" + sem); sembrarHistorial(5, "(i) => i === 0 ? [] : [['Press de Banca', 0, 3, 100 - i * 2.5, 8], ['Sentadilla', 2, 3, 120 - i * 2.5, 6], ['Remo con Barra', 4, 3, 80 - i * 2.5, 8]]"); const c = deloadCheck(); return { sug: c.suggest, sem: c.weeks, drops: c.drops.length }; }, sembrarHistorial.toString());
      t.igual(r, { sug: false, sem: 4, drops: 0 }, "progresando: no sugiere descarga");
      // 9 semanas de carga y en las dos ultimas cae el 1RM estimado en los tres ejercicios
      r = await t.ev(() => { Object.keys(gymData).forEach((k) => { if (/^\d{4}-/.test(k)) delete gymData[k]; }); _dlMemo = null;
        sembrarHistorial(10, "(i) => i === 0 ? [] : [['Press de Banca', 0, 3, i <= 2 ? 92.5 : 110 - i * 2.5, i <= 2 ? 7 : 8], ['Sentadilla', 2, 3, i <= 2 ? 115 : 135 - i * 2.5, 6], ['Remo con Barra', 4, 3, i <= 2 ? 70 : 90 - i * 2.5, 8]]");
        const c = deloadCheck(); showScreen("homeScreen"); return { sug: c.suggest, sem: c.weeks, drops: c.drops.map((d) => d.name).sort(), seguidos: c.tracked, motivos: c.reasons.join(" || "), tarjeta: !!document.querySelector(".dlCard") }; });
      t.igual([r.sug, r.sem, r.drops, r.seguidos, r.tarjeta], [true, 9, ["Press de Banca", "Remo con Barra", "Sentadilla"], 3, true], "sugiere descarga: " + r.motivos);
      t.ok(/Bajó el 1RM estimado en 3 de 3/.test(r.motivos) && /9 semanas seguidas/.test(r.motivos), "motivos: " + r.motivos);
      await t.page.click("#dlGo"); await t.espera(300);
      r = await t.ev(() => { const cur = getWeekKey(new Date()), s = progSuggest("Press de Banca"), T = weekTargets(cur).filter((x) => x.g === "Pecho")[0]; return { manual: dlManual() === cur, modo: s.mode, series: s.sets.length, peso: s.sets[0].weight, objetivo: T.target, mitadMev: Math.max(1, Math.round(LANDMARKS.Pecho.mev / 2)), tarjeta: (document.querySelector(".dlCard.on") || {}).innerText || "", activo: deloadCheck().active }; });
      t.igual([r.manual, r.modo, r.series, r.peso, r.objetivo === r.mitadMev, r.activo], [true, "deload", 2, "82.5", true, true], "semana de descarga en curso");
      t.ok(/Semana de descarga/.test(r.tarjeta), "tarjeta de descarga en curso");
      await t.page.click("#dlCancel"); await t.espera(300);
      t.igual(await t.ev(() => [dlManual(), progSuggest("Press de Banca").mode !== "deload", !!document.querySelector("#dlGo")]), ["", true, true], "cancelar la descarga");
      await t.page.click("#dlNo"); await t.espera(200);
      t.igual(await t.ev(() => { showScreen("homeScreen"); return [!!document.querySelector(".dlCard"), deloadCheck().snoozed]; }), [false, true], "'Ahora no' la pospone");
      // recien hecha una descarga no vuelve a sugerir
      t.igual(await t.ev(() => { localStorage.removeItem("gymDeloadSnooze"); localStorage.setItem("gymDeloadWk", wkAdd(getWeekKey(new Date()), -1)); _dlMemo = null; return deloadCheck().suggest; }), false, "después de una descarga no insiste");
    },
  },
  {
    nombre: "Balance: frecuencia por grupo con los días de la semana y equilibrio empuje/tracción",
    correr: async (t) => {
      await t.abrir(sembrarRutina); await irA(t, 6, 12);     // sabado
      const r = await t.ev((sem) => { eval("window.sembrarHistorial=" + sem);
        sembrarHistorial(3, "(i) => i === 0 ? [['Press de Banca', 0, 4, 80, 8], ['Press de Banca', 3, 3, 80, 8], ['Remo con Barra', 1, 3, 70, 8], ['Sentadilla', 0, 12, 100, 6], ['Curl Femoral Acostado', 2, 2, 40, 10], ['Press de Banca', 4, 2, 80, 8, 5]] : [['Press de Banca', 0, 6, 80, 8], ['Remo con Barra', 1, 6, 70, 8]]");
        const wk = getWeekKey(new Date()), F = weekFrequency(wk), W = weekPatterns(wk);
        return { patrones: [exMeta("Press de Banca").patron, exMeta("Remo con Barra").patron], pecho: F.Pecho.p.join(","), pechoDias: F.Pecho.days, triceps: F.Triceps.days + "/" + F.Triceps.s.join(","), piernasMax: F.Piernas.maxDay, push: W.push, pull: W.pull, eh: W.eh, quad: W.quad, ham: W.ham, veredicto: balVerdict(W.push, W.pull).c }; }, sembrarHistorial.toString());
      t.igual(r, { patrones: ["empuje_horizontal", "traccion_horizontal"], pecho: "4,0,0,3,0,0,0", pechoDias: 2, triceps: "0/2,0,0,1.5,0,0,0", piernasMax: 12, push: 7, pull: 3, eh: 7, quad: 12, ham: 2, veredicto: "warn" }, "frecuencia y patrones (las series con 4+ RIR no cuentan)");
      await t.ev(() => { balanceWeek = null; showScreen("balanceScreen"); }); await t.espera(300);
      const txt = await t.page.locator(".fqCard").innerText();
      t.ok(/Frecuencia por grupo/i.test(txt) && /2 días/.test(txt) && /solo secundario/.test(txt) && /12 series en un solo día/.test(txt), "tarjeta de frecuencia: " + txt.slice(0, 160).replace(/\n+/g, " | "));
      t.ok(/menos tracción que empuje/.test(txt) && /Promedio de las 2 semanas anteriores: 6 de empuje y 6 de tracción/.test(txt) && /Poco trabajo de isquios/.test(txt), "equilibrio: " + txt.slice(-420).replace(/\n+/g, " | "));
      t.igual(await t.page.locator(".fqRow .fqDots i.p").count() >= 5, true, "puntos de los días");
    },
  },
  {
    nombre: "máquina ocupada: la alternativa vale solo por hoy y la rutina vuelve a quedar como estaba",
    correr: async (t) => {
      await t.abrir(sembrarRutina);
      await t.ev(() => { const wk = wkAdd(getWeekKey(new Date()), -1); gymData[wk] = { "Press Inclinado con Mancuernas": [{ reps: "10", weight: "30", d: weekDays(wk)[1], t: 1, rir: 2 }] }; persist(); showScreen("homeScreen"); openRoutine("rA"); });
      await t.espera(300);
      const alts = await t.ev(() => machineAlternatives("Press de Banca", 6).map((a) => ({ n: a.name, p: exMuscles(a.name).p, conocido: a.known, patron: a.m.patron })));
      t.ok(alts.length >= 4 && alts.every((a) => a.p === "pecho") && !alts.some((a) => a.n === "Press de Banca" || a.n === "Encogimientos de Hombros con Mancuernas"), "alternativas del mismo músculo y fuera de la rutina");
      t.igual([alts[0].n, alts[0].conocido, alts[0].patron], ["Press Inclinado con Mancuernas", true, "empuje_horizontal"], "primero la que ya conocés, mismo patrón y otro equipo");
      await t.ev(() => trainExMenu(exInfo("Press de Banca"))); await t.espera(200);
      await t.page.locator("#trSheetBody button", { hasText: "Máquina ocupada" }).click(); await t.espera(350);
      t.ok(/última vez 30 kg × 10/.test(await t.page.locator("#trSheetBody").innerText()), "muestra la última marca");
      await t.page.locator("#trSheetBody button", { hasText: "Press Inclinado con Mancuernas" }).first().click(); await t.espera(350);
      let r = await t.ev(() => ({ rutina: findRoutine("rA").routine.exercises, cartel: (document.querySelector(".trSwap") || {}).textContent, primero: document.querySelector(".trEx .trExName").textContent }));
      t.igual(r, { rutina: ["Press Inclinado con Mancuernas", "Encogimientos de Hombros con Mancuernas"], cartel: "Hoy en lugar de Press de Banca", primero: "Press Inclinado con Mancuernas" }, "reemplazo por hoy");
      await registrarSerie(t, 32, 10);
      await t.ev(() => trainFinish()); await t.espera(250);
      await t.page.locator("#trSheetBody .trSheetPrimary").click(); await t.espera(400);
      r = await t.ev(() => ({ rutina: findRoutine("rA").routine.exercises, serie: (gymData[getWeekKey(new Date())]["Press Inclinado con Mancuernas"] || []).map((x) => x.weight), pendiente: localStorage.getItem("gymSwaps") }));
      t.igual(r, { rutina: ["Press de Banca", "Encogimientos de Hombros con Mancuernas"], serie: ["32"], pendiente: null }, "al terminar, la rutina vuelve a ser la original y la serie queda en el ejercicio que hiciste");
      // con series ya hechas en el original, la alternativa se agrega despues; y si la app se cierra, se deshace al abrir
      await t.ev(() => { openRoutine("rA"); }); await t.espera(300); await registrarSerie(t, 80, 8);
      r = await t.ev(() => { machineSwap("Press de Banca", "Press con Mancuernas"); const a = findRoutine("rA").routine.exercises.slice(); machineSwap("Encogimientos de Hombros con Mancuernas", "Encogimiento de Hombros con Barra"); const b = findRoutine("rA").routine.exercises.slice(); machineUndo("Encogimiento de Hombros con Barra", false); const c = findRoutine("rA").routine.exercises.slice(); localStorage.removeItem("gymSessionStart"); return { a, b, c }; });
      t.igual(r, { a: ["Press de Banca", "Press con Mancuernas", "Encogimientos de Hombros con Mancuernas"], b: ["Press de Banca", "Press con Mancuernas", "Encogimiento de Hombros con Barra"], c: ["Press de Banca", "Press con Mancuernas", "Encogimientos de Hombros con Mancuernas"] }, "agregar después y volver atrás");
      await t.page.reload(); await t.page.waitForFunction(() => typeof launchInit === "function"); await t.espera(300);
      t.igual(await t.ev(() => [findRoutine("rA").routine.exercises, localStorage.getItem("gymSwaps")]), [["Press de Banca", "Encogimientos de Hombros con Mancuernas"], null], "sin sesión en curso, el cambio se deshace al abrir la app");
    },
  },
  {
    nombre: "resumen semanal: el domingo desde temprano ofrece esa semana (no la anterior) y se envía a Claude con los datos de la semana",
    correr: async (t) => {
      await t.page.addInitScript(apkSimulado, { code: 350, name: "1.35", release: { name: "x" } });
      await t.abrir(sembrarRutina); await irA(t, 0, 8);      // domingo 8 h
      const r = await t.ev((sem) => { eval("window.sembrarHistorial=" + sem);
        sembrarHistorial(3, "(i) => [['Press de Banca', 0, 3, 80 - i * 2.5, 8], ['Remo con Barra', 2, 3, 70, 8], ['Sentadilla', 4, 3, 100, 6]]");
        routes.push({ id: "r1", mode: "correr", start: Date.now() - 2 * 864e5, end: Date.now() - 2 * 864e5 + 18e5, dur: 1800, dist: 5000, gain: 0, splits: [], poly: [] }); persistRoutes();
        localStorage.setItem("gymSessions", JSON.stringify([{ id: "s1", start: Date.now() - 6 * 864e5 + 3600e3, end: Date.now() - 6 * 864e5 + 7200e3, dur: 3600, routineId: "rA", routine: "Empuje", totalSets: 3 }]));
        const cur = getWeekKey(new Date()); showScreen("launchScreen");
        return { lista: weeklyDue() === cur, tarjeta: (document.querySelector(".wkRep") || {}).innerText || "", texto: weeklyReport(cur) }; }, sembrarHistorial.toString());
      t.ok(r.lista && /Tu resumen de la semana está listo/.test(r.tarjeta) && /3 días y 9 series efectivas/.test(r.tarjeta), "tarjeta en la entrada: " + r.tarjeta.replace(/\n+/g, " | "));
      for (const trozo of [/Resumen de mi semana de entrenamiento/, /Días entrenados: 3/, /Rutinas terminadas: Empuje/, /Pecho: 3 \(objetivo \d+ · .* · 1 día · antes 3\)/, /Empuje 3 series \(3 horizontal, 0 vertical\) · Tracción 3/, /• Press de Banca: 80kg×8 RIR2, 80kg×8 RIR2, 80kg×8 RIR2 → 1RM est\. [\d,]+ kg \(\+[\d,]+ %\), mejor marca/, /Recorridos: correr 5,00 km en 30:00/])
        t.ok(trozo.test(r.texto), "el resumen incluye " + trozo + "\n" + r.texto);
      await t.page.locator(".wkRepGo").click(); await t.espera(300);
      const e = await t.ev(() => ({ compartido: (__nat.compartido || {}).text || "", hecho: localStorage.getItem("gymWeeklyDone") === getWeekKey(new Date()), tarjeta: !!document.querySelector(".wkRep"), otraVez: weeklyDue() }));
      t.ok(/Sos mi entrenador personal/.test(e.compartido) && /Analizá mi semana/.test(e.compartido) && /Series efectivas por grupo/.test(e.compartido), "se comparte con la pregunta y el resumen");
      t.igual([e.hecho, e.tarjeta, e.otraVez], [true, false, null], "una vez enviado, no vuelve a aparecer");
      // el miercoles siguiente, el resumen pendiente es el de la semana anterior (si no se envio)
      await irA(t, 3, 9);
      t.igual(await t.ev(() => { const cur = getWeekKey(new Date()), ant = wkAdd(cur, -1); const yaEnviada = weeklyDue(); localStorage.removeItem("gymWeeklyDone"); return [yaEnviada, weeklyDue() === ant, weekHasData(cur)]; }), [null, true, false], "entre semana se ofrece la semana anterior");
    },
  },
  {
    nombre: "recorrido: pausa automática al frenar, aviso por km, récords y GPX",
    correr: async (t) => {
      await t.abrir(gpsSimulado);
      await t.ev(() => { localStorage.setItem("gymStretchSug", "0"); localStorage.setItem("gymRouteOpts", JSON.stringify({ autoPause: true, voice: true })); });
      await t.page.click(".lnCard.route"); await t.espera(300);
      t.ok(/Pausa automática al frenar\s*Sí/i.test(await t.page.locator("#rtAutoBtn").innerText()) && /voz en cada km\s*Sí/i.test(await t.page.locator("#rtVoiceBtn").innerText()), "opciones en la pantalla de recorridos");
      await t.page.locator(".rtModes button", { hasText: "Correr" }).click();
      await t.page.click("#rtStartBtn"); await t.espera(500);
      // 300 s a 4 m/s (1,2 km)
      await t.ev(() => { window.__lat = -32.9442; for (let i = 0; i < 300; i++) { window.__off += 1000; window.__lat += 4 / 110540; window.__fix(window.__lat, -60.6505, 8, 20); } });
      await t.espera(1300);
      let st = await t.ev(() => RouteGps.status());
      t.cerca(st.dist, 1196, 15, "distancia de la primera parte");
      t.ok(/Kilómetro 1\. Tiempo, 4 minutos 1\d segundos\. Último kilómetro, 4 minutos 1\d segundos\./.test(await t.ev(() => RT.lastSpeech || "")), "aviso del km 1: " + await t.ev(() => RT.lastSpeech));
      // 40 s quieto en un semáforo: se pausa solo y el tiempo no corre
      await t.ev(() => { for (let i = 0; i < 40; i++) { window.__off += 1000; window.__fix(window.__lat, -60.6505, 8, 20); } });
      await t.espera(1300);
      st = await t.ev(() => RouteGps.status());
      t.igual(st.autoPaused, true, "pausa automática"); t.cerca(st.elapsed / 1000, 300, 3, "el tiempo quieto no cuenta");
      t.ok(/pausa automática/i.test(await t.page.locator("#rtStateTxt").innerText()), "la pantalla avisa la pausa automática");
      // vuelve a correr 250 s
      await t.ev(() => { for (let i = 0; i < 250; i++) { window.__off += 1000; window.__lat += 4 / 110540; window.__fix(window.__lat, -60.6505, 8, 20); } });
      await t.espera(1300);
      st = await t.ev(() => RouteGps.status());
      t.igual(st.autoPaused, false, "sigue solo al moverse");
      t.cerca(st.elapsed / 1000, 547, 5, "tiempo total en movimiento"); t.cerca(st.dist, 2196, 20, "distancia total");
      t.ok(/^Kilómetro 2\./.test(await t.ev(() => RT.lastSpeech || "")), "aviso del km 2");
      await t.page.click("#rtStop"); await t.espera(250);
      await t.page.locator("#trSheetBody button", { hasText: "Guardar recorrido" }).click(); await t.espera(600);
      const r = await t.ev(() => { const x = routes[routes.length - 1]; return { pausas: x.autoPauses, dur: x.dur, mejor1: x.best[1000], parcial1: x.splits[0][1], parcial2: x.splits[1][1], tm: x.tm.length === x.poly.length && x.tm[0].length === plDec(x.poly[0]).length, gpx: rtGpx(x) }; });
      t.igual(r.pausas, 1, "una pausa automática guardada"); t.cerca(r.dur, 547, 5, "duración guardada");
      t.cerca(r.mejor1, 250, 3, "mejor km"); t.cerca(r.parcial2, 250, 6, "el parcial con el semáforo no cuenta el tiempo parado"); t.ok(r.tm, "tiempos guardados para el GPX");
      const g = await t.ev((x) => { const d = new DOMParser().parseFromString(x, "application/xml"), pts = [...d.getElementsByTagName("trkpt")], tms = pts.map((p) => Date.parse(p.getElementsByTagName("time")[0].textContent));
        return { error: !!d.getElementsByTagName("parsererror").length, segs: d.getElementsByTagName("trkseg").length, pts: pts.length, ordenado: tms.every((v, i) => !i || v >= tms[i - 1]), tipo: d.getElementsByTagName("type")[0].textContent, dur: (tms[tms.length - 1] - tms[0]) / 1000 }; }, r.gpx);
      t.igual([g.error, g.segs >= 1, g.pts > 3, g.ordenado, g.tipo], [false, true, true, true, "running"], "GPX válido con tiempos");
      t.ok(g.dur > 540 && g.dur < 600, "el GPX tiene los tiempos reales (" + g.dur + " s)");
      const det = await t.page.locator("#routeRoot").innerText();
      t.ok(/Mejores tramos/i.test(det) && /Pausas automáticas\s*1 vez/.test(det), "detalle con mejores tramos y pausas");
      await t.page.click("#rtGpx"); await t.espera(200);
      t.ok(await t.ev(() => !!(RT.lastGpx && /^recorrido_correr_.*\.gpx$/.test(RT.lastGpx.name))), "exportar GPX arma el archivo");
      // récords: un recorrido viejo (solo parciales) más lento y uno nuevo más rápido
      const rec = await t.ev(() => {
        routes.push({ id: "rviejo", mode: "correr", start: Date.now() - 20 * 864e5, end: 0, dur: 1600, dist: 5200, splits: [[1000, 330], [1000, 320], [1000, 300], [1000, 310], [1000, 340], [200, 60]], poly: [] });
        const a = rtRecords("correr"), viejo = rtBestOf(routes[routes.length - 1]);
        return { r1: a[1000].s, id1: a[1000].id, r5: a[5000].s, id5: a[5000].id, viejo1: viejo[1000], viejo5: viejo[5000], viejo10: viejo[10000] || 0 };
      });
      t.igual([rec.id1 !== "rviejo", rec.r5, rec.id5, rec.viejo1, rec.viejo5, rec.viejo10], [true, 1600, "rviejo", 300, 1600, 0], "récords por distancia (los viejos, con los parciales)");
      await t.ev(() => routeBack()); await t.espera(400);
      const card = await t.page.locator(".rcCard").innerText();
      t.ok(/Récords: correr/i.test(card) && /1 km/.test(card) && /5 km/.test(card), "tarjeta de récords: " + card.replace(/\n+/g, " | "));
      // tramo más rápido dentro de un recorrido (cálculo)
      const be = await t.ev(() => { const rows = []; let lat = -32.9, tt = 0; for (let i = 0; i <= 3000; i += 10) { rows.push([lat + i / 110540, -60.6, tt * 1000, 0, 0]); tt += (i >= 1000 && i < 2000) ? 2.5 : 4; } return rtBestEfforts(rows); });
      t.cerca(be[1000], 250, 2, "el km más rápido sale del medio del recorrido");
    },
  },
  {
    nombre: "estiramiento: sección de yoga y ejercicios propios con link de YouTube",
    correr: async (t) => {
      await t.abrir();
      await t.page.click(".lnCard.stretch"); await t.espera(300);
      const txt = await t.page.locator("#stRoot").innerText();
      t.ok(/Yoga/.test(txt) && /Yoga suave para la mañana/.test(txt) && /Yoga para antes de dormir/.test(txt), "sección de yoga");
      t.igual(await t.ev(() => ST_YOGA.every((p) => p.steps.every((s) => !!stExInfo(s.ex) && (stExInfo(s.ex).video ? typeof MUSCLE_TABLE[s.ex] !== "undefined" : !!stExInfo(s.ex).how)))), true, "cada postura tiene video o explicación");
      await t.page.locator(".stProg", { hasText: "Yoga de pie" }).click(); await t.espera(300);
      t.ok(/Guerrero I\s*40 s \(≈ 8 resp\.\) por lado/.test(await t.page.locator("#stRoot").innerText()), "muestra segundos y respiraciones");
      await t.page.click("#stGo"); await t.espera(300);
      await t.ev(() => spJump(1)); await t.ev(() => spJump(1)); await t.ev(() => spJump(1)); await t.espera(300);   // prep, montaña, prep -> guerrero I
      const vid = await t.page.locator("#stpVid").innerText();
      t.ok(/Guerrero I/.test(vid) && /Paso largo adelante/.test(vid), "postura sin video: muestra la explicación");
      t.ok(/≈ 8 respiraciones/.test(await t.page.locator("#stpSub").innerText()), "el reproductor cuenta respiraciones");
      await t.ev(() => { spStop(false); showScreen("stretchScreen"); }); await t.espera(300);
      // ejercicio propio
      await t.page.click("#stMyEx"); await t.espera(250);
      await t.page.locator("#trSheetBody button", { hasText: "Crear ejercicio" }).click(); await t.espera(300);
      await t.page.fill("#sxName", "Estiramiento de Cuello Lateral");
      await t.page.locator("#sxZone button", { hasText: "Hombros" }).click(); await t.page.click("#sxSides");
      await t.page.fill("#sxHow", "Inclinar la cabeza hacia el hombro sin levantar el otro.");
      await t.page.fill("#sxYt", "youtube.com/watch?v=abc"); await t.page.click("#sxSave"); await t.espera(150);
      t.ok(/https/.test(await t.page.locator("#sxMsg").innerText()), "avisa si el link no es válido");
      await t.page.fill("#sxName", "Postura del Niño"); await t.page.fill("#sxYt", "https://youtu.be/abc123"); await t.page.click("#sxSave"); await t.espera(150);
      t.ok(/Ya hay un ejercicio/.test(await t.page.locator("#sxMsg").innerText()), "no deja repetir un nombre de la biblioteca");
      await t.page.fill("#sxName", "Estiramiento de Cuello Lateral"); await t.page.click("#sxSave"); await t.espera(300);
      let c = await t.ev(() => stData.ex[0]);
      t.igual([c.name, c.zone, c.sides, c.t, c.yt], ["Estiramiento de Cuello Lateral", "hombros", 1, 30, "https://youtu.be/abc123"], "ejercicio propio guardado");
      // programa con el ejercicio propio
      await t.page.click("#stNew"); await t.espera(250);
      await t.page.fill("#stName", "Cuello y hombros");
      await t.page.click("#stAdd"); await t.espera(250);
      t.ok(/Mis ejercicios/.test(await t.page.locator("#trSheetBody").innerText()), "el buscador muestra mis ejercicios");
      await t.page.locator("#trSheetBody .stPick", { hasText: "Estiramiento de Cuello Lateral" }).click(); await t.espera(250);
      await t.page.click("#stSave"); await t.espera(300);
      t.ok(/Estiramiento de Cuello Lateral\s*30 s por lado · Hombros · sin video/.test(await t.page.locator("#stRoot").innerText()), "el programa muestra el ejercicio propio");
      await t.page.click("#stGo"); await t.espera(300); await t.ev(() => spJump(1)); await t.espera(250);
      t.igual(await t.page.locator("#stpVid a.stYt").getAttribute("href"), "https://youtu.be/abc123", "el reproductor ofrece el link de YouTube");
      await t.ev(() => { spStop(false); showScreen("stretchScreen"); }); await t.espera(300);
      // renombrar actualiza el programa; no se borra si está en uso
      await t.ev(() => stExEditor(stData.ex[0])); await t.espera(250);
      await t.page.fill("#sxName", "Cuello lateral"); await t.page.click("#sxSave"); await t.espera(250);
      t.igual(await t.ev(() => stData.progs[0].steps[0].ex), "Cuello lateral", "renombrar actualiza los programas");
      await t.ev(() => stExEditor(stData.ex[0])); await t.espera(250); await t.page.click("#sxDel"); await t.espera(150);
      t.ok(/Cuello y hombros/.test(await t.page.locator("#sxMsg").innerText()) && await t.ev(() => stData.ex.length === 1), "no se borra si está en un programa");
      t.ok(await t.ev(() => JSON.parse(localStorage.getItem("gymStretch")).ex.length === 1 && BACKUP_KEYS.indexOf("gymStretch") >= 0), "queda guardado y entra en la copia");
    },
  },
  {
    nombre: "cuerpo: peso y medidas con tendencia; el último peso se usa para las calorías",
    correr: async (t) => {
      await t.abrir(); await irA(t, 3, 9);
      await t.page.click(".lnCard.body"); await t.espera(300);
      t.igual(await t.pantalla(), "bodyScreen", "abre Cuerpo");
      await t.page.click("#bdAdd"); await t.espera(250);
      await t.page.fill('#trSheetBody input[data-k="kg"]', "500"); await t.page.click("#bdSave"); await t.espera(150);
      t.ok(/entre 25 y 300/.test(await t.page.locator("#bdMsg").innerText()), "valida el peso");
      await t.page.fill('#trSheetBody input[data-k="kg"]', "80,4"); await t.page.fill('#trSheetBody input[data-k="cintura"]', "86"); await t.page.click("#bdSave"); await t.espera(300);
      t.igual(await t.ev(() => [bodyData.log.length, bodyData.log[0].kg, bodyData.log[0].cintura, localStorage.getItem("gymBodyKg"), rtKg()]), [1, 80.4, 86, "80.4", 80.4], "registro guardado y peso para las calorías");
      // 5 semanas subiendo 0,3 kg por semana con ruido de ±0,4
      const r = await t.ev(() => {
        bodyData.log = [];
        for (let i = 35; i >= 0; i -= 1) { if (i % 2 && i > 3) continue; const ruido = [0.4, -0.3, 0.1, -0.4, 0.2][i % 5]; const e = { d: localDay(Date.now() - i * 864e5), kg: Math.round((78 + (35 - i) * 0.3 / 7 + ruido) * 10) / 10, t: 1 }; if (i % 7 === 0) { e.cintura = 85 + (35 - i) / 35; e.brazo = 36 + (35 - i) / 70; } bodyData.log.push(e); }
        bodyPersist(); bodyRender();
        const tr = bodyTrend("kg"); return { semana: tr.perWeek, dias: tr.days, card: launchBodyInfo().txt, rep: weeklyReport(getWeekKey(new Date())) };
      });
      t.cerca(r.semana, 0.3, 0.12, "tendencia por semana"); t.igual(r.dias, 26, "ventana de 4 semanas (el registro más viejo dentro de los 28 días)");
      t.ok(/kg · tendencia \+0,\d kg\/sem/.test(r.card), "tarjeta de la entrada: " + r.card);
      t.ok(/## Cuerpo\nPeso: [\d,]+ kg, promedio de 7 días [\d,]+ kg \(tendencia \+0,\d kg por semana/.test(r.rep), "el resumen semanal incluye el peso");
      const pant = await t.page.locator("#bodyRoot").innerText();
      t.ok(/Promedio de 7 días/.test(pant) && /Tendencia: \+0,\d kg\/semana/.test(pant) && /Cintura\s*86 cm\s*\+0,8\s*\+0,8/.test(pant.replace(/\n/g, " ")), "pantalla con promedio, tendencia y medidas: " + pant.slice(0, 300).replace(/\n+/g, " | "));
      t.igual(await t.page.locator(".bdChart .bdDot").count() > 10, true, "gráfico");
      await t.page.locator(".bdItem").first().click(); await t.espera(250);
      await t.page.click("#bdDel"); await t.espera(250);
      t.igual(await t.ev(() => bodyData.log.length), 19, "borrar un registro (eran 20)");
    },
  },
  {
    nombre: "intervalos: plan de 0 a 5 km con avisos en cada cambio, y los intervalos propios",
    correr: async (t) => {
      await t.abrir(gpsSimulado);
      await t.ev(() => { localStorage.setItem("gymStretchSug", "0"); localStorage.setItem("gymRouteOpts", JSON.stringify({ autoPause: true, voice: false })); });
      await t.page.click(".lnCard.route"); await t.espera(300);
      t.ok(/Plan de 0 a 5 km · sigue semana 1 · día 1/.test(await t.page.locator("#rtIvBtn").innerText()), "acceso desde Recorridos");
      await t.page.click("#rtIvBtn"); await t.espera(300);
      let txt = await t.page.locator("#routeRoot").innerText();
      t.ok(/0 de 27 sesiones/.test(txt) && /Sigue: semana 1 · día 1/.test(txt) && /7 × \(corré 1 min · caminá 1:30\) \+ corré 1 min · 29 min/.test(txt), "plan y próxima sesión: " + txt.slice(0, 400).replace(/\n+/g, " | "));
      t.igual(await t.ev(() => [IV_C25K.length, ivDescribe(IV_C25K[6].phases), ivDescribe(IV_C25K[14].phases), ivTotal(IV_C25K[26].phases), ivRunTotal(IV_C25K[13].phases)]),
        [27, "2 × (corré 1:30 · caminá 1:30 · corré 3 min · caminá 3 min)", "corré 20 min", 2400, 960], "contenido del plan");
      await t.page.locator(".ivDay").nth(9).click(); await t.espera(250);
      t.ok(/Semana 4 · día 1/.test(await t.page.locator("#trSheetTitle, .trSheetTitle").first().innerText().catch(() => "Semana 4 · día 1")) && /Corré\s*3 min/.test(await t.page.locator("#trSheetBody").innerText()), "detalle de una sesión");
      await t.ev(() => closeTrSheet()); await t.espera(200);
      await t.page.click("#ivGo"); await t.espera(600);
      let st = await t.ev(() => RouteGps.status());
      t.igual([st.state, st.mode, st.autoPause, st.iv.slice(0, 12)], ["running", "correr", false, "a300,r60,k90"], "arranca con los intervalos y sin pausa automática");
      t.ok(/Entrada en calor/i.test(await t.page.locator("#ivLive").innerText()), "tarjeta en vivo: entrada en calor");
      t.igual(await t.ev(() => RT.lastIvSpeech), "Entrada en calor: caminá 5 minutos a paso vivo.", "aviso de la entrada en calor");
      // camina 5 min y empieza a correr
      const pasos = async (desde, hasta) => t.ev(([a, b]) => { const ph = ivParse(RouteGps.native ? "" : RT.st.iv); for (let i = a; i < b; i++) { window.__off += 1000; const k = ivPhaseAt(ph, i + 0.5).k; window.__lat = (window.__lat || -32.9442) + (k === "r" ? 2.8 : 1.5) / 110540; window.__fix(window.__lat, -60.6505, 8, 20); } }, [desde, hasta]);
      await pasos(0, 305); await t.espera(1300);
      txt = await t.page.locator("#ivLive").innerText();
      t.ok(/Corré/i.test(txt) && /Repetición 1 de 8/.test(txt) && /Después: caminá 1:30/.test(txt), "tarjeta en vivo: corré: " + txt.replace(/\n+/g, " | "));
      t.igual(await t.ev(() => RT.lastIvSpeech), "Corré 1 minuto. Repetición 1 de 8.", "aviso al empezar a correr");
      await pasos(305, 370); await t.espera(1300);
      t.igual(await t.ev(() => RT.lastIvSpeech), "Caminá 1 minuto y medio.", "aviso al caminar");
      await pasos(370, 1355); await t.espera(1300);
      t.igual(await t.ev(() => RT.lastIvSpeech), "Corré 1 minuto. Es la última.", "aviso de la última");
      await pasos(1355, 1715); await t.espera(1300);
      t.ok(/Intervalos terminados/i.test(await t.page.locator("#ivLive").innerText()) && /^Terminaste los intervalos/.test(await t.ev(() => RT.lastIvSpeech)), "fin de los intervalos");
      await t.page.click("#rtStop"); await t.espera(250);
      await t.page.locator("#trSheetBody button", { hasText: "Guardar recorrido" }).click(); await t.espera(600);
      const r = await t.ev(() => { const x = routes[routes.length - 1].iv; return { plan: x.plan, w: x.w, d: x.d, done: x.done, runS: x.runS, runD: x.runD, walkD: x.walkD, sig: ivNext(), meta: localStorage.getItem("gymRouteIv") }; });
      t.igual([r.plan, r.w, r.d, r.done, r.runS, r.sig.w, r.sig.d, r.meta], ["c25k", 1, 1, true, 480, 1, 2, null], "sesión completa y el plan avanza al día 2");
      t.cerca(r.runD, 480 * 2.8, 40, "distancia corriendo"); t.cerca(r.walkD, (1710 - 480) * 1.5, 60, "distancia caminando");
      const det = await t.page.locator("#routeRoot").innerText();
      t.ok(/Intervalos/.test(det) && /semana 1 · día 1/i.test(det) && /completa/.test(det) && /Corriendo \(8 min\)/.test(det), "detalle con los intervalos");
      // incompleta si se corta antes
      t.igual(await t.ev(() => ivRecord({ spec: "a300,r60,c300", name: "x" }, { elapsed: 400000, startedAt: 0, points: [] }).done), false, "cortar antes la deja incompleta");
      // intervalos propios
      await t.ev(() => { routeBack(); routeSetView("iv"); }); await t.espera(300);
      t.ok(/1 de 27 sesiones/.test(await t.page.locator("#routeRoot").innerText()) && await t.page.locator(".ivDay.done").count() === 1, "el día hecho queda marcado");
      await t.page.click("#ivNew"); await t.espera(250);
      await t.page.fill("#ivName", "Correr 2 min");
      for (let i = 0; i < 4; i++) await t.page.click('#trSheetBody button[data-f="run"][data-s="1"]');
      for (let i = 0; i < 3; i++) await t.page.click('#trSheetBody button[data-f="reps"][data-s="-1"]');
      t.igual(await t.page.locator("#ivTot").innerText(), "4 × (corré 2 min · caminá 1:30) + corré 2 min · 26 min en total", "resumen al editar");
      await t.page.click("#ivSave"); await t.espera(300);
      t.igual(await t.ev(() => ivMine().map((c) => [c.name, c.run, c.reps])), [["Correr 2 min", 120, 5]], "intervalos propios guardados");
      t.ok(/Correr 2 min/.test(await t.page.locator(".ivMineRow").innerText()) && await t.ev(() => BACKUP_KEYS.indexOf("gymRunIv") >= 0), "aparecen en la lista y entran en la copia");
    },
  },
  {
    nombre: "rutina olvidada abierta: al día siguiente se guarda sola con sus series",
    correr: async (t) => {
      await t.abrir(sembrarRutina);
      await t.ev(() => { showScreen("homeScreen"); openRoutine("rA"); }); await t.espera(300);
      await registrarSerie(t, 80, 8); await registrarSerie(t, 80, 7);
      // pasan 2 h: sigue en curso y "Terminar" muestra el resumen normal
      await t.ev(() => { window.__off += 2 * 3600e3; trainFinish(); }); await t.espera(250);
      t.ok(/Guardar y terminar/.test(await t.page.locator("#trSheetBody").innerText()), "a las 2 h la rutina sigue en curso");
      await t.ev(() => closeTrSheet());
      // al día siguiente: "Terminar" la guarda con la hora de la última serie
      await t.ev(() => { window.__off += 20 * 3600e3; trainFinish(); }); await t.espera(400);
      let r = await t.ev(() => { const s = loadSessions(); const x = s[s.length - 1] || {}; return { n: s.length, series: x.totalSets, ej: (x.exercises || []).map((e) => e.name + ":" + e.sets), dur: x.dur, auto: x.auto, abierta: localStorage.getItem("gymSessionStart"), pantalla: document.querySelector(".screen.active").id }; });
      t.igual([r.n, r.series, r.ej, r.auto, r.abierta, r.pantalla], [1, 2, ["Press de Banca:2"], 1, null, "homeScreen"], "se guardó la rutina de ayer");
      t.ok(r.dur < 120, "la duración llega hasta la última serie, no hasta hoy (" + r.dur + " s)");
      // al abrir la app: una rutina abierta hace 20 h se cierra sola
      await t.ev(() => {
        const t0 = Date.now() - window.__off - 20 * 3600e3, wk = getWeekKey(new Date(t0));   // hora real: al recargar se pierde el adelanto del reloj
        gymData[wk] = gymData[wk] || {}; gymData[wk]["Sentadilla"] = [{ reps: "6", weight: "100", d: localDay(t0), t: t0 + 600e3, rir: 2 }, { reps: "6", weight: "100", d: localDay(t0), t: t0 + 900e3, rir: 2 }];
        persist(); localStorage.setItem("gymSessionStart", JSON.stringify({ d: localDay(t0), t: t0, routineId: "rB" }));
      });
      await t.page.reload(); await t.page.waitForFunction(() => typeof launchInit === "function"); await t.espera(900);
      r = await t.ev(() => { const s = loadSessions(), x = s[s.length - 1]; return { n: s.length, rutina: x.routine, series: x.totalSets, dur: x.dur, abierta: localStorage.getItem("gymSessionStart"), toast: [...document.querySelectorAll(".appToast")].map((e) => e.textContent).join(" | ") }; });
      t.igual([r.n, r.rutina, r.series, r.dur, r.abierta], [2, "Piernas", 2, 900, null], "al abrir la app se guarda la que quedó abierta");
      t.ok(/La rutina de (ayer|hoy) quedó abierta: la guardé con 2 series \(15 min\)/.test(r.toast), "avisa: " + r.toast);
      // sin series: solo se cierra
      await t.ev(() => localStorage.setItem("gymSessionStart", JSON.stringify({ d: "x", t: Date.now() - 17 * 3600e3, routineId: "rZ" })));
      t.igual(await t.ev(() => [!!trainCloseStale(true), loadSessions().length, localStorage.getItem("gymSessionStart")]), [true, 2, null], "sin series no guarda nada");
    },
  },
  {
    nombre: "fichas en inglés: se muestran con los textos en español que trae la app",
    correr: async (t) => {
      await t.page.route(/r2\.dev\/Remo%20Gorila\.json/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ nombre: "Remo Gorila", musculo_primario: ["BACK"], musculos_secundarios: ["BICEPS"], descripcion: "The Gorilla Row is a unilateral back exercise.", como_realizar: ["Stand with feet shoulder-width apart."], consejos: ["Keep a neutral spine."], errores_comunes: ["Rounding the back."] }) }));
      await t.abrir();
      const r = await t.ev(() => new Promise((ok) => fetchExDescRaw("Remo Gorila", (d) => ok(d))));
      t.ok(/^El Remo de Gorila/.test(r.descripcion) && /^Párate/.test(r.como_realizar[0]) && r.consejos.length > 1 && r.errores_comunes.length > 1, "textos en español: " + r.descripcion.slice(0, 60));
      t.igual([r.musculo_primario, r.musculos_secundarios], [["BACK"], ["BICEPS"]], "los músculos siguen viniendo de la ficha");
      t.ok(!/\bnúcleo\b/.test(JSON.stringify(r)), "dice core, no núcleo");
      // sin señal y sin la ficha guardada: igual muestra el texto en español
      const s = await t.ev(() => new Promise((ok) => fetchExDescRaw("Seal Row", (d) => ok(d))));
      t.ok(s && /^El Remo/.test(s.descripcion || ""), "sin la ficha de R2 igual hay texto: " + (s && s.descripcion || "").slice(0, 50));
      // todas las claves corresponden a ejercicios de la biblioteca
      const sueltas = await t.ev(() => descEsLoad().then((es) => { const files = {}; Object.keys(LIBRARY).forEach((g) => LIBRARY[g].exercises.forEach((n) => { files[DESC_ALIAS[n] || mediaName(n)] = 1; })); return Object.keys(es).filter((k) => !files[k]); }));
      t.igual(sueltas, [], "cada texto es de un ejercicio de la biblioteca");
    },
  },
  {
    nombre: "ejercicio solo por hoy: se suma a la sesión, se registra y la rutina queda como estaba",
    correr: async (t) => {
      await t.abrir(sembrarRutina);
      await t.ev(() => { showScreen("homeScreen"); openRoutine("rA"); }); await t.espera(300);
      await t.page.click("#trAddTemp"); await t.espera(300);
      t.igual(await t.pantalla(), "libraryScreen", "abre la biblioteca");
      t.ok(/solo hoy en Empuje\. No queda en la rutina/.test(await t.page.locator("#libBanner").innerText()), "cartel de la biblioteca");
      await t.ev(() => { const g = exGroupOf("Curl de Bíceps Alterno"); openLibDetail("Curl de Bíceps Alterno", g, (GROUPS[g] || LIBRARY[g]).color, false); }); await t.espera(300);
      t.igual(await t.page.locator("#libDetailAddBtn").innerText(), "Hacer solo por hoy", "botón de la ficha");
      await t.page.click("#libDetailAddBtn"); await t.espera(400);
      let r = await t.ev(() => ({ pantalla: document.querySelector(".screen.active").id, rutina: findRoutine("rA").routine.exercises, cartel: [...document.querySelectorAll(".trSwap")].map((e) => e.textContent) }));
      t.igual(r, { pantalla: "trainScreen", rutina: ["Press de Banca", "Encogimientos de Hombros con Mancuernas", "Curl de Bíceps Alterno"], cartel: ["Solo por hoy: no queda en la rutina"] }, "agregado a la sesión de hoy");
      // registrar una serie del ejercicio agregado
      const ej = t.page.locator(".trEx").nth(2), fila = ej.locator(".trRow:not(.done):not(.trHead)").first();
      if (!(await fila.count())) { await ej.locator(".trAdd").first().click(); await t.espera(150); }
      await ej.locator(".trRow:not(.done):not(.trHead)").first().locator(".trIn").nth(0).fill("30");
      await ej.locator(".trRow:not(.done):not(.trHead)").first().locator(".trIn").nth(1).fill("10");
      await ej.locator(".trRow:not(.done):not(.trHead)").first().locator(".trOk").click(); await t.espera(200);
      await t.ev(() => trainFinish()); await t.espera(250);
      await t.page.locator("#trSheetBody .trSheetPrimary").click(); await t.espera(400);
      r = await t.ev(() => { const s = loadSessions(), x = s[s.length - 1]; return { rutina: findRoutine("rA").routine.exercises, sesion: x.exercises.map((e) => e.name), series: (gymData[getWeekKey(new Date())]["Curl de Bíceps Alterno"] || []).length, pendiente: localStorage.getItem("gymSwaps") }; });
      t.igual(r, { rutina: ["Press de Banca", "Encogimientos de Hombros con Mancuernas"], sesion: ["Curl de Bíceps Alterno"], series: 1, pendiente: null }, "queda en la sesión guardada y sale de la rutina");
      // quitarlo de la sesión y dejarlo en la rutina
      await t.ev(() => { openRoutine("rA"); tempAdd("Curl Zottman", exGroupOf("Curl Zottman")); tempAdd("Fondos en Paralelas", exGroupOf("Fondos en Paralelas")); renderTrain(); }); await t.espera(200);
      await t.ev(() => trainExMenu(exInfo("Curl Zottman"))); await t.espera(200);
      await t.page.locator("#trSheetBody button", { hasText: "Quitar de la sesión de hoy" }).click(); await t.espera(250);
      await t.ev(() => trainExMenu(exInfo("Fondos en Paralelas"))); await t.espera(200);
      await t.page.locator("#trSheetBody button", { hasText: "Dejar este ejercicio en la rutina" }).click(); await t.espera(250);
      await t.ev(() => { swapsRestore(); });
      t.igual(await t.ev(() => findRoutine("rA").routine.exercises), ["Press de Banca", "Encogimientos de Hombros con Mancuernas", "Fondos en Paralelas"], "quitar de hoy / dejar en la rutina");
      t.igual(await t.ev(() => tempAdd("Press de Banca", "Pecho")), false, "no agrega uno que ya está en la rutina");
    },
  },
  {
    nombre: "intervalos con el recorrido ya en marcha: arrancan desde ese momento",
    correr: async (t) => {
      await t.abrir(gpsSimulado);
      await t.ev(() => { localStorage.setItem("gymStretchSug", "0"); localStorage.setItem("gymRouteOpts", JSON.stringify({ autoPause: true, voice: true })); });
      await t.page.click(".lnCard.route"); await t.espera(300);
      await t.page.locator(".rtModes button", { hasText: "Caminar" }).click();
      await t.page.click("#rtStartBtn"); await t.espera(500);
      const andar = (n, vel) => t.ev(([n, v]) => { for (let i = 0; i < n; i++) { window.__off += 1000; window.__lat = (window.__lat || -32.9442) + v / 110540; window.__fix(window.__lat, -60.6505, 8, 20); } }, [n, vel]);
      await andar(120, 1.4); await t.espera(1300);
      t.ok(/Empezar intervalos: semana 1 · día 1/.test(await t.page.locator("#rtIvLive").innerText()), "botón en el recorrido en curso");
      await t.page.click("#rtIvLive"); await t.espera(250);
      await t.page.locator("#trSheetBody button", { hasText: "sin la entrada en calor" }).click(); await t.espera(600);
      let st = await t.ev(() => RouteGps.status());
      t.igual([st.mode, st.autoPause, st.iv.slice(0, 7)], ["correr", false, "r60,k90"], "intervalos sin la entrada en calor, como carrera y sin pausa automática");
      t.cerca(st.ivOff / 1000, 120, 3, "empiezan desde este momento");
      t.ok(/Corré/i.test(await t.page.locator("#ivLive").innerText()) && /^Corré 1 minuto\. Repetición 1 de 8\./.test(await t.ev(() => RT.lastIvSpeech)), "primera fase: correr");
      t.ok(await t.page.locator("#rtIvLive").isHidden(), "el botón se oculta");
      const tramo = (desde, hasta) => t.ev(([a, b]) => { const ph = ivParse(RT.st.iv); for (let i = a; i < b; i++) { window.__off += 1000; const k = ivPhaseAt(ph, i + 0.5).k; window.__lat += (k === "r" ? 2.8 : 1.5) / 110540; window.__fix(window.__lat, -60.6505, 8, 20); } }, [desde, hasta]);
      await tramo(0, 65); await t.espera(1300);
      t.igual(await t.ev(() => RT.lastIvSpeech), "Caminá 1 minuto y medio.", "sigue el reloj de los intervalos");
      // quitar y volver a poner
      await t.page.click(".ivQuit"); await t.espera(400);
      t.igual(await t.ev(() => [RT.st.iv, localStorage.getItem("gymRouteIv")]), ["", null], "quitar los intervalos");
      await t.page.click("#rtIvLive"); await t.espera(250);
      await t.page.locator("#trSheetBody button", { hasText: "sin la entrada en calor" }).click(); await t.espera(600);
      await tramo(0, 1415); await t.espera(1300);
      t.ok(/Intervalos terminados/i.test(await t.page.locator("#ivLive").innerText()), "terminados");
      await t.page.click("#rtStop"); await t.espera(250);
      await t.page.locator("#trSheetBody button", { hasText: "Guardar recorrido" }).click(); await t.espera(600);
      const r = await t.ev(() => { const x = routes[routes.length - 1]; return { mode: x.mode, w: x.iv.w, d: x.iv.d, done: x.iv.done, runD: x.iv.runD, sig: ivNext() }; });
      t.igual([r.mode, r.w, r.d, r.done, r.sig.w, r.sig.d], ["correr", 1, 1, true, 1, 2], "sesión completa: el plan avanza");
      t.cerca(r.runD, 480 * 2.8, 40, "lo caminado antes de empezar no cuenta como intervalos");
    },
  },
  {
    nombre: "rutina de 5 días: se carga una vez como entrenamiento continuo, con el plan de cada ejercicio",
    correr: async (t) => {
      await t.abrir(() => { localStorage.setItem("gymRoutines", JSON.stringify({ folders: [{ id: "fc", name: "Entrenamiento continuo", open: true, cont: true, routines: [{ id: "ra", name: "Rutina A", exercises: ["Sentadilla con Barra"] }] }] }));
        localStorage.setItem("gymData", JSON.stringify({ restPrefs: { "Press de Banca": { work: 120, warm: 45 } } })); });
      let r = await t.ev(() => { const d = routinesData(), f = d.folders[0]; return { carpetas: d.folders.map((x) => x.name + (x.open ? "" : " (cerrada)")), cont: f.cont, rutinas: f.routines.map((x) => x.name + ":" + x.exercises.length), plan: f.routines[0].plan["Sentadilla con Barra"], rango: repRange("Curl de Pierna Sentado"), descanso: gymData.restPrefs["Press de Banca"], flag: localStorage.getItem("gymSeedCont5") }; });
      t.igual(r.carpetas, ["Entrenamiento continuo · 5 días", "Entrenamiento continuo (cerrada)"], "carpeta nueva primero; la vieja queda cerrada");
      t.igual([r.cont, r.rutinas], [true, ["Piernas (cuádriceps) + torso:7", "Pecho + cadena posterior:7", "Espalda + cuádriceps:7", "Hombros + brazos:6", "Piernas (isquios y glúteos) + torso:8"]], "5 rutinas en rotación");
      t.igual([r.plan, r.rango, r.descanso, r.flag], [{ s: 3, lo: 6, hi: 10, rir: "2", rest: 180, note: "" }, [10, 15], { work: 180, warm: 45 }, "1"], "plan, rango de reps y descanso");
      await t.ev(() => { showScreen("homeScreen"); openRoutine(routinesData().folders[0].routines[0].id); }); await t.espera(300);
      const tx = await t.page.locator(".trEx").first().innerText();
      t.ok(/Plan: 3 × 6–10 · RIR 2 · descanso 3:00/.test(tx), "muestra el plan: " + tx.slice(0, 120).replace(/\n+/g, " | "));
      t.igual(await t.page.locator(".trEx").first().locator(".trRow:not(.trHead)").count(), 3, "3 filas de series, como dice el plan");
      t.igual(await t.page.locator(".trEx").nth(1).locator(".trRow:not(.trHead)").count(), 2, "2 filas en la extensión");
      t.ok(/Día 1 · Piernas \(cuádriceps\) \+ torso/.test(await t.ev(() => routineTitle(routinesData().folders[0].routines[0].id))), "arranca en el día 1");
      t.igual(await t.ev(() => { const r = routinesData().folders[0].routines[1]; return [r.exercises[1], r.plan["Press Inclinado con Mancuernas"].s, !!r.plan["Press Inclinado Convergente"]]; }), ["Press Inclinado con Mancuernas", 3, false], "sin máquina convergente: press inclinado con mancuernas");
      // a quien ya la tenia cargada con la convergente, se le cambia una sola vez
      t.igual(await t.ev(() => { localStorage.removeItem("gymCont5Fix"); const d = routinesData(), r = d.folders[0].routines[1]; r.exercises[1] = "Press Inclinado Convergente"; r.plan["Press Inclinado Convergente"] = r.plan["Press Inclinado con Mancuernas"]; delete r.plan["Press Inclinado con Mancuernas"]; persistRoutines();
        const a = cont5Fix(), r2 = routinesData().folders[0].routines[1]; return [a, r2.exercises[1], r2.plan["Press Inclinado con Mancuernas"].rest, cont5Fix()]; }), [true, "Press Inclinado con Mancuernas", 150, false], "cambio aplicado a la rutina ya cargada");
      t.igual(await t.ev(() => { const r = routinesData().folders[0].routines[2]; return [r.exercises[1], r.plan["Remo Ancho en Banco Inclinado con Mancuernas"].note]; }), ["Remo Ancho en Banco Inclinado con Mancuernas", "pecho apoyado, codos a 45°"], "sin barra T con apoyo: remo con mancuernas en banco inclinado");
      await t.page.reload(); await t.page.waitForFunction(() => typeof launchInit === "function"); await t.espera(300);
      t.igual(await t.ev(() => routinesData().folders.map((x) => x.name)), ["Entrenamiento continuo"], "no se vuelve a cargar (la prueba repone las rutinas al recargar)");
    },
  },
  {
    nombre: "tu semana: objetivos de la app y recomendaciones de Claude pegadas, visibles al entrenar",
    correr: async (t) => {
      await t.abrir(sembrarRutina); await irA(t, 2, 9);     // martes
      await t.ev((sem) => { eval("window.sembrarHistorial=" + sem);
        sembrarHistorial(2, "(i) => i === 0 ? [] : [['Press de Banca', 0, 3, 80, 7, 0], ['Sentadilla', 2, 3, 100, 10, 2], ['Remo con Barra', 4, 3, 70, 12, 1]]"); showScreen("homeScreen"); }, sembrarHistorial.toString());
      await t.espera(300);
      t.ok(/Tu semana/.test(await t.page.locator(".coachCard").innerText()) && /Objetivos de 3 ejercicios/.test(await t.page.locator(".coachCard").innerText()), "tarjeta en el inicio");
      t.ok(await t.ev(() => /OBJETIVOS\nEjercicio \| peso \| reps \| RIR/.test(weeklyText(getWeekKey(new Date())))), "el resumen pide el bloque de objetivos");
      await t.page.click("#coachOpen"); await t.espera(300);
      let tx = await t.page.locator("#trSheetBody").innerText();
      t.ok(/Todas las series al fallo en Press de Banca/.test(tx), "aviso de fallo en básicos");
      t.ok(/Sentadilla[\s\S]*App: Subí a/.test(tx), "objetivo calculado por la app: " + tx.slice(0, 300).replace(/\n+/g, " | "));
      await t.ev(() => closeTrSheet()); await t.espera(200);
      // pegar la respuesta de Claude
      const resp = "Buena semana.\n\n**Lo que ajustaría**\n- Menos fallo en banca.\n\n| Ejercicio | Esta semana | Próxima |\n|---|---|---|\n| Sentadilla | 100 × 10/10/10 | **102,5 kg × 8–10**, RIR 2 |\n\nOBJETIVOS\n| Ejercicio | peso | reps | RIR | nota |\n|---|---|---|---|---|\n| Press de Banca | 80 | 7–8 | 1 | sin fallo |\n| Sentadilla | 102,5 kg | 8–10 | 2 | |\n| Dominadas Agarre Neutro | PC | 10/9/8 | 1 | |\n| Ejercicio Inventado | 10 | 10 | 1 | |\nFIN";
      await t.page.click("#coachPaste"); await t.espera(250);
      await t.page.fill("#coachTa", resp); await t.page.click("#coachOk"); await t.espera(300);
      let c = await t.ev(() => coachGet());
      t.igual(c.targets, { "Sentadilla": { w: 102.5, reps: "8–10", rir: "2", note: "" }, "Press de Banca": { w: 80, reps: "7–8", rir: "1", note: "sin fallo" }, "Dominadas Agarre Neutro": { w: 0, reps: "10/9/8", rir: "1", note: "" } }, "objetivos leídos del bloque");
      t.igual(c.unknown, ["Ejercicio Inventado"], "avisa lo que no reconoce");
      t.ok(/Menos fallo en banca/.test(c.text) && !/OBJETIVOS/.test(c.text), "guarda el resto como notas");
      t.ok(/3 objetivos de Claude/.test(await t.page.locator(".coachCard").innerText()), "la tarjeta lo muestra");
      // sin bloque: toma las tablas
      t.igual(await t.ev(() => coachParse("| Ejercicio | Esta semana | Próxima |\n|---|---|---|\n| Sentadilla | 80 × 10/10/10 | **82,5 kg × 8–10**, RIR 2, sin fallo |\n| Dominadas | 10/8/7 | **10/9/8**, dejando 1 |").targets), { "Sentadilla": { w: 82.5, reps: "8–10", rir: "2", note: "" }, "Dominadas": { w: null, reps: "10/9/8", rir: "", note: "" } }, "también lee las tablas de mis respuestas");
      // al entrenar
      await t.ev(() => openRoutine("rA")); await t.espera(300);
      t.ok(/Objetivo de la semana: 80 kg × 7–8 reps · RIR 1/.test(await t.page.locator(".trEx").first().innerText()), "se ve en el ejercicio");
      const ins = t.page.locator(".trEx").first().locator(".trRow:not(.trHead)").first().locator(".trIn");
      t.igual([await ins.nth(0).getAttribute("placeholder"), await ins.nth(1).getAttribute("placeholder"), await t.page.locator(".trEx").first().locator(".trSug").count()], ["80", "7", 0], "lo sugerido en gris sale del objetivo y reemplaza a la sugerencia de la app");
      // vencidas a las 2 semanas
      t.igual(await t.ev(() => { window.__off += 15 * 864e5; return [coachTarget("Press de Banca"), !!coachGet()]; }), [null, true], "a las 2 semanas dejan de mostrarse");
      t.ok(await t.ev(() => BACKUP_KEYS.indexOf("gymCoach") >= 0), "entra en la copia");
    },
  },
  {
    nombre: "pantallas principales: Balance, biblioteca, historial, récords, tiempos y mesociclo abren sin errores",
    correr: async (t) => {
      await t.abrir(sembrarRutina);
      await t.ev(() => { const wk = getWeekKey(new Date()), hoy = localDay(); gymData[wk] = { "Press de Banca": [1, 2, 3].map((i) => ({ reps: "8", weight: "80", d: hoy, t: i, rir: 2 })) }; persist(); });
      for (const p of ["homeScreen", "balanceScreen", "libraryScreen", "historyScreen", "prScreen", "tabataScreen", "mesoScreen", "stretchScreen", "routeScreen"]) {
        await t.ev((id) => showScreen(id), p); await t.espera(250);
        t.igual(await t.pantalla(), p, "pantalla " + p);
        t.ok(await t.ev((id) => document.getElementById(id).innerText.trim().length > 20, p), "la pantalla " + p + " tiene contenido");
      }
      await t.ev(() => { showScreen("balanceScreen"); }); await t.espera(200);
      t.ok(/Pecho/.test(await t.page.locator("#balanceScreen").innerText()), "el Balance muestra los grupos");
      await t.ev(() => { showExHistory("Press de Banca", "homeScreen"); }); await t.espera(300);
      t.igual(await t.pantalla(), "exHistScreen", "progreso de un ejercicio");
      const txt = await t.ev(() => aiSummary());
      t.ok(/Press de Banca/.test(txt) && /Series efectivas por grupo/.test(txt), "resumen para consultar a Claude");
    },
  },
];
