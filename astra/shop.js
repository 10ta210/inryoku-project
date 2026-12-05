// astra/shop.js — P3 EC。商品・価格・コピーは現行サイト (p3_code_for_claude.js) と同一。
// 決済: 現行同様、Shopify variant 未設定のためチェックアウトは「準備中」(過程 B は司さん作業)。
const PRODUCTS = [
  { id: 'enter-the-inryoku-tee', name: 'ENTER THE inryokü TEE', price: 8800, image: 'enter_the_inryoku_tee.jpg', color: 'Heather Grey', description: 'グレーの中を、虹を曳いて走る。i は最初からそこにいた。', details: '200gsm · Oversized Fit · DTF Print · Heather Grey' },
  { id: 'enter-pixel-tee', name: 'ENTER (PIXEL) TEE', price: 8800, image: 'enter_pixel_tee.jpg', color: 'Sand Beige', description: 'EXIT は出口じゃない。視点を変えれば ENTER。同じ記号、違う意味。', details: '200gsm · Regular Fit · DTF Print · Sand Beige' },
  { id: 'heart-rocket-tee', name: 'HEART ROCKET TEE', price: 9800, image: 'heart_rocket_tee.jpg', color: 'Black', description: 'ドットの惑星に、心臓が灯る。ロケットは、まだ知らない自分へ向かう。', details: '220gsm · Oversized Fit · DTF Print · Black' },
  { id: 'human-tee', name: 'HUMAN TEE', price: 8800, image: 'human_tee.jpg', color: 'Black', description: '作品名:Human / 制作年:現在 / 素材:衣服、記憶、選択。Hello world.', details: '200gsm · Oversized Fit · DTF Print · Black' },
  { id: 'yes-i-am-tee', name: 'YES. I am TEE', price: 8800, image: 'yes_i_am_tee.jpg', color: 'Sky Blue', description: 'カーソルが問いかける。"Are you human?" — YES. I am.', details: '200gsm · Regular Fit · DTF Print · Sky Blue' },
  { id: 'hello-world-tee', name: 'HELLO WORLD TEE', price: 8800, image: 'hello_world_tee.jpg', color: 'Black', description: 'HELLO WORLD — Space と Enter。最初の一歩は、いつもこの2つのキーから。', details: '200gsm · Oversized Fit · DTF Print · Black' },
  { id: 'heart-pixel-tee', name: 'HEART (PIXEL) TEE', price: 8800, image: 'heart_pixel_tee.jpg', color: 'Black', description: 'サーモグラフィのドットの心臓。Human — 体温だけが、君が生きてる証。', details: '200gsm · Regular Fit · DTF Print · Black' },
  { id: 'heart-thermo-tee', name: 'HEART (THERMO) TEE', price: 9800, image: 'heart_thermo_tee.jpg', color: 'Black', description: '有刺鉄線に巻かれても、心臓は熱を放つ。ロケットは、その熱で飛ぶ。', details: '220gsm · Oversized Fit · DTF Print · Black' },
  { id: 'fuck-you-tee', name: 'F*CK YOU (MIRROR) TEE', price: 8800, image: 'fuck_you_tee.jpg', color: 'Black', description: '反転した言葉。鏡で読むと、意味が変わる。視点の転換 = 50%→101%。', details: '200gsm · Oversized Fit · DTF Print · Black' },
  { id: 'enter-hoodie', name: 'ENTER HOODIE', price: 12800, image: 'enter_hoodie.webp', color: 'Washed Black', description: 'EXIT は出口じゃない。未知へ ENTER する。重厚な一着。', details: 'Heavyweight 400gsm · Oversized Fit · DTF Print (50+ washes)' },
  { id: 'logo-hoodie', name: 'inryokü LOGO HOODIE', price: 12800, image: 'info_logo_hoodie.webp', color: 'Washed Black', description: '原点。グレーの中に、すべての色が眠っている。', details: 'Heavyweight 400gsm · Oversized Fit · DTF Print (50+ washes)' },
];
const SIZES = ['S', 'M', 'L', 'XL', '2XL'];
const yen = (n) => '¥' + n.toLocaleString('ja-JP');
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

export function initShop(c) {
  const grid = $('grid');
  grid.innerHTML = PRODUCTS.map((p, i) => `
    <article class="card" style="--i:${i}">
      <button class="card-hit" data-id="${p.id}" aria-label="${esc(p.name)} の詳細を見る">
        <div class="card-media"><img src="../public/${p.image}" alt="${esc(p.name)}" loading="lazy" decoding="async"></div>
        <div class="card-meta">
          <span class="card-name">${esc(p.name)}</span>
          <span class="card-price">${yen(p.price)}</span>
        </div>
        <span class="card-color">${esc(p.color)}</span>
      </button>
    </article>`).join('');
  grid.querySelectorAll('img').forEach((img) => img.addEventListener('error', () => img.closest('.card-media').classList.add('is-missing'), { once: true }));
  // hover: spectrum のヘアラインが 1 回走る + 80ms chime
  grid.querySelectorAll('.card').forEach((card) => {
    card.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'mouse') return;
      card.classList.remove('is-sweep'); void card.offsetWidth; card.classList.add('is-sweep');
      // c.audio.chime(); // 旧。hover の音は sound.js の「虹のヘアライン」(RGBCMY の 0.4s グリッサンド) が受け持つ
      if (!c.sound) c.audio.chime();
    });
  });

  // ── カート (localStorage に保存) ──
  let cart = [];
  try { cart = JSON.parse(localStorage.getItem('astra_cart') || '[]'); } catch (e) { cart = []; }
  const save = () => { try { localStorage.setItem('astra_cart', JSON.stringify(cart)); } catch (e) {} };
  function renderCart() {
    const n = cart.reduce((s, it) => s + it.qty, 0);
    $('cart-count').textContent = String(n);
    $('cart-open').setAttribute('aria-label', `カートを開く (${n} 点)`);
    const list = $('drawer-list');
    if (!cart.length) list.innerHTML = '<li class="drawer-empty">カートは空です。<br><span class="mono">i はまだ何も着ていない。</span></li>';
    else list.innerHTML = cart.map((it, i) => {
      const p = PRODUCTS.find((x) => x.id === it.id);
      return `<li class="line">
        <img src="../public/${p.image}" alt="" class="line-img">
        <div class="line-info"><span class="line-name">${esc(p.name)}</span><span class="mono line-sub">${it.size} · ${yen(p.price)}</span></div>
        <div class="line-qty mono">
          <button data-dec="${i}" aria-label="${esc(p.name)} を 1 つ減らす">−</button><span>${it.qty}</span><button data-inc="${i}" aria-label="${esc(p.name)} を 1 つ増やす">+</button>
        </div></li>`;
    }).join('');
    $('drawer-total').textContent = yen(cart.reduce((s, it) => s + PRODUCTS.find((x) => x.id === it.id).price * it.qty, 0));
  }
  $('drawer-list').addEventListener('click', (e) => {
    const inc = e.target.dataset.inc, dec = e.target.dataset.dec;
    if (inc !== undefined) cart[+inc].qty++;
    if (dec !== undefined) { cart[+dec].qty--; if (cart[+dec].qty <= 0) cart.splice(+dec, 1); }
    save(); renderCart();
  });
  renderCart();

  // ── モーダル ──
  let current = null, size = null, lastFocus = null;
  function openModal(id) {
    current = PRODUCTS.find((p) => p.id === id); size = null;
    lastFocus = document.activeElement;
    $('m-img').src = '../public/' + current.image; $('m-img').alt = current.name;
    $('m-name').textContent = current.name; $('m-price').textContent = yen(current.price) + ' (税込)';
    $('m-color').textContent = current.color.toUpperCase(); $('m-desc').textContent = current.description; $('m-details').textContent = current.details;
    $('m-sizes').innerHTML = SIZES.map((s) => `<button role="radio" aria-checked="false" data-size="${s}" class="size">${s}</button>`).join('');
    $('m-hint').textContent = 'サイズを選んでください';
    $('m-add').disabled = true;
    $('modal').hidden = false;
    requestAnimationFrame(() => { $('modal').classList.add('is-open'); $('m-sizes').querySelector('button').focus(); });
    if (c.sound) c.sound.cue('modal'); // 銀の輪の音 (sound.js)
  }
  // function closeModal() { $('modal').classList.remove('is-open'); setTimeout(() => ($('modal').hidden = true), 260); if (lastFocus) lastFocus.focus(); } // 旧 (音なし)
  // quiet = true: 閉じる音を鳴らさない (カートに入れた時は鐘が鳴るので重ねない)
  function closeModal(quiet) {
    $('modal').classList.remove('is-open'); setTimeout(() => ($('modal').hidden = true), 260); if (lastFocus) lastFocus.focus();
    if (quiet !== true && c.sound) c.sound.cue('modalClose');
  }
  grid.addEventListener('click', (e) => { const b = e.target.closest('.card-hit'); if (b) openModal(b.dataset.id); });
  $('modal').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeModal(); });
  $('m-sizes').addEventListener('click', (e) => {
    const b = e.target.closest('.size'); if (!b) return;
    size = b.dataset.size;
    $('m-sizes').querySelectorAll('.size').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
    $('m-add').disabled = false; $('m-hint').textContent = 'SIZE ' + size;
    // c.audio.chime(); // 旧。サイズの音は sound.js の「色のついた 1 打」(サイズごとに RGBCMY の違う色)
    if (c.sound) c.sound.cue('size', size); else c.audio.chime();
  });
  $('m-add').addEventListener('click', () => {
    if (!size) return;
    const ex = cart.find((it) => it.id === current.id && it.size === size);
    if (ex) ex.qty++; else cart.push({ id: current.id, size, qty: 1 });
    // save(); renderCart(); closeModal(); // 旧
    save(); renderCart(); closeModal(true);
    toast(`${current.name} (${size}) をカートに入れました`);
    // c.audio.bell(880, 0.06, 1.6); // 旧。カートに入れた音は sound.js の小さな銀の鐘
    if (c.sound) c.sound.cue('cart'); else c.audio.bell(880, 0.06, 1.6);
  });

  // ── ドロワー ──
  // 開閉の音 = 短いひと撫で (sound.js)
  function openDrawer() { $('drawer').hidden = false; requestAnimationFrame(() => $('drawer').classList.add('is-open')); lastFocus = document.activeElement; $('drawer').querySelector('[data-dclose]').focus(); if (c.sound) c.sound.cue('drawer'); }
  function closeDrawer() { $('drawer').classList.remove('is-open'); setTimeout(() => ($('drawer').hidden = true), 300); if (lastFocus) lastFocus.focus(); if (c.sound) c.sound.cue('drawerClose'); }
  $('cart-open').addEventListener('click', openDrawer);
  $('drawer').addEventListener('click', (e) => { if (e.target.closest('[data-dclose]')) closeDrawer(); });
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!$('modal').hidden) closeModal(); else if (!$('drawer').hidden) closeDrawer();
  });

  let tt = 0;
  function toast(msg) { const el = $('toast'); el.textContent = msg; el.classList.add('is-on'); clearTimeout(tt); tt = setTimeout(() => el.classList.remove('is-on'), 2600); }
  return { openModal, openDrawer };
}
