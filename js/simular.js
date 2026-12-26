// Teste sem sair de casa: percorre 1,1 km de ruas reais do centro de Várzea Grande, com fotos prontas no lugar da câmera.
import { lerTracado } from './cidades.js';
import { metros } from './comum/geo.js';

const CAMINHO = 'lzpuI|zo~AxAo@kFuJyBqDhOgC_BcECc@?_DIu@UcAu@{AYaAb@\\';
const RITMO = 5; // vezes mais rápido que um caminhão de verdade
const VELOCIDADE = 5.5, PARADA = [420, 14]; // metros por segundo; onde para e por quantos segundos
const PROBLEMAS = [[95, 'panela-na-pista'], [245, 'lixo-na-calcada'], [335, 'buraco-na-borda'], [515, 'faixa-gasta'], [650, 'panelas-na-faixa'], [770, 'entulho-na-rua'], [905, 'cratera'], [1045, 'pavimento-rachado']];
const cenaDe = m => { const p = PROBLEMAS.find(([em]) => Math.abs(em - m) < 9); return p ? `img/exemplos/${p[1]}.jpg` : `img/teste/pista-${(Math.floor(m / 45) % 6) + 1}.jpg`; };

export async function simular({ aoLer, aoCena, aoFim }) {
  const p = lerTracado(CAMINHO).map(([lng, lat]) => ({ lng, lat }));
  const marcos = p.map((x, i) => (i ? metros(p[i - 1], x) : 0)).reduce((s, d) => [...s, (s.length ? s[s.length - 1] : 0) + d], []);
  const total = marcos[marcos.length - 1], fotos = new Map();
  for (const u of new Set(Array.from({ length: Math.ceil(total / 5) }, (_, i) => cenaDe(i * 5)))) { const i = new Image(); i.src = u; fotos.set(u, i.decode().then(() => i)); }
  const prontas = new Map(await Promise.all(Array.from(fotos, async ([u, i]) => [u, await i])));
  const onde = m => {
    const i = Math.max(1, marcos.findIndex(x => x >= m)), a = p[i - 1], b = p[i], k = (m - marcos[i - 1]) / (marcos[i] - marcos[i - 1] || 1);
    return { lat: a.lat + (b.lat - a.lat) * k, lng: a.lng + (b.lng - a.lng) * k, rumo: (Math.atan2((b.lng - a.lng) * Math.cos((a.lat * Math.PI) / 180), b.lat - a.lat) * 180 / Math.PI + 360) % 360 };
  };
  let m = 0, t = 0, parado = PARADA[1], andando = false;
  const passo = () => {
    t += 1000;
    let v = andando && m < total ? VELOCIDADE : 0;
    if (v && m >= PARADA[0] && parado > 0) { parado--; v = 0; }
    m = Math.min(total, m + v);
    aoCena(prontas.get(cenaDe(m)));
    aoLer({ ...onde(m), precisao: 6, velocidade: v, t });
    if (andando && m >= total) { andando = false; aoFim(); }
  };
  passo();
  const id = setInterval(passo, 1000 / RITMO);
  return { andar: () => { andando = true; }, parar: () => clearInterval(id), agora: () => t };
}
