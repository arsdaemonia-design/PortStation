const quieto = matchMedia("(prefers-reduced-motion: reduce)");
const $ = (s) => document.querySelector(s);

// Console wheel, as in the app's Big Picture. Data: catalogo.js, made from the real catalog.
const consolas = CATALOGO.consolas, rueda = $(".rueda"), lista = $("#ports"), filtros = [...document.querySelectorAll("[data-os]")];
let actual = Math.max(0, consolas.findIndex((x) => x.id === "n64")), sistema = "", tocada = false;
const botones = consolas.map((x, i) => {
  const b = document.createElement("button");
  b.type = "button"; b.className = "c"; b.tabIndex = -1;
  b.setAttribute("aria-label", `${x.name}: ${x.ports.length}`);
  b.innerHTML = `<img src="img/consolas/${x.id}.webp" alt="" width="398" height="398" draggable="false">`;
  b.addEventListener("click", () => { if (!arrastrada) { tocada = true; elige(i); } });
  rueda.insertBefore(b, $(".flecha"));
  return b;
});
function elige(i) {
  const n = consolas.length;
  actual = (i + n) % n;
  botones.forEach((b, k) => {
    let o = k - actual;
    if (Math.abs(o) > n / 2) o -= Math.sign(o) * n;
    b.style.setProperty("--o", o);
    b.classList.toggle("lejos", Math.abs(o) > 3);
  });
  rueda.style.setProperty("--color", consolas[actual].color);
  $("#consola").textContent = consolas[actual].name;
  pinta();
}
function pinta() {
  const es = document.documentElement.lang === "es", todos = consolas[actual].ports, ports = todos.filter((p) => p[2].includes(sistema));
  lista.replaceChildren(...ports.map(([titulo, proyecto, , url]) => {
    const li = document.createElement("li"), s = document.createElement("span"), a = document.createElement("a");
    s.textContent = titulo; a.textContent = proyecto; a.href = url;
    li.append(s, a);
    return li;
  }));
  if (!ports.length) {
    const li = document.createElement("li");
    li.className = "nada"; li.textContent = es ? "Ninguno confirmado para este sistema." : "None confirmed for this system.";
    lista.append(li);
  }
  lista.scrollTop = 0;
  $("#cuenta").textContent = sistema ? `${ports.length} / ${todos.length}` : `${ports.length}`;
}
const alCambiarIdioma = pinta;
const mueve = (d) => { tocada = true; elige(actual + d); };
$(".izq").addEventListener("click", () => mueve(-1));
$(".der").addEventListener("click", () => mueve(1));
rueda.addEventListener("keydown", (e) => {
  const d = { ArrowLeft: -1, ArrowRight: 1, PageUp: -5, PageDown: 5 }[e.key];
  if (d) { e.preventDefault(); mueve(d); }
});
let inicio = null, arrastrada = false;
rueda.addEventListener("pointerdown", (e) => { inicio = e.clientX; arrastrada = false; });
addEventListener("pointermove", (e) => {
  if (inicio === null || Math.abs(e.clientX - inicio) < 60) return;
  mueve(e.clientX < inicio ? 1 : -1); inicio = e.clientX; arrastrada = true;
});
for (const fin of ["pointerup", "pointercancel"]) addEventListener(fin, () => { inicio = null; setTimeout(() => { arrastrada = false; }); });
filtros.forEach((b) => b.addEventListener("click", () => {
  tocada = true; sistema = b.dataset.os;
  filtros.forEach((x) => x.setAttribute("aria-pressed", x === b));
  pinta();
}));
elige(actual);
// It turns on its own until someone touches it.
setInterval(() => { if (!tocada && !quieto.matches && !document.hidden && scrollY < innerHeight / 2 && !rueda.matches(":hover")) elige(actual + 1); }, 2600);

// A controller moves it too, as in the app.
let antes = 0;
addEventListener("gamepadconnected", function lee() {
  const m = [...navigator.getGamepads()].find(Boolean);
  if (!m) return;
  const x = m.axes[0] ?? 0, d = m.buttons[14]?.pressed || x < -.6 ? -1 : m.buttons[15]?.pressed || x > .6 ? 1 : 0, ahora = performance.now();
  if (d && ahora - antes > 220) { antes = ahora; mueve(d); }
  if (!d) antes = 0;
  requestAnimationFrame(lee);
});

// The main button offers the visitor's system.
const agente = navigator.userAgent, so = /Android/.test(agente) ? "a" : /iPhone|iPad/.test(agente) ? "" : /Mac/.test(agente) ? "m" : /Linux|X11/.test(agente) ? "l" : "w";
const fila = so && $(`[data-so=${so}]`);
if (fila) {
  fila.classList.add("tuyo");
  $("#bajar").href = fila.querySelector(".baja").href;
  $("#so").textContent = { a: "Android", m: "macOS", l: "Linux", w: "Windows" }[so];
  $("#peso").textContent = fila.querySelector(".peso").textContent;
}

// Language: Spanish or English, remembered between visits.
const raiz = document.documentElement;
function idioma(x) {
  raiz.lang = x;
  document.title = document.body.dataset[x];
  try { localStorage.setItem("idioma", x); } catch {}
  alCambiarIdioma();
}
let guardado; try { guardado = localStorage.getItem("idioma"); } catch {}
idioma(guardado || (navigator.language.startsWith("es") ? "es" : "en"));
document.querySelector(".idioma").addEventListener("click", () => idioma(raiz.lang === "es" ? "en" : "es"));

// Floating pixels.
const lienzo = document.getElementById("pixeles"), c = lienzo.getContext("2d");
const puntos = Array.from({ length: innerWidth < 821 ? 16 : 46 }, (_, i) => ({ x: Math.random(), y: Math.random(), t: 2 + Math.random() * 5, v: .004 + Math.random() * .012, a: .15 + Math.random() * .4, k: ["#5ce1e5", "#d847ee", "#dfe7ee"][i % 3] }));
function dibuja(ms) {
  c.clearRect(0, 0, lienzo.width, lienzo.height);
  for (const p of puntos) {
    c.globalAlpha = p.a; c.fillStyle = p.k;
    c.fillRect(p.x * lienzo.width, (((p.y - ms / 1000 * p.v) % 1) + 1) % 1 * lienzo.height, p.t, p.t);
  }
}
function mide() { lienzo.width = innerWidth; lienzo.height = innerHeight; dibuja(performance.now()); }
addEventListener("resize", mide); mide();
(function cuadro(ms) { if (!quieto.matches && ms) dibuja(ms); requestAnimationFrame(cuadro); })();
