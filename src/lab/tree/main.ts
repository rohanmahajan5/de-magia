import './tree.css';
import { BASELINE, RANK_COST, TRADITIONS, type Node, type Tradition } from './data';
import { icon } from './icons';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const tabs = $('tabs'), board = $('board'), card = $('card'), wheel = $('wheel'), ptsEl = $('pts'), base = $('baseline');

const ranks = new Map<string, number>();
const cycle: Record<string, string[]> = { kabbalah: [], vedic: [], daoist: [] };
let points = 12;
let current: Tradition = TRADITIONS[0];
let focus: Node | undefined;
const CYCLE_MAX = 4;

const rank = (n: Node) => ranks.get(n.id) ?? 0;
const below = (n: Node): Node | undefined => {
  for (const b of current.branches) {
    const i = b.nodes.indexOf(n);
    if (i > 0) return b.nodes[i - 1];
  }
  return undefined;
};
const open = (n: Node) => {
  const b = below(n);
  return !b || rank(b) > 0;
};
const canBuy = (n: Node) => open(n) && rank(n) < 3 && points >= RANK_COST[rank(n)];

function buy(n: Node): void {
  if (!canBuy(n)) return;
  points -= RANK_COST[rank(n)];
  ranks.set(n.id, rank(n) + 1);
  const cy = cycle[current.id];
  if (n.kind === 'active' && rank(n) === 1 && cy.length < CYCLE_MAX) cy.push(n.id);
}

function toggleCycle(n: Node): void {
  if (n.kind !== 'active' || rank(n) === 0) return;
  const cy = cycle[current.id];
  const i = cy.indexOf(n.id);
  if (i >= 0) cy.splice(i, 1);
  else if (cy.length < CYCLE_MAX) cy.push(n.id);
}

function render(): void {
  document.body.style.setProperty('--c', current.color);
  document.body.style.setProperty('--c2', current.color2);
  document.body.dataset.t = current.id;
  ptsEl.textContent = String(points);

  tabs.innerHTML = '';
  for (const t of TRADITIONS) {
    const spent = t.branches.flatMap((b) => b.nodes).reduce((s, n) => s + rank(n), 0);
    const el = document.createElement('button');
    el.className = 'tab' + (t === current ? ' on' : '');
    el.style.setProperty('--c', t.color);
    el.innerHTML = `<span class="glyph">${t.glyph}</span><span><b>${t.name}</b><small>${t.role}</small></span><em>${spent}</em>`;
    el.onclick = () => { current = t; focus = undefined; render(); };
    tabs.appendChild(el);
  }

  board.innerHTML = `<div class="watermark">${current.glyph}</div>`;
  for (const b of current.branches) {
    const col = document.createElement('div');
    col.className = 'branch';
    const stack = document.createElement('div');
    stack.className = 'stack';
    b.nodes.forEach((n, i) => {
      if (i > 0) {
        const link = document.createElement('div');
        link.className = 'link' + (rank(b.nodes[i - 1]) > 0 ? ' lit' : '');
        stack.appendChild(link);
      }
      const r = rank(n);
      const el = document.createElement('button');
      el.className = `node ${n.kind}` + (r > 0 ? ' owned' : '') + (!open(n) ? ' locked' : '') + (canBuy(n) ? ' buyable' : '') + (focus === n ? ' focus' : '') + (cycle[current.id].includes(n.id) ? ' equipped' : '');
      el.innerHTML = `<span class="disc">${icon(open(n) ? n.icon : 'lock')}</span><span class="pips">${[0, 1, 2].map((k) => `<i class="${k < r ? 'on' : ''}"></i>`).join('')}</span><span class="label">${n.name}</span>`;
      el.onmouseenter = () => { focus = n; renderCard(); };
      el.onclick = () => { focus = n; buy(n); render(); };
      el.oncontextmenu = (e) => { e.preventDefault(); toggleCycle(n); render(); };
      stack.appendChild(el);
    });
    col.appendChild(stack);
    const name = document.createElement('div');
    name.className = 'bname';
    name.textContent = b.name;
    col.appendChild(name);
    board.appendChild(col);
  }

  const all = current.branches.flatMap((b) => b.nodes);
  wheel.innerHTML = `<div class="wtitle"><kbd>E</kbd> cycle</div><div class="diamond">${[0, 1, 2, 3].map((i) => {
    const n = all.find((x) => x.id === cycle[current.id][i]);
    return `<div class="slot s${i}${n ? ' full' : ''}" title="${n?.name ?? 'Empty'}">${n ? icon(n.icon) : ''}</div>`;
  }).join('')}</div><div class="item">${current.item}</div>`;

  base.innerHTML = BASELINE.map((b) => `<div class="bnode" title="${b.name}">${icon(b.icon)}<span>${b.name}</span></div>`).join('');
  renderCard();
}

const KIND = { active: 'Ability', form: 'Upgraded form', passive: 'Passive bonus', utility: 'Non-combat' };

function renderCard(): void {
  const n = focus;
  if (!n) { card.innerHTML = `<div class="empty">Hover a node</div>`; return; }
  const r = rank(n);
  const b = below(n);
  card.innerHTML = `
    <div class="big ${n.kind}">${icon(n.icon)}</div>
    <h2>${n.name}</h2>
    <div class="kind ${n.kind}">${KIND[n.kind]}</div>
    <ol>${n.ranks.map((t, i) => `<li class="${i < r ? 'have' : i === r ? 'next' : ''}"><span>${'I'.repeat(i + 1)}</span>${t}<em>${RANK_COST[i]}</em></li>`).join('')}</ol>
    ${!open(n) && b ? `<div class="need">Needs ${b.name}</div>` : ''}`;
}

$('more').onclick = () => { points += 5; render(); };
$('reset').onclick = () => { ranks.clear(); for (const k in cycle) cycle[k] = []; points = 12; render(); };
render();
