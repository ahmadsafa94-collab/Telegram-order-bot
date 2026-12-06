// 🌐 The website's design D "Bold & warm" (owner, 2 Dec 2026). Served only by the website (_web_page_html puts it in
// <head> with web_theme.css); the Telegram Mini App never loads it. index.html's webInit() calls webThemeInit() once the
// page is drawn. Everything here only adds or decorates: the shop's own functions (catalogue, basket, checkout, My
// Orders, login, chat) keep doing the work. Wording (owner): iMD within minutes, other subscriptions within 24–48 hours.
const WT_PATHS={
  search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  cart:'<path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6.2"/><circle cx="10" cy="20.5" r="1.3"/><circle cx="17" cy="20.5" r="1.3"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  menu:'<path d="M4 7h16M4 12h16M4 17h16"/>',
  home:'<path d="m3 11 9-7 9 7"/><path d="M5 10v10h14V10"/>',
  grid:'<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>',
  box:'<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  help:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17.2" r=".6" fill="currentColor"/>',
  check:'<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  shield:'<path d="M12 3 4.5 6v6c0 4.5 3.2 7.8 7.5 9 4.3-1.2 7.5-4.5 7.5-9V6z"/><path d="m8.8 12 2.3 2.3 4.4-4.6"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  mail:'<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7 8 6 8-6"/>',
  card:'<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h3"/>',
  chev:'<path d="m9 6 6 6-6 6"/>',
  chevd:'<path d="m6 9 6 6 6-6"/>',
  chat:'<path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4.1A8 8 0 1 1 20 12z"/><path d="M8.5 11h.01M12 11h.01M15.5 11h.01" stroke-width="2.6"/>',
  books:'<path d="M4 19.5V5a1.5 1.5 0 0 1 1.5-1.5H9v16H5.5A1.5 1.5 0 0 1 4 18zM9 3.5h4v16H9zM13.6 4.6l3.6-1 3.4 14.5-3.6 1z"/>',
  list:'<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  phone:'<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10.5 18.5h3"/>',
  inbox:'<path d="M4 5h16v11H9l-5 4z"/>'
};
const WT_FILLED={
  wa:'<path fill="currentColor" d="M12 2.2A9.8 9.8 0 0 0 3.6 17l-1.4 5 5.1-1.3A9.8 9.8 0 1 0 12 2.2zm0 17.9a8.1 8.1 0 0 1-4.1-1.1l-.3-.2-3 .8.8-3-.2-.3A8.1 8.1 0 1 1 12 20.1zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.6 6.6 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.9c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7.5-.1 1.5-.6 1.8-1.2.2-.6.2-1.1.1-1.2l-.5-.4z"/>',
  tg:'<path fill="currentColor" d="M21.4 4.1 2.9 11.2c-1.3.5-1.2 1.2-.2 1.5l4.7 1.5 1.8 5.6c.2.7.4.9.9.9.4 0 .6-.2.9-.4l2.3-2.2 4.7 3.5c.9.5 1.5.2 1.7-.8l3.1-14.5c.3-1.3-.5-1.8-1.4-1.4zM9.7 14.6l-.4 4-1.5-4.8L18.9 7z"/>'
};
function wtIc(n,cls){
  const c=' class="wt-ic'+(cls?' '+cls:'')+'" viewBox="0 0 24 24" aria-hidden="true" focusable="false"';
  return WT_FILLED[n]?'<svg'+c+'>'+WT_FILLED[n]+'</svg>'
    :'<svg'+c+' fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+(WT_PATHS[n]||'')+'</svg>';
}
function wtMark(){
  return '<svg class="wt-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><rect width="32" height="32" rx="9" fill="currentColor"/>'
    +'<path d="M13 8.5h6v4.5h4.5v6H19v4.5h-6V19H8.5v-6H13z" fill="#073b2f"/></svg>';
}
function wtEsc(s){ return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function wtEl(html){ const w=document.createElement('div'); w.innerHTML=html.trim(); return w.firstElementChild; }

// ── live prices: the cheapest item a visitor can buy now (not hidden, removed or out of stock; the promo price while
// a promo runs). Moved here from index.html (1 Dec 2026's "From $X"), unchanged.
function webFromItem(cat){
  const ids=[];
  if(cat.groups) cat.groups.forEach(g=>{ if(!g.hidden) g.items.forEach(i=>ids.push(i.id)); });
  if(cat.single) cat.single.forEach(i=>ids.push(i.id));
  if(cat.panel) cat.panel.forEach(p=>p.variants.forEach(v=>ids.push(v.id)));
  let best=null, n=0;
  ids.forEach(id=>{
    if(!IMAP[id]||OOS_IDS.has(id)||REMOVED_IDS.has(id)||promoHiddenNow(id)) return;
    const p=Number(promoLivePrice(id));
    if(!(isFinite(p)&&p>0)) return;
    n++;
    if(!best||p<best.price) best={id,price:p};
  });
  return best?{...best,count:n}:null;
}
function webFromPrice(cat){ const b=webFromItem(cat); return b?b.price:null; }
function webMoney(n){ return '$'+(Math.round(n)===n?String(n):n.toFixed(2)); }
// Home page (owner, 6 Dec 2026): five cards, iMD · UpToDate · AMBOSS · MKSAP · BoardVitals. MKSAP and BoardVitals are items of
// the Mini App's "More subscriptions" category (mksap_20, boardvitals); on the website each also gets its own card and plans
// section (website only: a tab in #tabs and a #cat-<id> section in #catSec, built here), and the "More subscriptions" and
// "All subscriptions" cards are gone from the home page: the Shop tab lists everything (wtBuildShop).
const WT_EXTRA=[{id:'mksap',name:'MKSAP',item:'mksap_20'},{id:'boardvitals',name:'BoardVitals',item:'boardvitals'}];
function wtExtraCats(){ return WT_EXTRA.filter(e=>IMAP[e.item]&&document.getElementById('cat-'+e.id)); }
function wtCats(){ return (typeof CATALOG!=='undefined'?CATALOG:[]).concat(wtExtraCats()); }
function wtCat(id){
  const c=(typeof CATALOG!=='undefined'?CATALOG:[]).find(c=>c.id===id); if(c) return c;
  const x=WT_EXTRA.find(e=>e.id===id); return x&&IMAP[x.item]?{id:x.id,name:x.name,single:[{id:x.item}]}:undefined;
}
// "/ year" only when the cheapest item really is a one-year one
function wtPer(best){ const it=best&&IMAP[best.id]; return it&&/\b1\s*year\b/i.test(it.fullname||it.name||'')?' / year':''; }

const WT_CAT={
  uptodate:{t:'UpToDate',d:'Evidence-based clinical answers: official app, browser access, Pathways and offline reading.',n:'plans'},
  imd:{t:'iMD',d:'iMD VIP clinical reference: a new account, or a renewal of your own.',n:'plans'},
  amboss:{t:'AMBOSS',d:'Library and Qbanks for USMLE, boards and the wards.',n:'plans'},
  mksap:{t:'MKSAP',d:'ACP MKSAP 20 (2026), the American College of Physicians’ self-assessment program.',n:'plans'},
  boardvitals:{t:'BoardVitals',d:'BoardVitals VIP question banks for board exam preparation.',n:'plans'},
  other:{t:'More subscriptions',d:'',n:'tools'},
  panel:{t:'All subscriptions',d:'Every subscription we sell, with all its durations, in one list.',n:'options'}
};
function wtOtherDesc(cat){
  const seen=new Set(), out=[];
  (cat&&cat.single||[]).forEach(i=>{ const b=String(i.name||'').split(/\s[-–(]/)[0].trim(); if(b&&!seen.has(b.toLowerCase())){ seen.add(b.toLowerCase()); out.push(b); } });
  return out.slice(0,6).join(', ')+(out.length>6?' and more.':'.');
}
function wtBuildExtraCats(){
  const tabs=document.getElementById('tabs'), sec=document.getElementById('catSec'), other=(CATALOG.find(c=>c.id==='other')||{}).single||[];
  WT_EXTRA.forEach(e=>{
    const src=other.find(i=>i.id===e.item); if(!src||!IMAP[e.item]||document.getElementById('cat-'+e.id)) return;
    const tab=document.createElement('button'); tab.className='tab'; tab.dataset.catid=e.id; tab.textContent=e.name;
    tab.onclick=()=>switchCat(e.id); tabs.appendChild(tab);
    const s=document.createElement('div'); s.id='cat-'+e.id; s.style.display='none';
    const lbl=document.createElement('div'); lbl.className='sl'; lbl.textContent='1 Year Subscription'; s.appendChild(lbl);
    s.appendChild(makeRow({...src,sub:'1 Year'},true)); sec.appendChild(s);
  });
}
// the category cards: logo, name, a line about it, "From $X" and how many plans (idempotent)
function wtDecorateTabs(){
  document.querySelectorAll('#tabs .tab[data-catid],#tabsMore .tab[data-catid]').forEach(t=>{
    if(t.dataset.wt) return;
    const id=t.dataset.catid, cat=wtCat(id), info=WT_CAT[id]||{t:(cat&&cat.name)||id,d:'',n:'plans'};
    const img=t.querySelector('img.tab-logo');
    const logo=img?'<span class="wt-cat-logo"><img src="'+wtEsc(img.getAttribute('src'))+'" alt="" width="44" height="44"></span>'
      :'<span class="wt-cat-logo wt-cat-logo-ic">'+wtIc(id==='panel'?'list':'books')+'</span>';
    const desc=id==='other'?wtOtherDesc(cat):info.d;
    t.dataset.wt='1';
    t.innerHTML=logo+'<span class="wt-cat-body"><span class="wt-cat-title">'+wtEsc(info.t)+'</span>'
      +(desc?'<span class="wt-cat-desc">'+wtEsc(desc)+'</span>':'')+'</span>'
      +'<span class="wt-cat-foot"><span class="w-from"></span><span class="wt-cat-count"></span></span>';
    t.setAttribute('aria-label',info.t);
  });
}
function webPaintFromPrices(){
  wtDecorateTabs();
  document.querySelectorAll('#tabs .tab[data-catid],#tabsMore .tab[data-catid]').forEach(t=>{
    const cat=wtCat(t.dataset.catid); if(!cat) return;
    const best=webFromItem(cat), s=t.querySelector('.w-from'), c=t.querySelector('.wt-cat-count');
    const info=WT_CAT[t.dataset.catid]||{n:'plans'};
    if(s){ s.innerHTML=best?'From <b>'+webMoney(best.price)+'</b>':''; s.hidden=!best; }
    if(c) c.innerHTML=best?(best.count>1?best.count+' '+info.n:'See plans')+wtIc('chev'):'';
  });
  document.querySelectorAll('[data-wt-from]').forEach(e=>{
    const best=webFromItem(wtCat(e.dataset.wtFrom)||{});
    e.innerHTML=best?'from <em>'+webMoney(best.price)+'</em>'+wtPer(best):'';
  });
}

// ── where things are ──
function wtScrollTo(el){
  if(!el) return;
  const hdr=document.querySelector('.hdr'), y=el.getBoundingClientRect().top+window.scrollY-(hdr?hdr.offsetHeight:0)-12;
  const smooth=!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches);
  window.scrollTo({top:Math.max(0,y),behavior:smooth?'smooth':'auto'});
}
function wtCloseMenu(){ const m=document.querySelector('.wt-mnav'); if(m) m.open=false; }
function wtGo(where){
  wtCloseMenu();
  if(where==='shop'){ switchTab('shop'); return; }
  if(where==='orders'){ switchTab('pending'); return; }
  if(where==='subs'){ switchTab('subs'); return; }
  if(where==='help'){ switchTab('contact'); return; }
  if(where==='cart'){ openBasket(); return; }
  if(where==='account'){ webOpenAuth(WEB_SESSION?'account':'login'); return; }
  if(where==='inbox'){ webOpenInbox(); return; }
  const onHome=document.getElementById('p1').classList.contains('on');
  if(!onHome) switchTab('catalog');
  if(where==='home'){ window.scrollTo(0,0); return; }
  const target={how:'webHow',faq:'webFaq',pay:'webPays'}[where];
  if(target) setTimeout(()=>wtScrollTo(document.getElementById(target)),onHome?0:30);
}
function wtPickCat(id){
  wtCloseMenu();
  if(!document.getElementById('p1').classList.contains('on')) switchTab('catalog');
  if(document.getElementById('searchInput').value) clearSearch();
  const t=document.querySelector('.tab[data-catid="'+id+'"]'); if(!t) return;
  if(!t.classList.contains('active')) t.click(); else scrollToCategories();
}
function wtFind(q,go){
  const inp=document.getElementById('searchInput'); if(!inp) return;
  inp.value=q; performSearch(q);
  const h=document.getElementById('wtSearch'); if(h&&h.value!==q) h.value=q;
  if(go) wtScrollTo(document.getElementById('webCatalog'));
}
function wtSearchSubmit(e){ e.preventDefault(); wtFind(document.getElementById('wtSearch').value,true); return false; }

// ── the ways to pay the website takes (WEB.methods) ──
function wtPays(){
  const M=new Set((WEB&&WEB.methods)||[]), pays=[];
  if(M.has('card')) pays.push(['Visa / Mastercard',LOGOS.card]);
  if(M.has('crypto')||M.has('Cryptocurrency')) pays.push(['Crypto (USDT, BTC)','']);
  [['Revolut',LOGOS.revolut],['Ria',LOGOS.ria],['Paysend',LOGOS.paysend],['TapTap Send',LOGOS.taptap]].forEach(x=>{ if(M.has(x[0])) pays.push(x); });
  const nLocal=Object.keys(typeof FLAGS==='object'?FLAGS:{}).filter(c=>M.has(c)).length;
  if(nLocal) pays.push(['Local transfer in '+nLocal+' countries','']);
  return pays;
}
function wtPayWords(){
  const n=wtPays().map(p=>p[0].replace(/ \(.*\)$/,'').replace(/^Visa \/ Mastercard$/,'card').replace(/^Crypto$/,'crypto').replace(/^Local transfer in .*/,'a local transfer'));
  return n.length>1?n.slice(0,-1).join(', ')+' or '+n[n.length-1]:(n[0]||'');
}
function wtContactLinks(cls){
  const t=(WEB&&WEB.telegram)||'', w=(WEB&&WEB.whatsapp)||'';
  return (w?'<a class="wt-btn wt-btn-wa'+(cls||'')+'" href="https://wa.me/'+encodeURIComponent(w)+'" target="_blank" rel="noopener">'+wtIc('wa')+'WhatsApp</a>':'')
    +(t?'<a class="wt-btn wt-btn-tg'+(cls||'')+'" href="'+wtEsc(t)+'" target="_blank" rel="noopener">'+wtIc('tg')+'Telegram</a>':'');
}
const WT_FAQ=()=>[
  ['How fast will I receive my login?','iMD is delivered within minutes of your payment being confirmed. All other subscriptions are delivered within 24–48 hours. We email you, and the login also stays in My Orders.'],
  ['Which payment methods can I use?','You can pay by '+wtPayWords()+'. Need another way to pay? Message us on WhatsApp or Telegram.'],
  ['Is my subscription guaranteed?','Yes. Every subscription is guaranteed for the full duration of your subscription.'],
  ['What if I lose access?','Contact us on WhatsApp or Telegram and we will fix it for you.'],
  ['Can I get a refund?','For refunds, please contact us on WhatsApp or Telegram.']
];
function wtFaqHtml(pre){
  return WT_FAQ().map((x,i)=>'<details class="wt-qa"'+(i===0?' open':'')+'><summary id="'+pre+'q'+i+'">'+wtEsc(x[0])+wtIc('chevd','wt-qa-ic')+'</summary><p>'+wtEsc(x[1])+'</p></details>').join('');
}

// ── the page ──
function wtBuildHeader(){
  const top=document.querySelector('.hdr-top'); if(!top||top.querySelector('.wt-brand')) return;
  const nav=[['shop','Shop'],['how','How it works'],['orders','My orders'],['help','Help']]
    .map(x=>'<button type="button" data-wt="'+x[0]+'" onclick="wtGo(\''+x[0]+'\')">'+x[1]+'</button>').join('');
  top.insertBefore(wtEl('<a class="wt-brand" href="/" aria-label="Medic Accounts, home" onclick="event.preventDefault();wtGo(\'home\')">'+wtMark()
    +'<span class="wt-brand-name">Medic<b>Accounts</b></span></a>'),top.firstChild);
  top.insertBefore(wtEl('<nav class="wt-nav" aria-label="Main">'+nav+'</nav>'),top.querySelector('.hdr-icons'));
  const icons=top.querySelector('.hdr-icons');
  const acc=document.getElementById('webAccBtn');
  if(acc){ const lbl=WEB_SESSION?'Account':'Log in'; acc.innerHTML=wtIc('user')+'<span>'+lbl+'</span>'; acc.setAttribute('aria-label',WEB_SESSION?'My account':'Log in'); acc.classList.add('wt-acc'); }
  const inbox=document.getElementById('webInboxBtn');
  if(inbox){ const b=inbox.querySelector('.ico-badge'); inbox.innerHTML=wtIc('inbox'); if(b) inbox.appendChild(b); inbox.setAttribute('aria-label','Messages'); }
  const cartBtn=icons&&icons.querySelector('.ico-btn.acc');
  if(cartBtn){ const b=cartBtn.querySelector('.ico-badge'); cartBtn.innerHTML=wtIc('cart'); if(b) cartBtn.appendChild(b); cartBtn.setAttribute('aria-label','Cart'); cartBtn.classList.add('wt-cart'); }
  if(icons) icons.appendChild(wtEl('<details class="wt-mnav"><summary aria-label="Menu">'+wtIc('menu')+'</summary><div class="wt-mnav-panel">'+nav
    +'<button type="button" onclick="wtGo(\'account\')">'+(WEB_SESSION?'My account':'Log in')+'</button></div></details>'));
}
function wtBuildHero(){
  if(document.getElementById('wtHero')) return;
  const pays=wtPays().length;
  const chips=[['UpToDate',"wtPickCat('uptodate')"],['AMBOSS',"wtPickCat('amboss')"],['MKSAP 20',"wtPickCat('mksap')"],['iMD',"wtPickCat('imd')"],['BoardVitals',"wtPickCat('boardvitals')"]]
    .filter(c=>!!document.querySelector('.tab[data-catid="'+/'(\w+)'/.exec(c[1])[1]+'"]'))
    .map(c=>'<button type="button" class="wt-qchip" onclick="'+c[1]+'">'+c[0]+'</button>').join('');
  const art=(cls,id,name)=>'<div class="wt-art-card '+cls+'"><img src="'+wtEsc(LOGOS[id]||'')+'" alt="" width="48" height="48"><div><b>'+name+'</b><span data-wt-from="'+id+'"></span></div></div>';
  const hero=wtEl('<section id="wtHero" class="wt-hero" aria-labelledby="wtHeroTitle"><div class="wt-hero-glow" aria-hidden="true"></div><div class="wt-wrap wt-hero-grid"><div class="wt-hero-copy">'
    +'<p class="wt-eyebrow"><span class="wt-dot" aria-hidden="true"></span>Trusted by doctors worldwide</p>'
    +'<h1 id="wtHeroTitle">Every medical subscription. <span class="wt-gold">One easy checkout.</span></h1>'
    +'<p class="wt-lede">UpToDate, iMD, AMBOSS, MKSAP and more, activated in your name. Pay by card, crypto or the app you already use, and get your login by email.</p>'
    +'<form class="wt-search" role="search" onsubmit="return wtSearchSubmit(event)"><label class="wt-sr" for="wtSearch">Search subscriptions</label>'+wtIc('search','wt-search-ic')
    +'<input id="wtSearch" type="search" placeholder="Search 25+ tools…" autocomplete="off" oninput="wtFind(this.value,false)"><button class="wt-btn wt-btn-gold" type="submit">Search</button></form>'
    +(chips?'<div class="wt-qchips"><span>Popular:</span>'+chips+'</div>':'')
    +'<div class="wt-stats"><div><b>Minutes</b><span>iMD delivery</span></div><div><b>24–48 h</b><span>other tools</span></div>'
    +(pays?'<div><b>'+pays+'</b><span>ways to pay</span></div>':'')+'</div></div>'
    +'<div class="wt-art" aria-hidden="true">'+art('wt-art-1','uptodate','UpToDate')+art('wt-art-2','imd','iMD VIP')+art('wt-art-3','amboss','AMBOSS')
    +'<div class="wt-art-note">'+wtIc('mail')+'<div><b>Your login is ready</b><span>iMD VIP · just now</span></div></div></div></div></section>');
  const p1=document.getElementById('p1'); p1.parentNode.insertBefore(hero,p1);
}
function wtBuildHome(){
  const p1=document.getElementById('p1'); if(!p1||document.getElementById('webCatalog')) return;
  const sw=p1.querySelector('.search-wrap'), tabs=document.getElementById('tabs');
  p1.insertBefore(wtEl('<div id="webCatalog" class="wt-sec-head"><h2>Choose your tool</h2></div>'),sw||tabs);
  // "Other subscriptions" (owner, 6 Dec 2026): under the five cards, opens the Shop tab with everything else
  const tm=document.getElementById('tabsMore');
  (tm||tabs).after(wtEl('<div class="wt-other-wrap"><button type="button" id="wtOtherBtn" class="wt-btn wt-btn-line" onclick="wtGo(\'shop\')">Other subscriptions'+wtIc('chev')+'</button></div>'));
  // the banner (MKSAP …) after the catalogue, then the trust strip, How it works and the FAQ
  const ad=document.getElementById('adBannerWrap'), res=document.getElementById('searchResults');
  if(ad&&res) res.after(ad);
  // each category's page gets a head: logo, name, what it is, official, delivery time, guarantee
  wtCats().forEach(c=>{
    const sec=document.getElementById('cat-'+c.id); if(!sec||sec.querySelector('.wt-prod-head')) return;
    const info=WT_CAT[c.id]||{t:c.name,d:''}, logo=LOGOS[c.id];
    const fast=c.id==='imd';
    const desc=c.id==='other'?'One-year subscriptions to '+wtOtherDesc(c).replace(/\.$/,'')+'.':info.d;
    sec.insertBefore(wtEl('<div class="wt-prod-head">'+(logo?'<span class="wt-prod-logo"><img src="'+wtEsc(logo)+'" alt="" width="60" height="60"></span>'
      :'<span class="wt-prod-logo wt-cat-logo-ic">'+wtIc(c.id==='panel'?'list':'books')+'</span>')
      +'<div class="wt-prod-title"><h2>'+wtEsc(info.t)+'</h2>'+(desc?'<p>'+wtEsc(desc)+'</p>':'')
      +'<ul class="wt-prod-meta"><li>'+wtIc('shield')+'Official account</li><li>'+wtIc('clock')+(fast?'Delivered within minutes':(c.id==='panel'?'iMD in minutes · others in 24–48 h':'Delivered within 24–48 hours'))+'</li>'
      +'<li>'+wtIc('check')+'Guaranteed for the full duration</li></ul></div></div>'),sec.firstChild);
  });
  wtCats().forEach(c=>{   // a group label that only repeats the category's name (Uptodate) under its head
    const sl=document.querySelector('#cat-'+c.id+' > .sl');
    if(sl&&sl.textContent.trim().toLowerCase()===String(c.name||'').toLowerCase()) sl.classList.add('wt-sl-dup');
  });
  const pays=wtPays();
  const chip=x=>'<li class="wt-pchip">'+(x[1]?'<img src="'+wtEsc(x[1])+'" alt="" width="40" height="20" loading="lazy">':'')+wtEsc(x[0])+'</li>';
  p1.appendChild(wtEl('<section id="webPays" class="wt-trust" aria-label="Ways to pay and guarantees">'
    +(pays.length?'<div class="wt-trust-pays"><span class="wt-trust-label">Pay with</span><ul class="wt-pchips">'+pays.map(chip).join('')+'</ul></div>':'')
    +'<ul class="wt-trust-points"><li>'+wtIc('clock')+'<span><b>Fast delivery</b>iMD in minutes · others in 24–48 h</span></li>'
    +'<li>'+wtIc('shield')+'<span><b>Full-duration guarantee</b>for the whole of your subscription</span></li>'
    +'<li>'+wtIc('chat')+'<span><b>Real people</b>support on WhatsApp &amp; Telegram</span></li></ul></section>'));
  const steps=[['grid','Pick your subscription','Choose the tool and plan that fits you, then add it to your cart.'],
    ['card','Pay your way',(pays.length?wtPayWords().replace(/^./,c=>c.toUpperCase())+'. ':'')+'Upload the receipt in one tap.'],
    ['mail','Get your login by email','iMD within minutes, other subscriptions within 24–48 hours. It also stays in My Orders.']];
  p1.appendChild(wtEl('<section id="webHow" class="wt-sec" aria-labelledby="webHowTitle"><div class="wt-sec-head"><h2 id="webHowTitle">How it works</h2></div><ol class="wt-steps">'
    +steps.map((s,i)=>'<li class="wt-step"><span class="wt-step-n" aria-hidden="true">'+(i+1)+'</span><span class="wt-step-ic">'+wtIc(s[0])+'</span><h3>'+s[1]+'</h3><p>'+wtEsc(s[2])+'</p></li>').join('')
    +'</ol></section>'));
  p1.appendChild(wtEl('<section id="webFaq" class="wt-sec wt-faq" aria-labelledby="webFaqTitle"><div class="wt-faq-side"><h2 id="webFaqTitle">Questions, answered</h2>'
    +'<p>Can’t find what you need? Our team replies on WhatsApp and Telegram.</p><div class="wt-contact">'+wtContactLinks()+'</div></div>'
    +'<div class="wt-faq-list">'+wtFaqHtml('wtf')+'</div></section>'));
}
// ── the Shop tab (owner, 6 Dec 2026): everything the website sells, in one list. First the popular ones (iMD, UpToDate,
// AMBOSS open their plans; MKSAP and BoardVitals are added right there), then the rest of "More subscriptions" in their
// own order (no heading), then "All subscriptions" A–Z with a letter bar. A product is listed once: whatever is above
// is left out of the A–Z part. Rows are the Mini App's own (makeRow / makePanelRow / makeGroupRow), so each opens or
// adds exactly as before; items the website does not sell are not in CATALOG, so they are not here.
function wtCatIds(c){
  const ids=[];
  (c.groups||[]).forEach(g=>g.items.forEach(i=>ids.push(i.id)));
  (c.single||[]).forEach(i=>ids.push(i.id));
  (c.panel||[]).forEach(p=>p.variants.forEach(v=>ids.push(v.id)));
  return ids;
}
const wtNorm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
function wtPopRow(id){
  const info=WT_CAT[id]||{t:id,d:''}, logo=LOGOS[id];
  const b=document.createElement('button'); b.type='button'; b.className='solo wt-pop'; b.dataset.wtPop=id;
  b.innerHTML=(logo?'<img class="wt-pop-logo" src="'+wtEsc(logo)+'" alt="" width="40" height="40">':'<span class="wt-pop-logo wt-cat-logo-ic">'+wtIc('books')+'</span>')
    +'<span class="ri"><span class="rn">'+wtEsc(info.t)+'</span><span class="rs">'+wtEsc(info.d)+'</span></span>'
    +'<span class="wt-pop-from" data-wt-from="'+id+'"></span>'+wtIc('chev','wt-pop-chev');
  b.onclick=()=>wtPickCat(id);
  return b;
}
function wtBuildShop(){
  const p1=document.getElementById('p1'); if(!p1||document.getElementById('pShop')) return;
  const page=wtEl('<div class="page" id="pShop"><div class="wt-sec-head"><h2>Shop</h2></div>'
    +'<div class="wt-shop-search" role="search"><label class="wt-sr" for="wtShopSearch">Search subscriptions</label>'+wtIc('search','wt-search-ic')
    +'<input id="wtShopSearch" type="search" placeholder="Search subscriptions…" autocomplete="off" oninput="wtFind(this.value,false)"></div>'
    +'<div id="wtShopList"></div></div>');
  const list=page.querySelector('#wtShopList'), above=new Set(), names=new Set();
  const take=ids=>ids.forEach(id=>{ above.add(id); if(IMAP[id]) names.add(wtNorm(IMAP[id].title)); });
  // 1. popular
  const pop=document.createElement('div'); pop.className='wt-shop-pop';
  ['imd','uptodate','amboss'].forEach(id=>{ const c=CATALOG.find(x=>x.id===id); if(!c||!webFromItem(c)) return; take(wtCatIds(c)); pop.appendChild(wtPopRow(id)); });
  const other=(CATALOG.find(c=>c.id==='other')||{}).single||[];
  WT_EXTRA.forEach(e=>{ const src=other.find(i=>i.id===e.item); if(!src||!IMAP[e.item]) return; take([src.id]); pop.appendChild(makeRow({...src,sub:'1 Year'},true)); });
  list.appendChild(pop);
  // 2. the rest of "More subscriptions", in their own order and without a heading
  const more=document.createElement('div'); more.className='wt-shop-more';
  other.filter(i=>!above.has(i.id)&&IMAP[i.id]).forEach(i=>{ take([i.id]); more.appendChild(makeRow({...i,sub:'1 Year'},true)); });
  list.appendChild(more);
  // 3. all subscriptions, A–Z, minus what is listed above
  const panel=(CATALOG.find(c=>c.id==='panel')||{}).panel||[];
  const keep=p=>!p.variants.some(v=>above.has(v.id))&&!names.has(wtNorm(p.title));
  const seen=new Set(), entries=[];
  panel.filter(keep).forEach(p=>{
    if(p.group){ if(seen.has(p.group.key)) return; seen.add(p.group.key); entries.push({sort:groupTitle(p.group), g:p.group}); }
    else entries.push({sort:p.title, p});
  });
  entries.sort((a,b)=>a.sort.localeCompare(b.sort));
  const az=document.createElement('section'); az.className='wt-az'; az.id='wtAz'; az.setAttribute('aria-label','Subscriptions A to Z');
  const bar=document.createElement('nav'); bar.className='wt-az-bar'; bar.setAttribute('aria-label','Jump to a letter'); az.appendChild(bar);
  const letters=[];
  entries.forEach(e=>{
    const L=azLetter(e.sort);
    if(letters[letters.length-1]!==L){ letters.push(L); const hd=document.createElement('div'); hd.className='az-head'; hd.id='wtaz-'+(L==='#'?'num':L); hd.textContent=L; az.appendChild(hd); }
    az.appendChild(e.g?makeGroupRow(e.g,panel.filter(x=>x.group&&x.group.key===e.g.key&&keep(x))):panelNode(e.p));
  });
  bar.innerHTML=letters.map(L=>'<button type="button" data-l="'+L+'" aria-label="Jump to '+(L==='#'?'numbers':L)+'">'+L+'</button>').join('');
  bar.addEventListener('click',e=>{ const b=e.target.closest('button'); if(b) wtAzJump(b.dataset.l); });
  if(letters.length) list.appendChild(az);
  p1.after(page);
  window.addEventListener('scroll',wtAzSpy,{passive:true});
  window.addEventListener('resize',wtShopStick);
  wtShopStick();
}
function wtShopStick(){ const h=document.querySelector('.hdr'), p=document.getElementById('pShop'); if(h&&p) p.style.setProperty('--wt-hdr',h.offsetHeight+'px'); }
function wtAzOffset(){ const h=document.querySelector('.hdr'), b=document.querySelector('.wt-az-bar'); return (h?h.offsetHeight:0)+(b?b.offsetHeight:0)+8; }
function wtAzJump(L){
  const hd=document.getElementById('wtaz-'+(L==='#'?'num':L)); if(!hd) return;
  const smooth=!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches);
  window.scrollTo({top:Math.max(0,hd.getBoundingClientRect().top+window.scrollY-wtAzOffset()),behavior:smooth?'smooth':'auto'});
  wtAzMark(L);
}
function wtAzMark(L){
  const bar=document.querySelector('.wt-az-bar'); if(!bar) return;
  bar.querySelectorAll('button').forEach(b=>{ const on=b.dataset.l===L; b.classList.toggle('on',on); if(on){ b.setAttribute('aria-current','true'); if(bar.scrollWidth>bar.clientWidth) bar.scrollLeft=b.offsetLeft-(bar.clientWidth-b.offsetWidth)/2; } else b.removeAttribute('aria-current'); });
}
let wtAzTick=0;
function wtAzSpy(){
  if(wtAzTick||!document.getElementById('pShop')||!document.getElementById('pShop').classList.contains('on')) return;
  wtAzTick=requestAnimationFrame(()=>{
    wtAzTick=0; const lim=wtAzOffset()+6; let cur='';
    document.querySelectorAll('.wt-az .az-head').forEach(h=>{ if(h.getBoundingClientRect().top<=lim) cur=h.textContent; });
    wtAzMark(cur);
  });
}
// the search results live on whichever page is showing: the Shop tab or the home page
function wtPlaceResults(){
  const res=document.getElementById('searchResults'), sh=document.getElementById('pShop'), cs=document.getElementById('catSec'); if(!res||!sh||!cs) return;
  if(sh.classList.contains('on')){ if(res.parentNode!==sh) sh.appendChild(res); }
  else if(res.previousElementSibling!==cs) cs.after(res);
}
function wtBuildFooter(){
  if(document.getElementById('webFoot')) return;
  const col=(t,links)=>'<nav class="wt-foot-col" aria-label="'+t+'"><b>'+t+'</b>'+links.map(l=>'<button type="button" onclick="'+l[1]+'">'+l[0]+'</button>').join('')+'</nav>';
  const shop=[['UpToDate',"wtPickCat('uptodate')"],['iMD',"wtPickCat('imd')"],['AMBOSS',"wtPickCat('amboss')"],['MKSAP',"wtPickCat('mksap')"],['BoardVitals',"wtPickCat('boardvitals')"],['Other subscriptions',"wtGo('shop')"]]
    .filter(l=>!/^wtPickCat/.test(l[1])||document.querySelector('.tab[data-catid="'+/'(\w+)'/.exec(l[1])[1]+'"]'));
  const acct=[['My orders',"wtGo('orders')"],['My subscriptions',"wtGo('subs')"]].concat(WEB_SESSION&&webVerified()?[['Messages',"wtGo('inbox')"]]:[])
    .concat([[WEB_SESSION?'My account':'Log in',"wtGo('account')"]]);
  const help=[['How it works',"wtGo('how')"],['Payment methods',"wtGo('pay')"],['FAQ',"wtGo('faq')"],['Contact support',"wtGo('help')"]];
  const f=wtEl('<footer id="webFoot" class="wt-foot"><div class="wt-wrap wt-foot-grid"><div class="wt-foot-brand"><a class="wt-brand" href="/" onclick="event.preventDefault();wtGo(\'home\')">'+wtMark()
    +'<span class="wt-brand-name">Medic<b>Accounts</b></span></a><p>Official medical study subscriptions for doctors and students worldwide.</p><div class="wt-contact">'+wtContactLinks()+'</div></div>'
    +col('Shop',shop)+col('Account',acct)+col('Help',help)+'</div>'
    +'<div class="wt-wrap wt-foot-bottom"><span>© '+new Date().getFullYear()+' Medic Accounts</span><span>Product names belong to their owners.</span></div></footer>');
  const tb=document.getElementById('tabbar'); document.body.insertBefore(f,tb||null);
}
function wtBuildBottomBar(){
  if(document.querySelector('.wt-bb')) return;
  const it=(k,ic,t,extra)=>'<button type="button" class="wt-bb-i'+(k==='cart'?' wt-bb-cart':'')+'" data-wt="'+k+'" onclick="wtGo(\''+k+'\')"><span class="wt-bb-ic">'+wtIc(ic)+(extra||'')+'</span><span>'+t+'</span></button>';
  const bar=wtEl('<nav class="wt-bb" aria-label="Quick navigation">'+it('home','home','Home')+it('shop','grid','Shop')
    +it('cart','cart','Cart','<span class="wt-badge" id="wtBbCount" hidden>0</span>')+it('orders','box','Orders')+it('help','help','Help')+'</nav>');
  const tb=document.getElementById('tabbar'); document.body.insertBefore(bar,tb||null);
}
// My orders / My subscriptions / Messages / Support, on top of the account pages
function wtBuildAccountTabs(){
  const mk=cur=>{
    const tabs=[['pending','My orders',"wtGo('orders')"],['subs','My subscriptions',"wtGo('subs')"]];
    if(WEB_SESSION&&webVerified()) tabs.push(['inbox','Messages',"wtGo('inbox')"]);
    tabs.push(['contact','Support',"wtGo('help')"]);
    const who=WEB_SESSION&&WEB_SESSION.email?'<span class="wt-hello">Signed in as <b class="wt-me"></b></span>':'';
    const title=cur==='contact'?'Help & support':'My account';
    return '<div class="wt-acct"><div class="wt-acct-head"><h2>'+title+'</h2>'+who+'</div><div class="wt-tabs" role="tablist" aria-label="Account">'
      +tabs.map(t=>'<button type="button" role="tab" aria-selected="'+(t[0]===cur)+'" onclick="'+t[2]+'">'+t[1]+(t[0]==='inbox'?'<span class="wt-tcount" hidden></span>':'')+'</button>').join('')+'</div></div>';
  };
  [['pPending','pending'],['pSubs','subs'],['pContact','contact']].forEach(([pid,cur])=>{
    const p=document.getElementById(pid); if(!p||p.querySelector('.wt-acct')) return;
    const el=wtEl(mk(cur)); p.insertBefore(el,p.firstChild);
    const me=el.querySelector('.wt-me'); if(me) me.textContent=WEB_SESSION.email;
  });
  const pc=document.getElementById('pContact');
  if(pc&&!pc.querySelector('.wt-faq-list')) pc.appendChild(wtEl('<section class="wt-help-faq" aria-labelledby="wthFaq"><h3 id="wthFaq" class="wt-h3">Questions, answered</h3><div class="wt-faq-list">'+wtFaqHtml('wth')+'</div></section>'));
}
// Cart → Details → Payment → Done
function wtProgress(step){
  const s=['Cart','Details','Payment','Done'];
  return '<ol class="wt-prog" aria-label="Checkout progress">'+s.map((t,i)=>{
    const n=i+1, st=n<step?'done':(n===step?'now':'');
    return '<li class="wt-ps '+st+'"'+(st==='now'?' aria-current="step"':'')+'><span class="wt-ps-dot">'+(st==='done'?wtIc('check'):n)+'</span><span class="wt-ps-t">'+t+'</span></li>';
  }).join('')+'</ol>';
}
function wtBuildCheckout(){
  const bt=document.querySelector('#basketOverlay .sheet-title');
  if(bt&&!document.querySelector('#basketOverlay .wt-prog')){ bt.textContent='Your cart'; bt.after(wtEl(wtProgress(1))); }
  [['p2',2],['p3',3]].forEach(([pid,n])=>{
    const p=document.getElementById(pid); if(!p||p.querySelector('.wt-prog')) return;
    p.insertBefore(wtEl('<div class="wt-co-head"><h2 class="wt-co-title">Checkout</h2>'+wtProgress(n)+'</div>'),p.firstChild);
  });
  const pt=document.getElementById('webPayTitle'), pb=document.getElementById('webPayBody');
  if(pt&&pb&&!document.querySelector('#webPayOverlay .wt-prog')){
    const holder=wtEl('<div class="wt-pay-prog">'+wtProgress(3)+'</div>'); pt.after(holder);
    new MutationObserver(()=>{ const done=/Receipt received/.test(pb.textContent||''); holder.innerHTML=wtProgress(done?4:3); }).observe(pb,{childList:true});
  }
}
// My Orders: a logo, a status chip and the login card, on top of webRenderPending's own markup
const WT_CHIP={delivered:['ok','Delivered'],awaiting_payment:['pay','Awaiting payment'],awaiting_receipt:['pay','Awaiting payment'],
  awaiting_confirmation:['run','Checking payment'],paid:['run','Being prepared'],cancelled:['off','Cancelled'],rejected:['need','Not accepted']};
function wtOrderLogo(o){
  const s=(o.items||[]).join(' ');
  const id=/uptodate/i.test(s)?'uptodate':/\bimd\b/i.test(s)?'imd':/amboss/i.test(s)?'amboss':'';
  return id&&LOGOS[id]?'<span class="wt-o-logo"><img src="'+wtEsc(LOGOS[id])+'" alt="" width="44" height="44"></span>':'<span class="wt-o-logo wt-cat-logo-ic">'+wtIc('books')+'</span>';
}
function wtDecorateOrders(){
  const el=document.getElementById('pendingContent'); if(!el||typeof webOrders==='undefined') return;
  el.querySelectorAll('.web-order').forEach((card,k)=>{
    const o=webOrders[k]; if(!o||card.dataset.wt) return; card.dataset.wt='1';
    const need=(typeof webNeed!=='undefined'?webNeed:[]).some(n=>n.order_id===o.order_id);
    let ch=WT_CHIP[o.status]||['run',o.status_text||''];
    if(need&&o.status!=='delivered'&&o.status!=='cancelled') ch=['need','Details needed'];
    const head=card.firstElementChild;
    if(head){
      head.classList.add('wt-o-row');
      const date=o.created_at?String(o.created_at).slice(0,10):'';
      head.innerHTML=wtOrderLogo(o)+'<span class="wt-o-main"><b class="wt-o-items"></b><span>Order #'+(+o.order_id)+(date?' · '+wtEsc(date):'')+' · $'+(+o.total).toFixed(2)+'</span></span>'
        +'<span class="wt-chip wt-chip-'+ch[0]+'"><span class="wt-chip-dot" aria-hidden="true"></span>'+wtEsc(ch[1])+'</span>';
      head.querySelector('.wt-o-items').textContent=(o.items||[]).join(', ');
      const dup=card.querySelector('.wo-items'); if(dup) dup.remove();
    }
    if(o.status==='paid'||o.status==='awaiting_confirmation'){
      const st=card.querySelector('[data-st]');
      if(st&&!card.querySelector('.wt-o-note')) st.after(wtEl('<div class="wt-o-note">'+wtIc('clock')+'iMD is delivered within minutes, other subscriptions within 24–48 hours.</div>'));
    }
    card.querySelectorAll('.wo-del').forEach(d=>{
      d.classList.add('wt-login');
      const n=d.firstElementChild; if(n&&!d.querySelector('.wt-login-ok')) n.insertAdjacentHTML('beforebegin','<div class="wt-login-ok">'+wtIc('check')+'<b>Your login is ready</b></div>');
    });
  });
}
function wtSyncNav(){
  const on=id=>{ const p=document.getElementById(id); return !!(p&&p.classList.contains('on')); };
  const cur=on('p1')?'home':on('pShop')?'shop':(on('pPending')||on('pSubs'))?'orders':on('pContact')?'help':'';
  document.querySelectorAll('.wt-bb-i').forEach(b=>{ const c=b.dataset.wt===cur; b.classList.toggle('wt-cur',c); if(c) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current'); });
  const navCur=cur;
  document.querySelectorAll('.wt-nav button').forEach(b=>{ const c=b.dataset.wt===navCur; if(c) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current'); });
  document.body.classList.toggle('wt-home',on('p1'));
  document.body.classList.toggle('wt-shop',on('pShop'));
}
function wtSyncCount(){
  const n=typeof cartSize==='function'?cartSize():0, b=document.getElementById('wtBbCount');
  if(b){ b.textContent=n>99?'99+':String(n); b.hidden=!(n>0); }
  const cb=document.querySelector('.wt-bb-cart'); if(cb) cb.setAttribute('aria-label','Cart'+(n>0?', '+n+(n===1?' item':' items'):''));
}
function wtSyncUnread(){
  const n=typeof webUnread==='number'?webUnread:0;
  document.querySelectorAll('.wt-tcount').forEach(s=>{ s.textContent=n>99?'99+':String(n); s.hidden=!(n>0); });
}
function webThemeInit(){
  if(!WEB_MODE||document.getElementById('wtHero')) return;
  document.documentElement.classList.add('wt');
  // the home page keeps five cards; "More subscriptions" and "All subscriptions" live in the Shop tab
  document.querySelectorAll('#tabsMore .tab[data-catid="other"],#tabsMore .tab[data-catid="panel"]').forEach(t=>t.remove());
  wtBuildExtraCats();
  wtBuildHeader(); wtBuildHero(); wtBuildHome(); wtBuildShop();
  TAB_PAGES.shop='pShop'; TAB_TITLES.shop='Shop';
  // the checkout bar is shown on the home page and the Shop tab
  { const fc=document.getElementById('floatingCheckout'); if(fc) document.body.appendChild(fc); }
   wtBuildFooter(); wtBuildBottomBar(); wtBuildAccountTabs(); wtBuildCheckout();
  webPaintFromPrices();
  const fcb=document.querySelector('#floatingCheckout .btn'); if(fcb) fcb.innerHTML='Checkout '+wtIc('chev');
  const wc=document.getElementById('wcBtn'); if(wc&&!wc.querySelector('.wt-ask')) wc.insertAdjacentHTML('beforeend','<span class="wt-ask">Ask us</span>');
  // follow the shop's own functions (they keep doing the work)
  const wrap=(name,after)=>{ const f=window[name]; if(typeof f!=='function') return; window[name]=function(){ const r=f.apply(this,arguments); try{ after.apply(this,arguments); }catch(e){ console.error(e); } return r; }; };
  // "See plans" (owner, 2 Dec 2026): the website's category cards are tall, so the Mini App's scrollToCategories
  // (cards under the header) left the plans below all the cards. On the website a picked category scrolls to its plans.
  window.scrollToCategories=function(){
    document.body.classList.add('cat-picked');
    const sec=[...document.querySelectorAll('#p1 [id^="cat-"]')].find(el=>el.style.display==='block');
    const hdr=document.querySelector('.hdr');
    if(!sec){ window.scrollTo(0,0); return; }
    const y=sec.getBoundingClientRect().top+window.scrollY-(hdr?hdr.offsetHeight:0)-12;
    window.scrollTo(0,Math.max(0,y));
  };
  // AI through the Telegram bot and "Both of them" need Telegram: not sold on the website (WEB.hidden), so their
  // chips are left out instead of shown greyed (owner, 2 Dec 2026).
  try{ const hid=new Set((WEB&&WEB.hidden)||[]);
    for(let i=UP_AI.length-1;i>=0;i--) if(hid.has(UP_AI[i].id)) UP_AI.splice(i,1);
    if(upCfg.ai&&hid.has(upCfg.ai)) upCfg.ai='';
    drawUpConfigurator(); }catch(e){ console.error(e); }
  wrap('showPage',()=>{ wtSyncNav(); wtPlaceResults(); wtShopStick(); });
  // the "More subscriptions" / "All subscriptions" categories have no card any more: an ad or link to them opens the Shop tab
  { const sc=window.switchCat, sci=window.showCatalogItem, extra=WT_EXTRA.map(e=>e.id);
    if(typeof sc==='function') window.switchCat=function(id){
      if(id==='other'||id==='panel'){ switchTab('shop'); return; }
      extra.forEach(x=>{ const el=document.getElementById('cat-'+x); if(el) el.style.display='none'; });
      return sc.apply(this,arguments);
    };
    if(typeof sci==='function') window.showCatalogItem=function(catId,itemId){
      if(catId!=='other'&&catId!=='panel') return sci.apply(this,arguments);
      const row=document.querySelector('#pShop [data-item-id="'+itemId+'"]'); if(!row) return;
      setTimeout(()=>{ row.scrollIntoView({behavior:'smooth',block:'center'}); row.classList.add('ad-target'); setTimeout(()=>row.classList.remove('ad-target'),2200); },60);
    }; }
  wrap('syncBasket',wtSyncCount);
  wrap('webSetUnread',wtSyncUnread);
  wrap('performSearch',q=>{ const v=String(q||'').trim(); document.body.classList.toggle('wt-searching',!!v);
    ['wtSearch','wtShopSearch'].forEach(id=>{ const h=document.getElementById(id); if(h&&document.activeElement!==h&&h.value!==String(q||'')) h.value=String(q||''); });
    wtPlaceResults();   // the results of a search on the Shop tab show there; the category names "More/All subscriptions" are not shown
    document.querySelectorAll('#searchResults .sl').forEach(e=>{ if(/^(more|all) subscriptions$/i.test(e.textContent.trim())) e.style.display='none'; }); });
  const wr=window.webRenderPending;
  if(typeof wr==='function') window.webRenderPending=async function(){ const r=await wr.apply(this,arguments); try{ wtDecorateOrders(); }catch(e){ console.error(e); } return r; };
  wtSyncNav(); wtSyncCount(); wtSyncUnread();
  document.addEventListener('click',e=>{ const m=document.querySelector('.wt-mnav[open]'); if(m&&!m.contains(e.target)) m.open=false; });
}

