// Só na versão de navegador: guarda o app no celular para abrir sem internet.
// A lista e a versão são preenchidas por ferramentas/montar-camera.mjs.
const VERSAO = 'camera-e7fee741bdfc', ARQUIVOS = [
 "./",
 "config.js",
 "css/camera.css",
 "fontes/barlow-400.woff2",
 "fontes/barlow-600.woff2",
 "fontes/barlow-700.woff2",
 "fontes/barlow-semi-600.woff2",
 "fontes/barlow-semi-700.woff2",
 "ia/LICENCA-YOLOX.txt",
 "ia/achar.js",
 "ia/ort.wasm.min.js",
 "ia/yolox_nano.onnx",
 "icones/icone-180.png",
 "icones/icone-192.png",
 "icones/icone-512.png",
 "icones/icone-cheio-512.png",
 "icones/icone.svg",
 "img/exemplos/buraco-na-borda.jpg",
 "img/exemplos/cratera.jpg",
 "img/exemplos/entulho-na-rua.jpg",
 "img/exemplos/faixa-gasta.jpg",
 "img/exemplos/lixo-na-calcada.jpg",
 "img/exemplos/panela-na-pista.jpg",
 "img/exemplos/panelas-na-faixa.jpg",
 "img/exemplos/pavimento-rachado.jpg",
 "img/teste/pista-1.jpg",
 "img/teste/pista-2.jpg",
 "img/teste/pista-3.jpg",
 "img/teste/pista-4.jpg",
 "img/teste/pista-5.jpg",
 "img/teste/pista-6.jpg",
 "index.html",
 "js/aparelho.js",
 "js/app.js",
 "js/captura.js",
 "js/cidades.js",
 "js/comum/cofre.js",
 "js/comum/exif.js",
 "js/comum/geo.js",
 "js/comum/zip.js",
 "js/convite.js",
 "js/desenho.js",
 "js/envio.js",
 "js/guarda.js",
 "js/lente.js",
 "js/mapa.js",
 "js/rota.js",
 "js/saida.js",
 "js/simular.js",
 "js/tratar.js",
 "manifest.webmanifest",
 "mapas/lista.json",
 "mapas/varzea-grande-mt.json",
 "servidor.json",
 "vendor/preact-htm.js"
];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSAO).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(l => Promise.all(l.filter(k => k !== VERSAO).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  // O que vai para a central (outro endereço) passa direto para a rede: nada disso é guardado nem respondido daqui.
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request).then(n => {
    // Mapas de outras cidades e o motor do detector (são dois, e cada celular usa um) entram na memória na primeira vez que são usados.
    if (n.ok && (u.pathname.includes('/mapas/') || u.pathname.includes('/ia/'))) { const copia = n.clone(); caches.open(VERSAO).then(c => c.put(e.request, copia)); }
    return n;
  })));
});
