// 🌐 The website's design D "Bold & warm" (owner, 2 Dec 2026). Served only by the website (_web_page_html puts it in
// <head> with web_theme.css); the Telegram Mini App never loads it. index.html's webInit() calls webThemeInit() once the
// page is drawn. Everything here only adds or decorates: the shop's own functions (catalogue, basket, checkout, My
// Orders, login, chat) keep doing the work. Wording (owner, 7 Dec 2026): every subscription is delivered within 48 hours.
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
  upload:'<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/>',
  file:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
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
  inbox:'<path d="M4 5h16v11H9l-5 4z"/>',
  megaphone:'<path d="M3.5 10.5v3a1 1 0 0 0 1 1h2.5l6 4.5V5L7 9.5H4.5a1 1 0 0 0-1 1z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11"/>',
  copy:'<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>'
};
const WT_FILLED={
  // the official glyphs (owner, 6 Dec 2026), web_chat.js's WEB_WA_PATH / WEB_TG_PATH
  wa:'<path fill="currentColor" d="'+WEB_WA_PATH+'"/>',
  tg:'<path fill="currentColor" d="'+WEB_TG_PATH+'"/>'
};
function wtIc(n,cls){
  const c=' class="wt-ic'+(cls?' '+cls:'')+'" viewBox="0 0 24 24" aria-hidden="true" focusable="false"';
  return WT_FILLED[n]?'<svg'+c+'>'+WT_FILLED[n]+'</svg>'
    :'<svg'+c+' fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+(WT_PATHS[n]||'')+'</svg>';
}
function wtMark(){   // the logo (owner, 7 Dec 2026): a cross with a doctor cut out of it, stethoscope round the neck
  return '<svg class="wt-mark" viewBox="20 20 160 160" aria-hidden="true" focusable="false"><path d="M86 24H114Q134 24 134 44V56Q134 66 144 66H156Q176 66 176 86V114Q176 134 156 134H144Q134 134 134 144V156Q134 176 114 176H86Q66 176 66 156V144Q66 134 56 134H44Q24 134 24 114V86Q24 66 44 66H56Q66 66 66 56V44Q66 24 86 24Z" fill="currentColor"/><g transform="translate(100 100) scale(.8) translate(-100 -95.500)"><path d="M65 132V110C65 92 77 81 93 81H107C123 81 135 92 135 110V132A9 9 0 0 1 126 141H74A9 9 0 0 1 65 132Z" fill="#073b2f"/><g transform="translate(100 76) scale(0.8) translate(-100 -76)"><path d="M96 72C88 74 84 80 84 88V93M116 93V88C116 80 112 74 104 72" fill="none" stroke="#073b2f" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/><path d="M96 72C88 74 84 80 84 88V93M116 93V88C116 80 112 74 104 72M84 93V101M116 93V104" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><path d="M84 100C77 103 75 109 77.500 116M84 100C91 103 93 109 90.500 116" fill="none" stroke="currentColor" stroke-width="3.400" stroke-linecap="round"/><circle cx="78" cy="117.500" r="3.400" fill="currentColor"/><circle cx="90" cy="117.500" r="3.400" fill="currentColor"/><circle cx="116" cy="111" r="5.500" fill="none" stroke="currentColor" stroke-width="4.500"/></g><circle cx="100" cy="66.500" r="16.500" fill="#073b2f"/></g></svg>';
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
    if(/^mtk_credits_/.test(id)) return;   // Toolkit: "From" is the cheapest plan, not an extra-credits pack (owner, 14 Dec 2026)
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
  toolkit:{t:'Medical Toolkit',d:'Your AI study and clinical assistant: ask your books, flashcards, drug checks and calculators, in Telegram and on medicaltoolkit.app.',n:'plans'},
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
    const img=t.querySelector('img.tab-logo'), src=img?img.getAttribute('src'):(typeof LOGOS!=='undefined'&&LOGOS[id])||'';   // MKSAP/BoardVitals: LOGOS (7 Dec 2026)
    const logo=src?'<span class="wt-cat-logo"><img src="'+wtEsc(src)+'" alt="" width="44" height="44"></span>'
      :'<span class="wt-cat-logo wt-cat-logo-ic">'+wtIc(id==='panel'?'list':'books')+'</span>';
    const desc=id==='other'?wtOtherDesc(cat):info.d;
    t.dataset.wt='1';
    t.innerHTML=logo+'<span class="wt-cat-body"><span class="wt-cat-title">'+wtEsc(info.t)+'</span>'
      +(desc?'<span class="wt-cat-desc">'+wtEsc(desc)+'</span>':'')+'</span>'
      +'<span class="wt-cat-foot"><span class="w-from"></span><span class="wt-cat-count"></span></span>';
    t.setAttribute('aria-label',info.t);
    if(id==='imd'){   // the iMD reseller line on the iMD card (owner, 7 Dec 2026); plain text: the card is a button
      const bd=document.createElement('span'); bd.className='wt-cat-badge'; bd.innerHTML=wtIc('shield');
      const tx=document.createElement('span'); tx.textContent=WT_IMD_RESELLER; bd.appendChild(tx);
      t.querySelector('.wt-cat-body').appendChild(bd); }
  });
}
// "We are official resellers of iMD - licensed for the telegram id @imd_arabia" (owner, 7 Dec 2026): on the iMD card and
// under the trust strip; @imd_arabia links to WEB.telegram only when that is exactly t.me/imd_arabia.
const WT_IMD_RESELLER='Official iMD reseller — licensed for Telegram ID @imd_arabia';
function wtImdResellerLine(){
  const p=document.createElement('p'); p.className='wt-trust-imd'; p.id='wtImdReseller'; p.innerHTML=wtIc('shield');
  const sp=document.createElement('span'), tg=(typeof WEB!=='undefined'&&WEB&&WEB.telegram)||'';
  sp.appendChild(document.createTextNode('Official iMD reseller — licensed for Telegram ID '));
  if(/^https:\/\/t\.me\/imd_arabia\/?$/i.test(tg)){ const a=document.createElement('a'); a.href=tg; a.target='_blank'; a.rel='noopener'; a.textContent='@imd_arabia'; sp.appendChild(a); }
  else sp.appendChild(document.createTextNode('@imd_arabia'));
  p.appendChild(sp); return p;
}
function webPaintFromPrices(){
  wtDecorateTabs();
  document.querySelectorAll('#tabs .tab[data-catid],#tabsMore .tab[data-catid]').forEach(t=>{
    const cat=wtCat(t.dataset.catid); if(!cat) return;
    const best=webFromItem(cat), s=t.querySelector('.w-from'), c=t.querySelector('.wt-cat-count');
    const info=WT_CAT[t.dataset.catid]||{n:'plans'};
    if(s){ s.innerHTML=best?'From <b>'+webMoney(best.price)+'</b>':''; s.hidden=!best; }
    if(c) c.innerHTML=best?'See plans'+wtIc('chev'):'';   // the same on every card (web audit C)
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
  if(where==='orders'){ wtSubsTab='pending'; switchTab('pending'); return; }   // My subscriptions (owner, 6 Dec 2026)
  if(where==='subs'){ wtSubsTab='delivered'; switchTab('pending'); return; }
  if(where==='help'){ switchTab('contact'); return; }
  if(where==='cart'){ openBasket(); return; }
  if(where==='account'){ webOpenAuth(WEB_SESSION?'account':'login'); return; }
  if(where==='inbox'){ webOpenInbox(); return; }
  const onHome=document.getElementById('p1').classList.contains('on');
  if(!onHome) switchTab('catalog');
  if(where==='home'){ wtProductLeave(); window.scrollTo(0,0); return; }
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
  [['Revolut',LOGOS.revolut],['Ria',LOGOS.ria],['Paysend',LOGOS.paysend],['TapTap Send',LOGOS.taptap],['Remitly',LOGOS.remitly||'img/pay-remitly.jpg']]
    .forEach(x=>{ if(M.has(x[0])) pays.push(x); });   // Remitly (owner, 6 Dec 2026)
  // "Local transfer in all countries" (owner's words, 6 Dec 2026): the listed countries, and any other one by asking us
  if(Object.keys(typeof FLAGS==='object'?FLAGS:{}).some(c=>M.has(c))) pays.push(['Local transfer in all countries','','local']);
  return pays;
}
// how many international ways to pay (everything but local transfers): card, crypto, Revolut, Ria, Paysend, TapTap Send,
// Remitly = 7; the hero says "7+ international payment methods in addition to local payment methods" (owner, 6 Dec 2026)
function wtIntlCount(){ return wtPays().filter(p=>p[2]!=='local').length; }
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
  ['How fast will I receive my login?','Within 48 hours of your payment being confirmed. We email you, and the login is under My subscriptions on the website.'],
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
  const nav=[['shop','Shop'],['how','How it works'],['orders','My subscriptions'],['help','Help']]   // owner, 6 Dec 2026
    .map(x=>'<button type="button" data-wt="'+x[0]+'" onclick="wtGo(\''+x[0]+'\')">'+x[1]+'</button>').join('');
  top.insertBefore(wtEl('<a class="wt-brand" href="/" aria-label="Medic Accounts, home" onclick="event.preventDefault();wtGo(\'home\')">'+wtMark()
    +'<span class="wt-brand-name">Medic<b>Accounts</b></span></a>'),top.firstChild);
  top.insertBefore(wtEl('<nav class="wt-nav" aria-label="Main">'+nav+'</nav>'),top.querySelector('.hdr-icons'));
  const icons=top.querySelector('.hdr-icons');
  const acc=document.getElementById('webAccBtn');
  if(acc){ const lbl=WEB_SESSION?'Account':'Log in'; acc.innerHTML=wtIc('user')+'<span>'+lbl+'</span>'; acc.setAttribute('aria-label',WEB_SESSION?'My account':'Log in'); acc.classList.add('wt-acc'); }
  // the speech bubble opens Announcements and Messages, two tabs, with one red dot when either has something unread
  // (owner, 6 Dec 2026)
  const inbox=document.getElementById('webInboxBtn');
  if(inbox){ const b=inbox.querySelector('.ico-badge'); inbox.innerHTML=wtIc('inbox'); if(b){ b.textContent=''; b.classList.add('wt-dotonly'); inbox.appendChild(b); }
    inbox.setAttribute('aria-label','Announcements and messages'); inbox.title='Announcements and messages'; inbox.onclick=()=>wtOpenMsgs(); }
  const cartBtn=icons&&icons.querySelector('.ico-btn.acc');
  if(cartBtn){ const b=cartBtn.querySelector('.ico-badge'); cartBtn.innerHTML=wtIc('cart'); if(b) cartBtn.appendChild(b); cartBtn.setAttribute('aria-label','Cart'); cartBtn.classList.add('wt-cart'); }
  if(icons) icons.appendChild(wtEl('<details class="wt-mnav"><summary aria-label="Menu">'+wtIc('menu')+'</summary><div class="wt-mnav-panel">'+nav
    +'<button type="button" onclick="wtGo(\'account\')">'+(WEB_SESSION?'My account':'Log in')+'</button></div></details>'));
}
function wtBuildHero(){
  if(document.getElementById('wtHero')) return;
  const intl=wtIntlCount();
  const chips=[['UpToDate',"wtPickCat('uptodate')"],['AMBOSS',"wtPickCat('amboss')"],['MKSAP 20',"wtPickCat('mksap')"],['iMD',"wtPickCat('imd')"],['BoardVitals',"wtPickCat('boardvitals')"]]
    .filter(c=>!!document.querySelector('.tab[data-catid="'+/'(\w+)'/.exec(c[1])[1]+'"]'))
    .map(c=>'<button type="button" class="wt-qchip" onclick="'+c[1]+'">'+c[0]+'</button>').join('');
  const art=(cls,id,name)=>'<div class="wt-art-card '+cls+'"><img src="'+wtEsc(LOGOS[id]||'')+'" alt="" width="48" height="48"><div><b>'+name+'</b><span data-wt-from="'+id+'"></span></div></div>';
  const hero=wtEl('<section id="wtHero" class="wt-hero" aria-labelledby="wtHeroTitle"><div class="wt-hero-glow" aria-hidden="true"></div><div class="wt-wrap wt-hero-grid"><div class="wt-hero-copy">'
    +'<p class="wt-eyebrow"><span class="wt-dot" aria-hidden="true"></span>Trusted by doctors worldwide</p>'
    +'<h1 id="wtHeroTitle">Every medical subscription. <span class="wt-gold">One easy checkout.</span></h1>'
    +'<p class="wt-lede">UpToDate, iMD, AMBOSS, MKSAP and more, activated in your name. Pay by card, crypto or the app you already use, and get your login by email.</p>'
    +'<form class="wt-search" role="search" onsubmit="return wtSearchSubmit(event)"><label class="wt-sr" for="wtSearch">Search subscriptions</label>'+wtIc('search','wt-search-ic')
    +'<input id="wtSearch" type="search" placeholder="Search subscriptions" autocomplete="off" oninput="wtFind(this.value,false)"><button class="wt-btn wt-btn-gold" type="submit">Search</button></form>'
    +(chips?'<div class="wt-qchips"><span>Popular:</span>'+chips+'</div>':'')
    +'<div class="wt-stats"><div><b>48 h</b><span>delivery</span></div><div><b>Full-duration</b><span>guarantee</span></div></div>'
    +(intl?'<p class="wt-paybar">'+wtIc('card')+'<span><b>'+intl+'+ international payment methods</b> in addition to local payment methods</span></p>':'')+'</div>'
    +'<div class="wt-art" aria-hidden="true">'+art('wt-art-1','uptodate','UpToDate')+art('wt-art-2','imd','iMD VIP')+art('wt-art-3','amboss','AMBOSS')
    +'<div class="wt-art-note">'+wtIc('mail')+'<div><b>Your login is ready</b><span>iMD VIP · just now</span></div></div></div></div></section>');
  const p1=document.getElementById('p1'); p1.parentNode.insertBefore(hero,p1);
  wtBuildAd();
}
// The banner (owner, 6 Dec 2026): first on the home page, at the top of the hero, as a card: the picture whole (no text
// on it) with a light gradient, then the title and a small "Order now" / "See plans" button; the Mini App's own slides,
// swipe and auto-advance (index.html buildAdBanner) keep working, only redrawn here. The Mini App's banner is unchanged.
function wtBuildAd(){
  const hero=document.getElementById('wtHero'), wrap=document.getElementById('adBannerWrap'), track=document.getElementById('adBanner');
  if(!hero||!wrap||!track||wrap.closest('#wtHero')) return;
  const top=wtEl('<div class="wt-wrap wt-ad-top"></div>'); top.appendChild(wrap); hero.insertBefore(top,hero.querySelector('.wt-hero-grid'));
  wrap.classList.add('wt-ad'); wrap.setAttribute('role','region'); wrap.setAttribute('aria-label','What’s new');
  const ads=typeof ADS!=='undefined'?ADS:[];
  [...track.children].forEach((sl,i)=>{
    const ad=ads[i]; if(!ad||ad.promo||!ad.img||sl.dataset.wt) return;
    const cta=ad.goToItem?'Order now':(ad.goToCategory?'See plans':'Learn more');
    sl.dataset.wt='1'; sl.classList.add('wt-ad-slide'); sl.textContent='';
    const fig=document.createElement('span'); fig.className='wt-ad-img';
    const im=document.createElement('img'); im.src=ad.img; im.alt=''; im.width=900; im.height=391; im.decoding='async'; if(i) im.loading='lazy';
    fig.appendChild(im); sl.appendChild(fig);
    const body=document.createElement('span'); body.className='wt-ad-body';
    const t=document.createElement('span'); t.className='wt-ad-title'; t.textContent=String(ad.title||''); body.appendChild(t);
    const c=document.createElement('span'); c.className='wt-ad-cta'; c.textContent=cta; c.insertAdjacentHTML('beforeend',wtIc('chev')); body.appendChild(c);
    sl.appendChild(body); sl.setAttribute('aria-label',String(ad.title||'')+'. '+cta);
  });
}
function wtBuildHome(){
  const p1=document.getElementById('p1'); if(!p1||document.getElementById('webCatalog')) return;
  const sw=p1.querySelector('.search-wrap'), tabs=document.getElementById('tabs');
  p1.insertBefore(wtEl('<div id="webCatalog" class="wt-sec-head"><h2>Choose your tool</h2></div>'),sw||tabs);
  // "Other subscriptions" (owner, 6 Dec 2026): under the five cards, opens the Shop tab with everything else
  const tm=document.getElementById('tabsMore');
  (tm||tabs).after(wtEl('<div class="wt-other-wrap"><button type="button" id="wtOtherBtn" class="wt-btn wt-btn-line" onclick="wtGo(\'shop\')">Other subscriptions'+wtIc('chev')+'</button></div>'));
  // the banner is at the top of the hero (wtBuildAd, 6 Dec 2026); after the catalogue: the trust strip, How it works, the FAQ
  // each category's page gets a head: logo, name, what it is, official, delivery time, guarantee
  wtCats().forEach(c=>{
    const sec=document.getElementById('cat-'+c.id); if(!sec||sec.querySelector('.wt-prod-head')) return;
    const info=WT_CAT[c.id]||{t:c.name,d:''}, logo=LOGOS[c.id];
    const desc=c.id==='other'?'One-year subscriptions to '+wtOtherDesc(c).replace(/\.$/,'')+'.':info.d;
    sec.insertBefore(wtEl('<div class="wt-prod-head">'+(logo?'<span class="wt-prod-logo"><img src="'+wtEsc(logo)+'" alt="" width="60" height="60"></span>'
      :'<span class="wt-prod-logo wt-cat-logo-ic">'+wtIc(c.id==='panel'?'list':'books')+'</span>')
      +'<div class="wt-prod-title"><h2>'+wtEsc(info.t)+'</h2>'+(desc?'<p>'+wtEsc(desc)+'</p>':'')
      +'<ul class="wt-prod-meta"><li>'+wtIc('shield')+'Official account</li><li>'+wtIc('clock')+(c.id==='toolkit'?'Delivered instantly once your payment is confirmed':'Delivered within 48 hours')+'</li>'
      +'<li>'+wtIc('check')+'Guaranteed for the full duration</li></ul></div></div>'),sec.firstChild);
  });
  wtCats().forEach(c=>{   // a group label that only repeats the category's name (Uptodate) under its head
    const sl=document.querySelector('#cat-'+c.id+' > .sl');
    if(sl&&sl.textContent.trim().toLowerCase()===String(c.name||'').toLowerCase()) sl.classList.add('wt-sl-dup');
  });
  const pays=wtPays();
  const chip=x=>'<li class="wt-pchip'+(x[2]==='local'?' wt-pchip-local':'')+'">'+(x[1]?'<img src="'+wtEsc(x[1])+'" alt="" width="40" height="20" loading="lazy">':'')+wtEsc(x[0])+'</li>';
  p1.appendChild(wtEl('<section id="webPays" class="wt-trust" aria-label="Ways to pay and guarantees">'
    +(pays.length?'<div class="wt-trust-pays"><span class="wt-trust-label">Pay with</span><ul class="wt-pchips">'+pays.map(chip).join('')+'</ul></div>':'')
    +'<ul class="wt-trust-points"><li>'+wtIc('clock')+'<span><b>Fast delivery</b>Delivered within 48 hours</span></li>'
    +'<li>'+wtIc('shield')+'<span><b>Full-duration guarantee</b>for the whole of your subscription</span></li>'
    +'<li>'+wtIc('chat')+'<span><b>Real people</b>support on WhatsApp &amp; Telegram</span></li></ul></section>'));
  document.getElementById('webPays').appendChild(wtImdResellerLine());
  const steps=[['grid','Pick your subscription','Choose the tool and plan that fits you, then add it to your cart.'],
    ['card','Pay your way',(pays.length?wtPayWords().replace(/^./,c=>c.toUpperCase())+'. ':'')+'Upload the receipt in one tap.'],
    ['mail','Get your login by email','Delivered within 48 hours. It is under My subscriptions.']];
  p1.appendChild(wtEl('<section id="webHow" class="wt-sec" aria-labelledby="webHowTitle"><div class="wt-sec-head"><h2 id="webHowTitle">How it works</h2></div><ol class="wt-steps">'
    +steps.map((s,i)=>'<li class="wt-step"><span class="wt-step-n" aria-hidden="true">'+(i+1)+'</span><span class="wt-step-ic">'+wtIc(s[0])+'</span><h3>'+s[1]+'</h3><p>'+wtEsc(s[2])+'</p></li>').join('')
    +'</ol></section>'));
  p1.appendChild(wtEl('<section id="webFaq" class="wt-sec wt-faq" aria-labelledby="webFaqTitle"><div class="wt-faq-side"><h2 id="webFaqTitle">Questions, answered</h2>'
    +'<p>Can’t find what you need? Our team replies on WhatsApp and Telegram.</p><div class="wt-contact">'+wtContactLinks()+'</div></div>'
    +'<div class="wt-faq-list">'+wtFaqHtml('wtf')+'</div></section>'));
}
// ── the Medical Toolkit page (owner, 14 Dec 2026): the Toolkit card opens a page of its own: what it is, every feature
// with a screenshot of the real app (img/toolkit-*.webp, taken from medicaltoolkit.app with demo data), then the plans.
// Website only. The plan rows are the shop's own (#cat-toolkit, moved in here), so buying works exactly as before.
// 53 = the number of calculators in the Toolkit app (calculators.py).
const WT_TK_APP='https://medicaltoolkit.app', WT_TK_BOT='https://t.me/Medicaltoolkit_bot';
const WT_TK_FEATURES=[
  ['shelf','Book shelf','Your library, always at hand','Upload your own PDFs and, with a plan, ask the ready-made specialty books. Your own books open in a reader with chapters, bookmarks, highlights and notes.'],
  ['reader','Read and highlight','Open a book and mark what matters','Read page by page, zoom, jump to a chapter or a page, and highlight lines in four colours with the highlighter. Bookmarks, notes and search are a tap away.'],   // owner, 18 Dec 2026
  ['ask','Ask AI','Answers from your books, with the page','Pick the books to search and ask in plain words. Answers come only from those books, and every statement is cited with the book and page: tap a citation to see the passage.'],
  ['summaries','Summaries','A chapter in one minute','Summarize a chapter, a range of pages or a whole book into key points, management steps and pitfalls, ready to revise.'],
  ['quizzes','Quizzes','Test yourself on what you read','Generate multiple-choice questions from the chapters you choose, at the difficulty you want. Each answer comes with an explanation, and your results are kept in your history.'],
  ['flashcards','Flashcards','Remember it with spaced repetition','Turn chapters or pages into flashcards, rate each one Again, Hard, Good or Easy, and the app brings them back when you are due. Export them to Anki.'],
  ['cases','Patient case practice','Practise on virtual patients','Take the history, examine, order tests and give your diagnosis and plan. You get scored feedback, what you missed and the learning points, all from the chapter you chose.'],
  ['drugs','Drug interactions','Check up to 15 drugs at once','Every pair is checked against FDA prescribing-label text and graded by severity, from contraindicated to minor, with the warning, management and source. Ask questions about a single drug label too.'],
  ['patients','Patient drug lists','Safer prescribing for each patient','Keep a medication list per patient. It is checked for interactions, kidney dosing from creatinine clearance, and risks for older adults, and an AI review reads each dose against the label.'],
  ['calculators','Clinical calculators','53 calculators with interpretation','From eGFR and CHA₂DS₂-VASc to CURB-65, MELD and the Parkland formula: enter the values and get the result, what it means and the reference.']
];
function wtBuildToolkit(){
  const p1=document.getElementById('p1'), cat=document.getElementById('cat-toolkit');
  if(!p1||!cat||document.getElementById('pToolkit')) return;
  const logo=(typeof LOGOS!=='undefined'&&LOGOS.toolkit)||'img/logo-medical-toolkit.png';
  const feats=WT_TK_FEATURES.map((f,i)=>'<article class="wt-tkp-f" aria-labelledby="wtTkF'+f[0]+'">'
    +'<div class="wt-tkp-f-txt"><span class="wt-tkp-n" aria-hidden="true">'+(i+1)+'</span><p class="wt-tkp-kick">'+wtEsc(f[1])+'</p>'
    +'<h3 id="wtTkF'+f[0]+'">'+wtEsc(f[2])+'</h3><p>'+wtEsc(f[3])+'</p></div>'
    +'<figure class="wt-phone"><img src="img/toolkit-'+f[0]+'.webp" width="780" height="1688" loading="lazy" decoding="async" alt="Medical Toolkit: '+wtEsc(f[1])+'"></figure></article>').join('');
  const page=wtEl('<div class="page" id="pToolkit">'
    +'<button type="button" class="wt-tkp-back" onclick="switchTab(\'catalog\')">'+wtIc('chev')+'All tools</button>'
    +'<header class="wt-tkp-hero"><span class="wt-tkp-logo"><img src="'+wtEsc(logo)+'" alt="" width="72" height="72"></span>'
    +'<div class="wt-tkp-hero-body"><p class="wt-tkp-kick">Medical Toolkit</p><h1>Your AI study and clinical assistant</h1>'
    +'<a class="wt-tkp-site" href="'+WT_TK_APP+'" target="_blank" rel="noopener">Click here to check the official website</a>'
    +'<p class="wt-tkp-lede">Ask your own books, study with quizzes and flashcards, check drugs and use 53 clinical calculators, in Telegram and on the web.</p>'
    +'<div class="wt-tkp-cta"><a class="wt-btn wt-btn-gold" href="'+WT_TK_APP+'" target="_blank" rel="noopener">🎁 Try 3 days free'+wtIc('chev')+'</a>'
    +'<button type="button" class="wt-btn wt-btn-line" onclick="wtTkPlans()">See plans</button></div>'
    +'<p class="wt-tkp-note">3 days of Basic free: no payment, no sign-up. After that it stays free as a guest.</p></div></header>'
    +'<section class="wt-tkp-feats" aria-label="What is in the app">'+feats+'</section>'
    +'<section id="wtTkPlans" class="wt-tkp-plans" aria-labelledby="wtTkPlansT"><div class="wt-sec-head"><h2 id="wtTkPlansT">Choose a plan</h2></div></section>'
    +'<section class="wt-tkp-where" aria-labelledby="wtTkWhereT"><h2 id="wtTkWhereT">Works in Telegram and on the web</h2>'
    +'<p>Your plan works in both places: open <a href="'+WT_TK_BOT+'" target="_blank" rel="noopener">@Medicaltoolkit_bot</a> in Telegram, or go to <a href="'+WT_TK_APP+'" target="_blank" rel="noopener">medicaltoolkit.app</a> in any browser.</p></section>'
    +'</div>');
  page.querySelector('#wtTkPlans').appendChild(cat);   // the shop's own plan rows
  p1.parentNode.insertBefore(page,document.getElementById('pShop')||p1.nextSibling);
}
function wtTkPlans(){ wtScrollTo(document.getElementById('wtTkPlans')); }
function wtOpenToolkit(){
  const cat=document.getElementById('cat-toolkit'); if(cat) cat.style.display='block';
  switchTab('toolkit');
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
    +'<input id="wtShopSearch" type="search" placeholder="Search subscriptions" autocomplete="off" oninput="wtFind(this.value,false)"></div>'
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
// ── a product's own page (owner, 24 Dec 2026): /uptodate, /imd … open the site on that product: its head, a few words,
// the plans, then how to pay and the questions; without the banner and the product cards. The server gives it as
// window.__WEB_PAGE__ (bot.py _WEB_PRODUCT_PAGES). Anything else opened from there is the normal site, at /.
const WT_PAGES={uptodate:'/uptodate',imd:'/imd',amboss:'/amboss',mksap:'/mksap',boardvitals:'/boardvitals',toolkit:'/medical-toolkit'};
let wtProduct=null;
function wtProductOpen(){
  const pg=window.__WEB_PAGE__; if(!pg||wtProduct||location.pathname!==pg.path) return;
  wtProduct=pg;
  if(wtOn('p2')||wtOn('p3')||!wtOn('p1')||/^#./.test(location.hash)){ wtProductLeave(); return; }   // a checkout being continued, a link from an email
  document.title=pg.title;   // the site's own start has just set the home page's
  if(pg.id==='toolkit'){ if(document.getElementById('pToolkit')) wtOpenToolkit(); else wtProductLeave(); return; }
  const sec=document.getElementById('cat-'+pg.id);
  if(!sec||!document.querySelector('.tab[data-catid="'+pg.id+'"]')){ wtProductLeave(); return; }
  switchCat(pg.id); document.body.classList.add('wt-product');
  const h=sec.querySelector('.wt-prod-title h2');
  if(h){ const h1=document.createElement('h1'); h1.textContent=h.textContent; h.replaceWith(h1); }
  sec.insertBefore(wtEl('<button type="button" class="wt-crumb" onclick="wtGo(\'home\')">'+wtIc('chev')+'All subscriptions</button>'),sec.firstChild);
  const others=Object.keys(WT_PAGES).filter(k=>k!==pg.id&&(k==='toolkit'?document.getElementById('pToolkit'):document.querySelector('.tab[data-catid="'+k+'"]')));
  sec.appendChild(wtEl('<section class="wt-about"><h2>About '+wtEsc((WT_CAT[pg.id]||{}).t||'')+'</h2>'+(pg.about||[]).map(t=>'<p>'+wtEsc(t)+'</p>').join('')
    +'<p class="wt-about-more">See also: '+others.map(k=>'<a href="'+WT_PAGES[k]+'">'+wtEsc(WT_CAT[k].t)+'</a>').join(', ')+'</p></section>'));
  window.scrollTo(0,0);
}
function wtProductLeave(){   // back to the normal site: the address and the title too
  const pg=wtProduct; if(!pg) return;
  wtProduct=null; window.__WEB_PAGE__=null;
  document.body.classList.remove('wt-product');
  document.querySelectorAll('.wt-crumb,.wt-about').forEach(e=>e.remove());
  if(location.pathname===pg.path) try{ History.prototype.replaceState.call(history,history.state,'','/'+location.search+location.hash); }catch(e){}
  if(pg.home_title) document.title=pg.home_title;
}
function wtBuildFooter(){
  if(document.getElementById('webFoot')) return;
  const col=(t,links)=>'<nav class="wt-foot-col" aria-label="'+t+'"><b>'+t+'</b>'+links.map(l=>{ const m=/^wtPickCat\('(\w+)'\)$/.exec(l[1]), u=m&&WT_PAGES[m[1]];   // a product: a real link to its own page
    return u?'<a href="'+u+'" onclick="if(event.ctrlKey||event.metaKey||event.shiftKey)return;event.preventDefault();'+l[1]+'">'+l[0]+'</a>'
      :'<button type="button" onclick="'+l[1]+'">'+l[0]+'</button>'; }).join('')+'</nav>';
  const shop=[['UpToDate',"wtPickCat('uptodate')"],['iMD',"wtPickCat('imd')"],['AMBOSS',"wtPickCat('amboss')"],['MKSAP',"wtPickCat('mksap')"],['BoardVitals',"wtPickCat('boardvitals')"],['Other subscriptions',"wtGo('shop')"]]
    .filter(l=>!/^wtPickCat/.test(l[1])||document.querySelector('.tab[data-catid="'+/'(\w+)'/.exec(l[1])[1]+'"]'));
  const acct=[['My subscriptions',"wtGo('orders')"],['Delivered subscriptions',"wtGo('subs')"]].concat(WEB_SESSION&&webVerified()?[['Announcements & messages',"wtGo('inbox')"]]:[])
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
    +it('cart','cart','Cart','<span class="wt-badge" id="wtBbCount" hidden>0</span>')+it('orders','box','My subscriptions')+it('help','help','Help')+'</nav>');
  const tb=document.getElementById('tabbar'); document.body.insertBefore(bar,tb||null);
}
// The account pages (owner, 6 Dec 2026): "My subscriptions" with exactly two tabs, Pending subscriptions and Delivered
// subscriptions; "Help & support" has no tabs, only its contact rows (WhatsApp, Telegram, My tickets, Announcements) and
// the FAQ.
let wtSubsTab='pending';
function wtBuildAccountTabs(){
  const pp=document.getElementById('pPending');
  if(pp&&!pp.querySelector('.wt-acct')){
    const who=WEB_SESSION&&WEB_SESSION.email?'<span class="wt-hello">Signed in as <b class="wt-me"></b></span>':'';
    const el=wtEl('<div class="wt-acct"><div class="wt-acct-head"><h2>My subscriptions</h2>'+who+'</div>'
      +'<div class="wt-tabs wt-subtabs" role="tablist" aria-label="My subscriptions">'
      +[['pending','Pending subscriptions'],['delivered','Delivered subscriptions']].map(t=>'<button type="button" role="tab" data-t="'+t[0]+'" aria-selected="false">'
        +'<span>'+t[1]+'</span><span class="wt-tcount" hidden></span></button>').join('')+'</div></div>');
    pp.insertBefore(el,pp.firstChild);
    const me=el.querySelector('.wt-me'); if(me) me.textContent=WEB_SESSION.email;
    el.querySelector('.wt-tabs').addEventListener('click',e=>{ const b=e.target.closest('button[data-t]'); if(!b) return; wtSubsTab=b.dataset.t; wtSubsDraw(); });
  }
  const pc=document.getElementById('pContact');
  if(pc&&!pc.querySelector('.wt-acct')) pc.insertBefore(wtEl('<div class="wt-acct"><div class="wt-acct-head"><h2>Help &amp; support</h2></div></div>'),pc.firstChild);
  if(pc){   // the real WhatsApp and Telegram logos on the contact rows (owner, 6 Dec 2026)
    pc.querySelectorAll('a.contact-row').forEach(a=>{
      const h=a.getAttribute('href')||'', n=/wa\.me\//.test(h)?'wa':(/t\.me\//.test(h)?'tg':''), i=a.querySelector('.ci-i');
      if(n&&i&&!i.querySelector('svg')){ i.innerHTML=webBrandIcon(n); i.classList.add('wt-brand-ic'); }
    });
  }
  if(pc&&!pc.querySelector('.wt-faq-list')) pc.appendChild(wtEl('<section class="wt-help-faq" aria-labelledby="wthFaq"><h3 id="wthFaq" class="wt-h3">Questions, answered</h3><div class="wt-faq-list">'+wtFaqHtml('wth')+'</div></section>'));
}
// (moved to index.html on 10 Dec 2026, shared with the Mini App: wtLogoId, wtLogo, wtDay, wtPendReason)
let wtSubs={pend:[],dels:[]};
async function wtRenderSubs(){
  const el=document.getElementById('pendingContent'); if(!el) return;
  if(!WEB_SESSION){ el.innerHTML='<div class="empty-sheet"><div class="eico">🔐</div><div style="font-size:14px;font-weight:600;margin-bottom:10px">Log in to see your subscriptions</div><button class="btn" onclick="webOpenAuth(\'login\')">Log in</button></div>'; wtSubsTabs(); return; }
  if(!webVerified()){ el.innerHTML='<div class="empty-sheet"><div class="eico">📧</div><div style="font-size:14px;font-weight:600;margin-bottom:10px">Confirm your email to order</div><button class="btn" onclick="webOpenAuth(\'account\')">My account</button></div>'; wtSubsTabs(); return; }
  if(!el.querySelector('.wt-sub')) el.innerHTML='<div class="t-meta" style="padding:12px">Loading…</div>';
  const d=await webApi('GET','orders');
  if(!d.ok){ el.textContent=d.error||'Could not load your subscriptions.'; return; }
  webNeed=d.need_details||[]; webOrders=d.orders||[];
  if(typeof d.unread==='number') webSetUnread(d.unread);
  const pend=[];
  // Delivered: every delivery that is theirs (one transferred to them, or older than their last 30 orders: final review)
  const dels=(d.delivered||[]).map(x=>({o:{order_id:x.order_id},x}));
  webOrders.forEach(o=>{
    if(o.status==='cancelled') return;   // cancelled orders don't show
    const all=o.units||[], left=all.filter(u=>u.state!=='delivered');
    if(all.length?left.length>0:o.status!=='delivered') pend.push({o,units:left});
  });
  dels.sort((a,b)=>b.x.delivery_id-a.x.delivery_id);
  wtSubs={pend,dels};
  wtSubsDraw();
}
function wtSubsTabs(){
  document.querySelectorAll('#pPending .wt-subtabs button[data-t]').forEach(b=>{
    const on=b.dataset.t===wtSubsTab; b.setAttribute('aria-selected',String(on));
    const c=b.querySelector('.wt-tcount'), n=(b.dataset.t==='pending'?wtSubs.pend:wtSubs.dels).length;
    if(c){ c.textContent=String(n); c.hidden=!(n>0); }
  });
}
function wtSubsDraw(){
  wtSubsTabs();
  const el=document.getElementById('pendingContent'); if(!el||!WEB_SESSION||!webVerified()) return;
  el.textContent='';
  const list=document.createElement('div'); list.className='wt-subs'; list.setAttribute('role','tabpanel'); el.appendChild(list);
  if(wtSubsTab==='delivered'){
    if(!wtSubs.dels.length){ list.innerHTML='<div class="empty-sheet"><div class="eico">📭</div><div style="font-size:14px;font-weight:600">No delivered subscriptions yet</div><div class="t-meta" style="margin-top:6px">They show here once they are delivered.</div></div>'; return; }
    wtSubs.dels.forEach(({o,x})=>{
      const b=wtEl('<button type="button" class="wt-sub wt-sub-del">'+wtLogo(x.item_id,x.name)
        +'<span class="wt-o-main"><b class="wt-sub-name"></b><span class="wt-sub-meta"></span></span>'
        +'<span class="wt-chip wt-chip-ok"><span class="wt-chip-dot" aria-hidden="true"></span>Delivered</span>'+wtIc('chev','wt-sub-chev')+'</button>');
      b.querySelector('.wt-sub-name').textContent=String(x.name||'');
      b.querySelector('.wt-sub-meta').textContent=(o.order_id?'Order #'+(+o.order_id):'Delivered')+(wtDay(x.delivered_at)?' · '+wtDay(x.delivered_at):'');
      b.onclick=()=>wtOpenDelivery(+x.delivery_id);
      // "Open a ticket" on the row itself, beside the card's button (owner, 6 Dec 2026)
      const row=document.createElement('div'); row.className='wt-sub-delrow'; row.appendChild(b);
      row.appendChild(wtTicketBtn(+x.delivery_id,'wt-tk-row')); list.appendChild(row);
    });
    return;
  }
  if(!wtSubs.pend.length){ list.innerHTML='<div class="empty-sheet"><div class="eico">🛍</div><div style="font-size:14px;font-weight:600">No pending subscriptions</div><div class="t-meta" style="margin-top:6px">Your orders on their way show here.</div></div>'; return; }
  wtSubs.pend.forEach(({o,units})=>{
    const need=webNeed.map((n,i)=>[n,i]).filter(([n])=>n.order_id===o.order_id);
    const r=wtPendReason(o,units,need.map(x=>x[0]));
    const names=units.length?units.map(u=>u.name):(o.items||[]);
    const first=units[0]||{};
    const card=wtEl('<div class="wt-sub web-order" data-oid="'+(+o.order_id)+'"><div class="wt-sub-row">'+wtLogo(first.item_id,names.join(' '))
      +'<span class="wt-o-main"><b class="wt-sub-name"></b><span class="wt-sub-meta"></span></span></div>'
      +'<div class="wt-reason wt-reason-'+r[0]+'"><span class="wt-chip-dot" aria-hidden="true"></span><span><b></b><span class="wt-reason-sub"></span></span></div>'
      +(o.can_pay?'<button class="pend-action teal" type="button" onclick="webOpenPay('+(+o.order_id)+')">💳 Pay / upload receipt →</button>':'')
      +need.map(([n,i])=>n.imd_retry
        ?'<button class="tk-btn" type="button" onclick="webOpenDetails('+i+')">✍️ Did we ask you for other iMD details? Send them</button>'
        :'<button class="pend-action" type="button" onclick="webOpenDetails('+i+')">✍️ '+(n.asked_again?'Send your details again':'Fill in your account details')+' — <span class="wn" data-i="'+i+'"></span></button>').join('')
      +(o.can_cancel?'<button class="tk-btn web-cancel" type="button" onclick="webCancelOrder('+(+o.order_id)+',this)">✖️ Cancel order</button>':'')+'</div>');
    card.querySelector('.wt-sub-name').textContent=names.join(', ');
    card.querySelector('.wt-sub-meta').textContent='Order #'+(+o.order_id)+(wtDay(o.created_at)?' · '+wtDay(o.created_at):'')+' · $'+(+o.total).toFixed(2);
    card.querySelector('.wt-reason b').textContent=r[1]; card.querySelector('.wt-reason-sub').textContent=r[2];
    card.querySelectorAll('.wn').forEach(sp=>{ const n=webNeed[+sp.dataset.i]; sp.textContent=n?n.name:''; });
    list.appendChild(card);
  });
}
// (moved to index.html on 10 Dec 2026, shared with the Mini App: wtCopy, wtField, wtFieldPlain)
function wtBuildDelSheet(){
  if(document.getElementById('wtDelOverlay')) return;
  document.body.appendChild(wtEl('<div class="overlay" id="wtDelOverlay" onclick="if(event.target===this)wtCloseDelivery()"><div class="sheet" role="dialog" aria-labelledby="wtDelTitle">'
    +'<div class="sheet-handle"></div><div class="sheet-title" id="wtDelTitle">Subscription details</div><div id="wtDelBody" class="wt-del-body"></div></div></div>'));
}
function wtCloseDelivery(){ const o=document.getElementById('wtDelOverlay'); if(o) o.classList.remove('on'); }
let wtDelCur=0;
async function wtOpenDelivery(did){
  wtBuildDelSheet(); wtDelCur=+did;
  const ov=document.getElementById('wtDelOverlay'), body=document.getElementById('wtDelBody');
  body.innerHTML='<div class="t-meta" style="padding:12px 0">Loading…</div>'; ov.classList.add('on');
  const d=await webApi('GET','delivery?id='+(+did));
  if(!d.ok||!d.card){ body.textContent=d.error||'Could not load this subscription.'; return; }
  wtDrawCard(body,d.card);
}
// (wtDrawCard moved to index.html on 10 Dec 2026, shared with the Mini App)
// ── "Open a ticket" (owner, 6 Dec 2026): on every delivered subscription (its row and its card). The bot's own ticket
// flow for that delivery (the Mini App's "🎫 Send a ticket" continues it in the Telegram chat): the server gives the
// same choices (Uptodate, iMD with its self-help steps, or the generic ones, ticket_choices_for_item), the customer adds
// a message and a screenshot (required since 18 Dec 2026), and the ticket is made and sent to the admin exactly as there; it then shows
// under Help → My tickets.
function wtTicketBtn(did,cls){
  const b=document.createElement('button'); b.type='button'; b.className='wt-tk-btn '+(cls||''); b.dataset.did=String(did);
  b.innerHTML=wtIc('chat')+'<span>Open a ticket</span>';
  b.onclick=e=>{ e.stopPropagation(); wtOpenTicket(did); };
  return b;
}
let wtTk=null;
function wtBuildTkSheet(){
  if(document.getElementById('wtTkOverlay')) return;
  document.body.appendChild(wtEl('<div class="overlay" id="wtTkOverlay" onclick="if(event.target===this)wtCloseTicket()"><div class="sheet" role="dialog" aria-labelledby="wtTkTitle">'
    +'<div class="sheet-handle"></div><div class="sheet-title" id="wtTkTitle">Open a ticket</div><div id="wtTkBody" class="wt-del-body"></div></div></div>'));
}
function wtCloseTicket(){ const o=document.getElementById('wtTkOverlay'); if(o) o.classList.remove('on'); }
async function wtOpenTicket(did){
  wtBuildTkSheet(); wtCloseDelivery();
  const ov=document.getElementById('wtTkOverlay'), body=document.getElementById('wtTkBody');
  body.innerHTML='<div class="t-meta" style="padding:12px 0">Loading…</div>'; ov.classList.add('on');
  const d=await webApi('GET','ticket?delivery_id='+(+did));
  if(!d.ok){ body.textContent=d.error||'Could not open a ticket for this subscription.'; return; }
  wtTk={did:+d.delivery_id,choice:'',photo:''};
  body.textContent='';
  const head=wtEl('<div class="wt-card-head">'+wtLogo('',d.title,44)+'<span class="wt-o-main"><b></b><span></span></span></div>');
  head.querySelector('b').textContent=String(d.title||''); head.querySelector('.wt-o-main span').textContent=d.order_id?'Order #'+(+d.order_id):'Delivered';
  body.appendChild(head);
  const q=document.createElement('div'); q.className='wt-card-sec'; q.textContent='What’s the issue?'; body.appendChild(q);
  const opts=document.createElement('div'); opts.className='wt-tk-opts'; opts.setAttribute('role','radiogroup'); body.appendChild(opts);
  const help=document.createElement('div'); help.className='wt-tk-help'; help.hidden=true; body.appendChild(help);
  (d.choices||[]).forEach(c=>{
    const o=document.createElement('button'); o.type='button'; o.className='wt-tk-opt'; o.dataset.choice=String(c.id); o.setAttribute('role','radio'); o.setAttribute('aria-checked','false');
    o.textContent=String(c.label||'');
    o.onclick=()=>{ wtTk.choice=String(c.id); opts.querySelectorAll('.wt-tk-opt').forEach(x=>x.setAttribute('aria-checked',String(x===o)));
      help.hidden=!c.help; help.textContent=''; if(c.help){ const h=document.createElement('b'); h.textContent='Try this first'; const t=document.createElement('div'); t.textContent=String(c.help); help.appendChild(h); help.appendChild(t); } };
    opts.appendChild(o);
  });
  const ml=wtEl('<label class="wt-card-sec" for="wtTkMsg">Describe the problem</label>'); body.appendChild(ml);
  const ta=document.createElement('textarea'); ta.id='wtTkMsg'; ta.className='wt-tk-msg'; ta.maxLength=2000; ta.rows=4; ta.placeholder='What happens, and what you have tried'; body.appendChild(ta);
  const pl=wtEl('<label class="wt-tk-file"><input type="file" accept="image/jpeg,image/png,image/webp" id="wtTkFile"><span>Add a screenshot (required)</span></label>'); body.appendChild(pl);
  const fi=pl.querySelector('input');
  fi.onchange=()=>{ const f=fi.files&&fi.files[0]; wtTk.photo=''; pl.querySelector('span').textContent=f?f.name:'Add a screenshot (required)';
    if(!f){ wtTk.reading=null; return; }
    wtTk.reading=new Promise(res=>{ const r=new FileReader(); r.onload=()=>{ wtTk.photo=String(r.result||'').split(',')[1]||''; res(); }; r.onerror=()=>res(); r.readAsDataURL(f); }); };
  const err=document.createElement('p'); err.className='wt-tk-err'; err.setAttribute('role','alert'); body.appendChild(err);
  const send=document.createElement('button'); send.type='button'; send.className='btn wt-tk-send'; send.textContent='Send ticket'; body.appendChild(send);
  send.onclick=async()=>{
    err.textContent='';
    if(wtTk.reading) await wtTk.reading;
    if(!wtTk.choice){ err.textContent='Choose what the problem is.'; return; }
    if(!wtTk.photo){ err.textContent='Please add a screenshot of the problem.'; return; }   // required (owner, 18 Dec 2026)
    send.disabled=true; send.textContent='Sending…';
    const r=await webApi('POST','ticket',{delivery_id:wtTk.did,choice:wtTk.choice,message:ta.value.trim(),photo:wtTk.photo||undefined});
    send.disabled=false; send.textContent='Send ticket';
    if(!r.ok){ err.textContent=r.error||'Could not send the ticket. Please try again.'; return; }
    body.textContent='';
    const ok=document.createElement('div'); ok.className='wt-tk-done'; ok.textContent=String(r.text||'✅ Ticket submitted.'); body.appendChild(ok);
    const my=document.createElement('button'); my.type='button'; my.className='btn'; my.textContent='My tickets'; my.onclick=()=>{ wtCloseTicket(); openTickets(); }; body.appendChild(my);
    const cl=document.createElement('button'); cl.type='button'; cl.className='btn sec wt-card-close'; cl.textContent='Close'; cl.onclick=wtCloseTicket; body.appendChild(cl);
  };
  const cancel=document.createElement('button'); cancel.type='button'; cancel.className='btn sec wt-card-close'; cancel.textContent='Cancel'; cancel.onclick=wtCloseTicket; body.appendChild(cancel);
}
// ── Announcements & messages (owner, 6 Dec 2026): the header's speech bubble opens one sheet with two tabs. Messages
// are what we sent this customer on the website, with a copy of every email (no logins in them); one red dot on the
// icon when either tab has something unread, and each tab its own count.
let wtMsgTab='messages';
function wtAnnCount(){ return (typeof SUBS_DATA!=='undefined'&&SUBS_DATA&&+SUBS_DATA.an)||0; }
function wtSyncDots(){
  const m=typeof webUnread==='number'?webUnread:0, a=wtAnnCount(), any=m>0||a>0;
  const b=document.getElementById('webInboxBadge'); if(b){ b.textContent=''; b.classList.toggle('vis',any); }
  const btn=document.getElementById('webInboxBtn'); if(btn) btn.setAttribute('aria-label','Announcements and messages'+(any?' (new)':''));
  document.querySelectorAll('#wtMsgTabs button[data-t]').forEach(t=>{ const n=t.dataset.t==='ann'?a:m, c=t.querySelector('.wt-tcount');
    t.setAttribute('aria-selected',String(t.dataset.t===wtMsgTab)); if(c){ c.textContent=n>99?'99+':String(n); c.hidden=!(n>0); } });
}
function wtBuildMsgSheet(){
  if(document.getElementById('wtMsgOverlay')) return;
  const el=wtEl('<div class="overlay" id="wtMsgOverlay" onclick="if(event.target===this)wtCloseMsgs()"><div class="sheet" role="dialog" aria-labelledby="wtMsgTitle">'
    +'<div class="sheet-handle"></div><div class="sheet-title" id="wtMsgTitle">Announcements &amp; messages</div>'
    +'<div class="wt-tabs wt-subtabs wt-msgtabs" id="wtMsgTabs" role="tablist" aria-label="Announcements and messages">'
    +[['ann','Announcements'],['messages','Messages']].map(t=>'<button type="button" role="tab" data-t="'+t[0]+'" aria-selected="false"><span>'+t[1]+'</span><span class="wt-tcount" hidden></span></button>').join('')
    +'</div><div id="wtMsgBody" class="wt-msg-body" role="tabpanel"></div></div></div>');
  el.querySelector('#wtMsgTabs').addEventListener('click',e=>{ const b=e.target.closest('button[data-t]'); if(b) wtMsgShow(b.dataset.t); });
  document.body.appendChild(el);
}
function wtCloseMsgs(){ const o=document.getElementById('wtMsgOverlay'); if(o) o.classList.remove('on'); }
function wtOpenMsgs(tab){
  if(!WEB_SESSION){ wtLoginFor(tab==='ann'?'ann':'msgs',tab==='ann'?'Log in to see the announcements.':'Log in to see your messages.'); return; }
  if(!webVerified()){ webOpenAuth('account','Confirm your email address first.'); return; }
  wtBuildMsgSheet();
  document.getElementById('wtMsgOverlay').classList.add('on');
  wtMsgShow(tab||(wtAnnCount()>0&&!(webUnread>0)?'ann':'messages'));
}
async function wtMsgShow(tab){
  wtMsgTab=tab; wtSyncDots();
  const b=document.getElementById('wtMsgBody'); if(!b) return;
  b.innerHTML='<div class="t-meta" style="padding:12px 0">Loading…</div>';
  if(tab==='ann'){
    let d; try{ d=await apiGet('/api/announcements?mark=1'); }catch(e){ if(wtMsgTab==='ann') b.textContent='Could not load the announcements: '+(e.message||e); return; }
    if(wtMsgTab!=='ann') return;
    if(SUBS_DATA) SUBS_DATA.an=0; try{ setTabBadges(); }catch(e){} wtSyncDots();
    const items=d.items||[];
    if(!items.length){ b.innerHTML='<div class="empty-sheet"><div class="eico">📢</div>No announcements yet.</div>'; return; }
    b.textContent='';
    items.forEach(a=>{ const c=wtEl('<article class="wt-msg"><div class="wt-msg-top"><span class="wt-msg-at"></span>'+(a.new?'<span class="wt-msg-new">New</span>':'')+'</div><div class="wt-msg-tx"></div></article>');
      c.querySelector('.wt-msg-at').textContent=String(a.date||''); c.querySelector('.wt-msg-tx').textContent=String(a.body||''); b.appendChild(c); });
    return;
  }
  const d=await webApi('GET','inbox');
  if(wtMsgTab!=='messages') return;
  if(!d.ok){ b.textContent=d.error||'Could not load your messages.'; return; }
  if(d.chat_unread!=null&&window.webChatSetUnread&&!(typeof wcOpen!=='undefined'&&wcOpen)) webChatSetUnread(d.chat_unread);
  const list=d.messages||[];
  b.textContent='';
  if(d.telegram){ const n=document.createElement('p'); n.className='wt-msg-note'; n.textContent='Your order messages arrive in Telegram, from @MedicAccounts_bot. Copies of the emails we send you show here.'; b.appendChild(n); }
  if(!list.length){ b.appendChild(wtEl('<div class="empty-sheet"><div class="eico">✉️</div>No messages yet.</div>')); webSetUnread(0); return; }
  list.forEach(m=>{
    const c=wtEl('<article class="wt-msg web-msg'+(m.read?'':' wt-unread')+'"><div class="wt-msg-top">'+(m.email?'<span class="wt-msg-tag">'+wtIc('mail')+'Email</span>':'')
      +'<span class="wt-msg-at"></span></div>'+(m.subject?'<b class="wt-msg-sub"></b>':'')+'<div class="wt-msg-tx wm-tx"></div></article>');
    c.querySelector('.wt-msg-at').textContent=wtLocalTime(m.at)+(m.order_id?' · Order #'+(+m.order_id):'')+(m.edited?' · edited':'');
    if(m.subject) c.querySelector('.wt-msg-sub').textContent=String(m.subject);
    c.querySelector('.wt-msg-tx').textContent=String(m.text||'');
    b.appendChild(c);
  });
  if(list.some(m=>!m.read)){ const r=await webApi('POST','inbox_read',{all:true}); if(r.ok) webSetUnread(r.unread||0); }
}
// ── the light check (owner, 6 Dec 2026): every 45 s, only while the page is visible and the customer is logged in: the
// chat's red dot while its panel is closed, and the dots of Announcements & messages
let wtPulseTimer=null;
async function wtPulse(){
  if(document.visibilityState!=='visible'||!WEB_SESSION||!webVerified()) return;
  const d=await webApi('GET','pulse'); if(!d||!d.ok) return;
  if(d.chat_unread!=null&&window.webChatSetUnread&&!(typeof wcOpen!=='undefined'&&wcOpen)) webChatSetUnread(d.chat_unread);
  if(typeof d.ann_unread==='number'&&SUBS_DATA) SUBS_DATA.an=d.ann_unread;
  if(typeof d.unread==='number') webSetUnread(d.unread); else wtSyncDots();
}
function wtPulseStart(){
  if(wtPulseTimer||!WEB_SESSION||!webVerified()) return;
  wtPulseTimer=setInterval(wtPulse,45000);
  document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='visible') wtPulse(); });
}
// the empty cart: a shopping bag in the brand colours instead of the basket emoji (owner, 6 Dec 2026)
const WT_BAG='<svg class="wt-empty-bag" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><circle cx="32" cy="32" r="32" fill="#e5f1ea"/>'
  +'<path d="M18.5 24.5h27l-1.9 21.8a3.2 3.2 0 0 1-3.2 2.9H23.6a3.2 3.2 0 0 1-3.2-2.9z" fill="#0f6b4f"/>'
  +'<path d="M25.5 27v-4.5a6.5 6.5 0 0 1 13 0V27" fill="none" stroke="#E8C46A" stroke-width="3.2" stroke-linecap="round"/>'
  +'<circle cx="25.5" cy="28" r="1.8" fill="#E8C46A"/><circle cx="38.5" cy="28" r="1.8" fill="#E8C46A"/></svg>';
function wtEmptyCart(){
  const e=document.querySelector('#basketItems .empty-sheet'); if(!e||e.querySelector('.wt-empty-bag')) return;
  e.classList.add('wt-empty-cart');
  e.innerHTML=WT_BAG+'<b>Your cart is empty</b><span>Pick a subscription to get started.</span><button type="button" class="btn wt-empty-go">Browse the shop</button>';
  e.querySelector('.wt-empty-go').onclick=()=>{ closeBasket(); wtGo('shop'); };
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
function wtSyncNav(){
  const on=id=>{ const p=document.getElementById(id); return !!(p&&p.classList.contains('on')); };
  const cur=(on('p1')||on('pToolkit'))?'home':on('pShop')?'shop':(on('pPending')||on('pSubs'))?'orders':on('pContact')?'help':'';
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
function wtSyncUnread(){ wtSyncDots(); }
function webThemeInit(){
  if(!WEB_MODE||document.getElementById('wtHero')) return;
  // MKSAP and BoardVitals logos (owner, 7 Dec 2026): website only, next to the iMD/UpToDate/AMBOSS ones
  try{ LOGOS.mksap=LOGOS.mksap||'img/logo-mksap.png'; LOGOS.boardvitals=LOGOS.boardvitals||'img/logo-boardvitals.png'; }catch(e){}
  document.documentElement.classList.add('wt');
  // the home page keeps five cards; "More subscriptions" and "All subscriptions" live in the Shop tab
  document.querySelectorAll('#tabsMore .tab[data-catid="other"],#tabsMore .tab[data-catid="panel"]').forEach(t=>t.remove());
  wtBuildExtraCats();
  // Medical Toolkit (owner, 14 Dec 2026): on the website a card the same size as the others, not a wide bar; since 14 Dec 2026
  // (later) the first card of the grid, and it opens its own page (wtBuildToolkit)
  { const tk=document.querySelector('#tabsTop .tab[data-catid="toolkit"]'), tabs=document.getElementById('tabs'); if(tk&&tabs) tabs.insertBefore(tk,tabs.firstChild); }
  wtBuildHeader(); wtBuildHero(); wtBuildHome(); wtBuildShop(); wtBuildToolkit();
  TAB_PAGES.shop='pShop'; TAB_TITLES.shop='Shop';
  if(document.getElementById('pToolkit')){ TAB_PAGES.toolkit='pToolkit'; TAB_TITLES.toolkit='Medical Toolkit'; }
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
      if(wtProduct&&id!==wtProduct.id) wtProductLeave();   // another product than the page's own
      if(id==='other'||id==='panel'){ switchTab('shop'); return; }
      if(id==='toolkit'&&document.getElementById('pToolkit')){ wtOpenToolkit(); return; }   // its own page, not the plain plan list
      if(wtOn('pToolkit')) switchTab('catalog');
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
  wrap('setTabBadges',wtSyncDots);
  wrap('renderBasket',wtEmptyCart);
  TAB_TITLES.pending='My subscriptions';
  window.webOpenInbox=()=>wtOpenMsgs('messages');
  // the Mini App's own "My Subscriptions" tab is the Delivered subscriptions tab here
  { const st=window.switchTab; window.switchTab=function(name){ if(wtProduct&&!(wtProduct.id==='toolkit'&&name==='toolkit')) wtProductLeave(); if(name==='subs'){ wtSubsTab='delivered'; name='pending'; } return st.call(this,name); }; }
  // #delivered, the link in our delivery emails: My subscriptions → Delivered subscriptions
  // #toolkit (owner, 21 Dec 2026): medicaltoolkit.app's Buy a subscription opens the Medical Toolkit page
  const wtHash=()=>{ if(location.hash==='#toolkit'&&document.getElementById('pToolkit')){ try{ history.replaceState(null,'',location.pathname); }catch(e){}
      wtOpenToolkit(); return; }
    if(location.hash!=='#delivered') return; try{ history.replaceState(null,'',location.pathname); }catch(e){}
    wtGo('subs'); if(!WEB_SESSION) webOpenAuth('login','Log in to see your subscriptions.'); };
  window.addEventListener('hashchange',wtHash); setTimeout(wtHash,0);
  wtPulseStart();
  wrap('performSearch',q=>{ const v=String(q||'').trim(); if(v) wtProductLeave(); document.body.classList.toggle('wt-searching',!!v);
    ['wtSearch','wtShopSearch'].forEach(id=>{ const h=document.getElementById(id); if(h&&document.activeElement!==h&&h.value!==String(q||'')) h.value=String(q||''); });
    wtPlaceResults();   // the results of a search on the Shop tab show there; the category names "More/All subscriptions" are not shown
    document.querySelectorAll('#searchResults .sl').forEach(e=>{ if(/^(more|all) subscriptions$/i.test(e.textContent.trim())) e.style.display='none'; }); });
  window.webRenderPending=wtRenderSubs;   // My subscriptions: two tabs (owner, 6 Dec 2026)
  wtAuditInit();   // web audit A (owner, 6 Dec 2026): sessions, saved cart and checkout, Back button, chat button, Pay screen
  wtAuditCInit();  // web audit C (owner, 6 Dec 2026): checkout summary, legal pages, search, names, accessibility
  wtStatsInit();   // 📈 Website stats (owner, 7 Dec 2026): the visit and the shop's steps, counted on our own server
  wtSyncNav(); wtSyncCount(); wtSyncUnread();
  document.addEventListener('click',e=>{ const m=document.querySelector('.wt-mnav[open]'); if(m&&!m.contains(e.target)) m.open=false; });
}

// ══ Web audit A (owner, 6 Dec 2026) ══════════════════════════════════════════════════════════════════════════════
// 1–2. A lapsed session or a logged-out action never shows the Mini App's "reopen the Shop from the bot": the login sheet
// opens with a short note, and after the login the customer is back where they were, cart and typed details kept. The
// same customer logging in again needs no reload (nothing is lost, passwords included); any other login reloads, and the
// saved cart and checkout (below) bring them back.
// 4. The cart (with the UpToDate set-ups) is kept in localStorage on every change; the checkout step and the typed
// details in sessionStorage (this tab only, never the passwords typed for an account), cleared once the order is placed
// or on logout. The browser's Back goes one step back inside the site (sheets first).
const WT_CO_KEY='medic_web_checkout', WT_RESUME_KEY='medic_web_resume', WT_NAV_KEY='medic_web_nav';
let wtAfterLogin='', wtReopen=[];
const wtSS={get(k){ try{ return JSON.parse(sessionStorage.getItem(k)||'null'); }catch(e){ return null; } },
  set(k,v){ try{ if(v==null) sessionStorage.removeItem(k); else sessionStorage.setItem(k,JSON.stringify(v)); }catch(e){} }};
function wtOn(id){ const e=document.getElementById(id); return !!(e&&e.classList.contains('on')); }
// Whose cart and checkout they are (final review, 6 Dec 2026): the uid of the session, or of the one that just lapsed; a
// visitor's cart has none and carries over to whoever logs in; another account starts empty.
let wtLastUid=null;
const wtUid=()=>{ const u=(WEB_SESSION&&WEB_SESSION.uid)||wtLastUid; return u==null?null:String(u); };
const wtSecret=i=>i.type==='password'||i.hasAttribute('data-pw')||/pass/i.test((i.name||'')+' '+(i.id||'')+' '+(i.getAttribute('autocomplete')||''));
function wtSaveCart(){ webStore(WEB_CART_KEY,{cart,upSaved:(typeof upSaved!=='undefined'?upSaved:[]),uid:wtUid()}); }
function wtSaveCheckout(step){
  if(!cartSize()){ wtSS.set(WT_CO_KEY,null); return; }
  const det={}; document.querySelectorAll('#detForms .dblock').forEach(b=>{ const v={};
    b.querySelectorAll('input').forEach(i=>{ if(i.name&&!wtSecret(i)) v[i.name]=i.value; });   // never a password
    det[b.dataset.id+'|'+b.dataset.idx]={t:b.dataset.type||'',v}; });
  const old=wtSS.get(WT_CO_KEY)||{};
  wtSS.set(WT_CO_KEY,{uid:wtUid(),step:step!=null?step:(wtOn('p3')?'payment':wtOn('p2')?'details':''),det:Object.keys(det).length?det:(old.det||{})});
}
function wtLoginFor(what,note){
  wtSaveCart(); wtSaveCheckout(what==='order'&&!wtOn('p2')&&!wtOn('p3')?'details':null);
  wtAfterLogin=wtAfterLogin||what||''; wtSS.set(WT_RESUME_KEY,wtAfterLogin||null);   // two 401s at once: the first wins
  const open=[...document.querySelectorAll('.overlay.on')].map(o=>o.id).filter(id=>id&&id!=='webAuthOverlay');
  wtReopen=wtReopen.concat(open.filter(id=>!wtReopen.includes(id)));   // and the sheets to reopen add up
  open.forEach(id=>document.getElementById(id).classList.remove('on'));
  if(document.body.classList.contains('wc-open')&&window.webChatToggle) webChatToggle(false);
  webOpenAuth('login',note);
}
function wtSessionLost(what){
  if(WEB_SESSION&&WEB_SESSION.uid!=null) wtLastUid=String(WEB_SESSION.uid);
  WEB_SESSION=null; webStore(WEB_SESSION_KEY,null);
  wtLoginFor(what||'',what==='order'?'Please log in again to finish your order.':'Please log in again to continue.');
}
window.wtSessionLost=wtSessionLost;
function wtResume(what,live){
  if(live) wtReopen.forEach(id=>{ const o=document.getElementById(id); if(o) o.classList.add('on'); });
  wtReopen=[];
  if(what==='tickets') openTickets();
  else if(what==='ann') wtOpenMsgs('ann');
  else if(what==='msgs') wtOpenMsgs('messages');
  else if(what==='order'&&live) showToast("You're logged in. Tap I've Paid again to finish your order.");
}
function wtRestore(){
  const saved=(()=>{ try{ return JSON.parse(localStorage.getItem(WEB_CART_KEY)||'null'); }catch(e){ return null; } })();
  const hid=new Set((WEB&&WEB.hidden)||[]); let dropped=0;
  const mine=!(saved&&saved.uid!=null&&WEB_SESSION&&String(saved.uid)!==String(WEB_SESSION.uid));   // another account's: not shown
  if(!mine){ webStore(WEB_CART_KEY,null); wtSS.set(WT_CO_KEY,null); }
  if(mine&&saved&&saved.cart&&typeof saved.cart==='object'){
    Object.entries(saved.cart).forEach(([id,i])=>{
      const q=Math.min(Math.floor(+(i&&i.qty)||0),MAX_QTY); if(q<=0||cart[id]) return;
      const it=IMAP[id];
      if(!it||REMOVED_IDS.has(id)||OOS_IDS.has(id)||hid.has(id)||(TOOLKIT.has(id)&&!(Number(it.price)>0))||promoHiddenNow(id)){ dropped++; return; }
      cart[id]={name:it.fullname||it.name,price:promoLivePrice(id),qty:q};
      document.querySelectorAll('#ab-'+id).forEach(b=>{ b.textContent='✓'; b.classList.add('in'); });
    });
    if(Array.isArray(saved.upSaved)) upSaved=saved.upSaved.filter(x=>x&&typeof x.plan==='string'&&IMAP[x.plan]).map(x=>({plan:x.plan,ai:typeof x.ai==='string'?x.ai:''}));
    syncBasket();
    if(dropped) showToast(dropped===1?'One item in your cart is no longer available, so we took it out.':'Some items in your cart are no longer available, so we took them out.');
  }
  let co=wtSS.get(WT_CO_KEY); const what=wtSS.get(WT_RESUME_KEY); wtSS.set(WT_RESUME_KEY,null);
  if(co&&!(WEB_SESSION&&co.uid!=null&&String(co.uid)===String(WEB_SESSION.uid))){ if(WEB_SESSION) wtSS.set(WT_CO_KEY,null); co=null; }   // only the same customer's
  const can=WEB_SESSION&&webVerified()&&AUTH_UID;
  if(can&&cartSize()&&((co&&co.step)||what==='order')){
    goDetails();
    if(wtOn('p2')&&co&&co.det){ buildDetailForms(co.det);
      const ins=[...document.querySelectorAll('#detForms input')];
      if(co.step==='payment'&&ins.every(i=>i.value.trim())) goPayment();
      else if(ins.some(i=>i.type==='password'&&!i.value)) setTimeout(()=>showToast('Please type the passwords again: we never keep them.'),dropped?2000:0);
    }
  }
  if(can&&what&&what!=='order') setTimeout(()=>wtResume(what,false),0);
}
// ── 4. the Back button: one history entry per tab, checkout step and open sheet (or the chat). The UI is watched (the
// pages' and sheets' class "on"), so every way of opening or closing something counts; closing a sheet or "← Back"
// on a step goes back in history instead of adding an entry.
let wtNav={wt:1,i:0,tab:'catalog',co:'',sheet:''}, wtNavStack=[], wtNavOn=false, wtNavApplying=false, wtNavExpect=0, wtUploading=false;
function wtNavSnap(){
  const co=wtOn('p3')?'payment':wtOn('p2')?'details':'';
  const tab=wtOn('p1')?'catalog':wtOn('pShop')?'shop':wtOn('pToolkit')?'toolkit':(wtOn('pPending')||wtOn('pSubs'))?'pending':wtOn('pContact')?'contact':(wtNav.tab||'catalog');
  const sh=[...document.querySelectorAll('.overlay.on')].map(o=>o.id).filter(Boolean);
  if(document.body.classList.contains('wc-open')) sh.push('chat');
  return {tab,co,sheet:sh.join(',')};
}
const wtNavSame=(a,b)=>!!a&&!!b&&a.tab===b.tab&&a.co===b.co&&a.sheet===b.sheet;
function wtNavSave(){ wtSS.set(WT_NAV_KEY,wtNavStack.slice(0,wtNav.i+1)); window.wtNavState=wtNav; }
const wtNavUrl=()=>location.pathname+location.search;
function wtNavReplace(s){ wtNav=Object.assign({wt:1,i:wtNav.i},s,{wt:1,i:wtNav.i}); wtNavStack[wtNav.i]=wtNav; wtNavRS(wtNav,'',wtNavUrl()); wtNavSave(); }
function wtNavPush(s){ wtNav=Object.assign({},s,{wt:1,i:wtNav.i+1}); wtNavStack.length=wtNav.i; wtNavStack[wtNav.i]=wtNav; history.pushState(wtNav,'',wtNavUrl()); wtNavSave(); }
let wtNavRS=(s,t,u)=>History.prototype.replaceState.call(history,s,t,u);
function wtNavSync(){
  if(!wtNavOn||wtNavExpect>0) return;
  wtSaveCheckout();
  const s=wtNavSnap();
  if(!(history.state&&history.state.wt)){   // a #link's own entry (no state yet): it becomes the next step, this view
    wtNav=Object.assign({},s,{wt:1,i:wtNav.i+1}); wtNavStack.length=wtNav.i; wtNavStack[wtNav.i]=wtNav;
    wtNavRS(wtNav,'',location.pathname+location.search+location.hash); wtNavSave(); return;
  }
  if(wtNavSame(s,wtNav)) return;
  if(wtNavApplying){ wtNavReplace(s); return; }
  if(wtNav.co&&!s.co&&!cartSize()){ wtNavReplace(Object.assign({},s,{sheet:''})); if(wtNavSame(s,wtNav)) return; }   // order placed: the steps are done
  const prev=wtNavStack[wtNav.i-1];
  if(prev&&wtNavSame(s,prev)){   // a sheet closed, or "← Back" on a step: the same as the browser's Back
    wtNavExpect++; history.back();
    setTimeout(()=>{ if(wtNavExpect>0){ wtNavExpect=0; wtNavSync(); } },1000);
    return;
  }
  wtNavPush(s);
}
const WT_CLOSE={whOverlay:'whClose',wtLegalOverlay:'wtCloseLegal',basketOverlay:'closeBasket',webAuthOverlay:'webCloseAuth',wtDelOverlay:'wtCloseDelivery',wtTkOverlay:'wtCloseTicket',
  wtMsgOverlay:'wtCloseMsgs',ticketsOverlay:'closeTickets',annOverlay:'closeAnnouncements',pmDetailOverlay:'closePmDetail'};
function wtNavShowable(s){ return !((s.co||/basketOverlay|pmDetailOverlay/.test(s.sheet||''))&&!cartSize()); }
function wtNavApply(s){
  wtNavApplying=true;
  try{
    const want=new Set(String(s.sheet||'').split(',').filter(Boolean));
    document.querySelectorAll('.overlay.on').forEach(o=>{ if(want.has(o.id)) return; const f=window[WT_CLOSE[o.id]]; if(typeof f==='function') f(); else o.classList.remove('on'); });
    if(!want.has('chat')&&document.body.classList.contains('wc-open')&&window.webChatToggle) webChatToggle(false);
    const cur=wtNavSnap();
    if(s.co==='details'){ if(cur.co!=='details') goDetails(); }
    else if(s.co==='payment'){ if(cur.co!=='payment'){ if(cur.co!=='details') goDetails(); if(wtOn('p2')) goPayment(); } }
    else if(cur.co||cur.tab!==s.tab) switchTab(s.tab);
    if(want.has('basketOverlay')&&!wtOn('basketOverlay')) openBasket();
    if(want.has('chat')&&!document.body.classList.contains('wc-open')&&window.webChatToggle) webChatToggle(true);
  }catch(e){ console.error(e); }
  setTimeout(()=>{ wtNavApplying=false; wtNavSync(); },0);
}
function wtNavInit(){
  if(wtNavOn) return;
  const h=history.state, i=(h&&h.wt&&+h.i>=0)?Math.floor(+h.i):0;
  const st=(h&&h.wt&&Array.isArray(wtSS.get(WT_NAV_KEY)))?wtSS.get(WT_NAV_KEY):[];
  wtNavStack=st.slice(0,i); wtNav={wt:1,i,tab:'catalog',co:'',sheet:''};
  const s=wtNavSnap(); wtNavReplace(Object.assign({},s,{sheet:''}));
  wtNavOn=true;
  if(s.sheet) wtNavPush(s);
  // the routers' replaceState(null, …) (deep links, login) keeps this entry's place in the site's history
  // a #link followed inside the site (its own entry, no state) becomes a step of the site's history (the view before it)
  history.replaceState=function(st2,t,u){
    if(st2==null&&history.state&&history.state.wt) st2=history.state;
    else if(st2==null){ const v=wtNavSnap(); wtNav={wt:1,i:wtNav.i+1,tab:v.tab,co:v.co,sheet:''}; wtNavStack.length=wtNav.i; wtNavStack[wtNav.i]=wtNav; wtNavSave(); st2=wtNav; }
    return wtNavRS(st2,t,u); };
  window.addEventListener('popstate',e=>{
    const s2=e.state; if(!s2||!s2.wt) return;   // a #link typed in: webRoute handles it
    if(wtNavExpect>0){ wtNavExpect--; wtNav=s2; wtNavSave(); wtNavSync(); return; }
    if(wtUploading&&s2.i<wtNav.i){ wtNavExpect++; history.go(wtNav.i-s2.i); showToast('Please wait: your receipt is still uploading.'); return; }
    const back=s2.i<wtNav.i; wtNav=s2; wtNavSave();
    // e.g. a checkout step of an order already placed, or an entry that looks just like this one: one more step back
    if(back&&s2.i>0&&(!wtNavShowable(s2)||wtNavSame(s2,wtNavSnap()))){ history.back(); return; }
    wtNavApply(s2);
  });
  new MutationObserver(ms=>{ if(ms.some(m=>m.target===document.body||(m.target.classList&&(m.target.classList.contains('overlay')||m.target.classList.contains('page'))))) wtNavSync(); })
    .observe(document.body,{attributes:true,attributeFilter:['class'],subtree:true});
}
// ── 5. the chat button: on phones it is a header icon (it covered the hero's Search, the Shop's "+" and form fields);
// on computers it floats as before; hidden during checkout everywhere.
function wtChatDock(){
  const b=document.getElementById('wcBtn'), icons=document.querySelector('.hdr .hdr-icons'); if(!b||!icons) return;
  const phone=!window.matchMedia||matchMedia('(max-width:640px)').matches;
  if(phone&&b.parentElement!==icons){ icons.insertBefore(b,document.getElementById('webAccBtn')||icons.firstChild); b.classList.add('wt-wc-hdr'); }
  else if(!phone&&b.parentElement===icons){ document.body.appendChild(b); b.classList.remove('wt-wc-hdr'); }
}
// ── 6. the Pay screen: a padded order card, and a large upload button / drop zone with the chosen files and Remove
function wtPayEnhance(){
  const body=document.getElementById('webPayBody'); if(!body) return;
  const card=body.querySelector('.card'); if(card) card.classList.add('wt-paycard');
  const f=document.getElementById('wpFile'); if(!f||document.getElementById('wtDrop')) return;
  const maxN=(WEB&&WEB.receipt_max_files)||5, maxMb=(WEB&&WEB.receipt_max_mb)||10;
  f.classList.add('wt-file-hidden');
  const z=wtEl('<label id="wtDrop" class="wt-drop" for="wpFile"><span class="wt-drop-ic">'+wtIc('upload')+'</span><span class="wt-drop-t"><b>Upload your payment receipt</b><span></span></span></label>');
  z.querySelector('.wt-drop-t span').textContent='Photos or PDF · up to '+maxN+' files, '+maxMb+' MB each';
  z.addEventListener('dragover',e=>{ e.preventDefault(); z.classList.add('wt-drag'); });
  z.addEventListener('dragleave',()=>z.classList.remove('wt-drag'));
  z.addEventListener('drop',e=>{ e.preventDefault(); z.classList.remove('wt-drag'); if(e.dataTransfer&&e.dataTransfer.files) webPickFiles({target:{files:e.dataTransfer.files,value:''}}); });
  z.addEventListener('keydown',e=>{ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); f.click(); } });
  z.tabIndex=0; z.setAttribute('role','button');
  f.parentNode.insertBefore(z,f);
  const hint=document.getElementById('wpList')&&document.getElementById('wpList').nextElementSibling; if(hint&&/up to/.test(hint.textContent)) hint.textContent='The receipt should show the amount and a transaction reference.';
  wtPayList();
}
function wtPayList(){
  const l=document.getElementById('wpList'); if(!l) return;
  l.textContent=''; l.classList.add('wt-files');
  webPayFiles.forEach((x,i)=>{ const r=wtEl('<div class="wt-file">'+wtIc('file')+'<span class="wt-file-n"></span><button type="button" class="wt-file-x">Remove</button></div>');
    r.querySelector('.wt-file-n').textContent=x.name; r.querySelector('.wt-file-x').setAttribute('aria-label','Remove '+x.name);
    r.querySelector('.wt-file-x').onclick=()=>{ webPayFiles.splice(i,1); wtPayList(); };
    l.appendChild(r); });
}
function wtAuditInit(){
  const wrap=(name,after)=>{ const f=window[name]; if(typeof f!=='function') return; window[name]=function(){ const r=f.apply(this,arguments); try{ after.apply(this,arguments); }catch(e){ console.error(e); } return r; }; };
  // the website's own wording and its session (the page's AUTH_TOK is the session it was loaded with)
  window.ordersUnavailableReason=function(){
    if(!WEB_SESSION||!WEB_SESSION.tok) return 'Please log in to continue.';
    if(!webVerified()) return 'Please confirm your email address first.';
    return null;
  };
  // B1: never the session in an address: index.html's fetch wrapper sends the CURRENT session (WEB_SESSION.tok, also after an
  // in-place re-login) in the Authorization header
  window.withAuth=function(p){ const sep=p.includes('?')?'&':'?';
    return apiBase()+p+sep+'uid='+encodeURIComponent((WEB_SESSION&&WEB_SESSION.uid)||AUTH_UID); };
  window.apiGet=async function(path){
    const reason=ordersUnavailableReason();
    // logged out: the login sheet with a note for what was asked (web_help.js's My tickets comes here too)
    if(reason){ if(!WEB_SESSION){ const t=/my_tickets/.test(path), an=/announcements/.test(path);
        wtLoginFor(t?'tickets':an?'ann':'',t?'Log in to see your tickets.':an?'Log in to see the announcements.':reason); } throw new Error(reason); }
    const resp=await fetch(withAuth(path)); const data=await resp.json().catch(()=>({}));
    if(resp.status===401){ wtSessionLost(/my_tickets/.test(path)?'tickets':/announcements/.test(path)?'ann':''); throw new Error('Please log in again to continue.'); }
    if(!resp.ok||data.ok===false) throw new Error(data.error||('HTTP '+resp.status));
    return data;
  };
  { const wa=window.webApi; window.webApi=async function(method,path){ const had=!!WEB_SESSION; const d=await wa.apply(this,arguments);
      if(d&&d._status===401&&had&&!/^(login|verify|change_password|logout|register|forgot|reset|resend_verification|oauth_|pulse|me\b|chat\b)/.test(String(path)))
        wtSessionLost(wtOn('webPayOverlay')||wtOn('pmDetailOverlay')||wtOn('p3')||wtOn('p2')?'order':'');
      return d; }; }
  { const wl=window.webLoggedIn; window.webLoggedIn=function(d){
      if(d&&d.tok&&d.verified&&AUTH_UID&&String(d.uid)===String(AUTH_UID)){   // the same customer again: nothing reloads
        WEB_SESSION={uid:d.uid,tok:d.tok,email:d.email,verified:true}; webStore(WEB_SESSION_KEY,WEB_SESSION);
        const w=wtAfterLogin; wtAfterLogin=''; wtSS.set(WT_RESUME_KEY,null); webCloseAuth(); wtResume(w,true); return;
      }
      // another account than the cart's / the checkout's: it starts with an empty cart and nothing typed (final review)
      const prev=(()=>{ try{ const c=JSON.parse(localStorage.getItem(WEB_CART_KEY)||'null'); return c&&c.uid!=null?String(c.uid):null; }catch(e){ return null; } })()||wtUid();
      if(d&&prev!=null&&String(d.uid)!==prev){ cart={}; try{ upSaved=[]; }catch(e){} const f=document.getElementById('detForms'); if(f) f.textContent='';
        wtSS.set(WT_CO_KEY,null); wtSS.set(WT_RESUME_KEY,null); wtAfterLogin=''; webStore(WEB_CART_KEY,null); wtLastUid=null; return wl.apply(this,arguments); }
      wtSaveCart(); wtSaveCheckout(); return wl.apply(this,arguments); }; }
  window.webCanOrder=function(){
    if(!WEB_SESSION){ wtLoginFor('order','Log in or create an account to place your order. Your cart is kept.'); return false; }
    if(!webVerified()){ webOpenAuth('account','Confirm your email address before ordering.'); return false; }
    return true;
  };
  { const ot=window.openTickets; window.openTickets=function(){
      if(!WEB_SESSION){ wtLoginFor('tickets','Log in to see your tickets.'); return; }
      if(!webVerified()){ webOpenAuth('account','Confirm your email address first.'); return; }
      return ot.apply(this,arguments); }; }
  window.openAnnouncements=()=>wtOpenMsgs('ann');
  window.webSaveCart=wtSaveCart; window.webRestoreCart=wtRestore;
  wrap('syncBasket',wtSaveCart);
  // after an order nothing typed is kept for the next one (final review: a second order was pre-filled, password too)
  wrap('webAfterOrder',()=>{ wtSS.set(WT_CO_KEY,null); const f=document.getElementById('detForms'); if(f) f.textContent=''; });
  { const lo=window.webLogout; window.webLogout=function(){ wtSS.set(WT_CO_KEY,null); wtSS.set(WT_RESUME_KEY,null); webStore(WEB_CART_KEY,null);
      wtLastUid=null; cart={}; return lo.apply(this,arguments); }; }
  // no Back out of the Pay sheet while a receipt is uploading (final review)
  { const sr=window.webSubmitReceipt; window.webSubmitReceipt=async function(){ wtUploading=true; try{ return await sr.apply(this,arguments); } finally{ wtUploading=false; } }; }
  document.addEventListener('input',e=>{ if(e.target&&e.target.closest&&e.target.closest('#detForms')) wtSaveCheckout(); });
  document.addEventListener('click',e=>{ if(e.target&&e.target.closest&&e.target.closest('#detForms .tbtn')) setTimeout(()=>wtSaveCheckout(),0); });
  { const op=window.webOpenPay; window.webOpenPay=async function(){ const r=await op.apply(this,arguments); try{ wtPayEnhance(); }catch(e){ console.error(e); } return r; }; }
  { const pf=window.webPickFiles; window.webPickFiles=async function(){ const r=await pf.apply(this,arguments); wtPayList(); return r; }; }
  { const si=document.getElementById('searchInput'); if(si) si.placeholder='Search subscriptions'; }
  wtChatDock(); window.addEventListener('resize',wtChatDock);
  setTimeout(()=>{ try{ wtProductOpen(); }catch(e){ console.error(e); } wtNavInit(); },0);
}
// ══ Web audit C (owner, 6 Dec 2026) ══════════════════════════════════════════════════════════════════════════════
// C5. One name per product wherever a customer reads a product's name on the website (display only: orders, the bot and
// the admin keep theirs). Only product-name fields (card and row titles, cart and summary lines, the delivered card's
// title), never free text: messages, announcements, banners and the Help sheets stay as written (final review).
const WT_NAME_FIX=[[/\b(?:Uptodate|UPTODATE|Up[ -]?To[ -]?Date|Up[ -]to[ -]date)\b/g,'UpToDate'],[/\b(?:Amboss|AMboss)\b/g,'AMBOSS'],
  [/\b(?:Boardvitals|BOARDVITALS|Board ?Vitals|Board vitals)\b/g,'BoardVitals'],[/\b(?:Mksap|MkSAP)\b/g,'MKSAP'],[/\b(?:IMD|Imd)\b/g,'iMD']];
function wtName(t){ let s=String(t==null?'':t); WT_NAME_FIX.forEach(([re,to])=>{ s=s.replace(re,to); }); return s; }
const WT_NAME_FIELDS='.rn,.wt-cat-title,.ci-name,.wt-sub-name,.wt-ps-n';
function wtNameDom(root){
  if(!root) return;
  root.querySelectorAll(WT_NAME_FIELDS).forEach(f=>wtNameText(f));
}
function wtNameText(root){
  const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,{acceptNode:n=>n.parentElement&&n.parentElement.closest('code,pre,input,textarea,script,style,.wt-field')?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT});
  const list=[]; while(w.nextNode()) list.push(w.currentNode);
  list.forEach(n=>{ const v=wtName(n.nodeValue); if(v!==n.nodeValue) n.nodeValue=v; });
}
function wtNameData(){
  try{ Object.values(IMAP).forEach(it=>{ if(it.name) it.name=wtName(it.name); if(it.fullname) it.fullname=wtName(it.fullname); }); }catch(e){}
  try{ CATALOG.forEach(c=>{ if(c.name) c.name=wtName(c.name); }); }catch(e){}
  try{ Object.keys(cart).forEach(id=>{ cart[id].name=wtName(cart[id].name); }); }catch(e){}
}
function wtLocalTime(at){   // the visitor's own time (the server's are UTC)
  const raw=String(at||''); if(!raw) return '';
  const d=new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(raw)?raw:raw.replace(' ','T')+'Z');
  if(isNaN(d)) return raw.replace('T',' ').slice(0,16);
  try{ return d.toLocaleString(undefined,{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}); }catch(e){ return d.toString().slice(0,21); }
}
// C2. Terms of Service and Refund & Guarantee Policy (texts in web_legal.js): one sheet, deep links #terms, #refunds.
// WEB_LEGAL.published (web_legal.js) switches the footer's Legal column and #terms/#refunds on. No Privacy Policy (owner,
// 7 Dec 2026): #privacy always opens web_login.js's own privacy note, whatever the switch says.
function wtLegalOn(){ return typeof WEB_LEGAL!=='undefined'&&WEB_LEGAL.published===true; }
function wtOpenLegal(kind){
  const L=wtLegalOn()&&WEB_LEGAL[kind]; if(!L) return;
  let o=document.getElementById('wtLegalOverlay');
  if(!o){ o=wtEl('<div class="overlay" id="wtLegalOverlay" onclick="if(event.target===this)wtCloseLegal()"><div class="sheet wt-legal" role="dialog" aria-labelledby="wtLegalTitle">'
      +'<div class="sheet-handle"></div><div class="sheet-title" id="wtLegalTitle"></div><div class="wt-legal-body" id="wtLegalBody"></div></div></div>');
    document.body.appendChild(o); }
  document.getElementById('wtLegalTitle').textContent=L.title;
  const b=document.getElementById('wtLegalBody'); b.textContent='';
  const up=document.createElement('p'); up.className='wt-legal-up'; up.textContent='Last updated: '+(WEB_LEGAL.updated||''); b.appendChild(up);
  L.sections.forEach(sec=>{ const h=document.createElement('h3'); h.textContent=sec[0]; b.appendChild(h);
    sec.slice(1).forEach(t=>{ const p=document.createElement('p'); p.textContent=t; b.appendChild(p); }); });
  const c=wtEl('<div class="wt-legal-contact">'+wtContactLinks()+'</div>'); b.appendChild(c);
  const nav=document.createElement('p'); nav.className='wt-legal-nav';
  [['terms','Terms of Service'],['refunds','Refund & Guarantee Policy']].filter(x=>x[0]!==kind).forEach(x=>{
    const a=document.createElement('button'); a.type='button'; a.textContent=x[1]; a.onclick=()=>wtOpenLegal(x[0]); nav.appendChild(a); });
  b.appendChild(nav);
  b.scrollTop=0; o.classList.add('on');
}
function wtCloseLegal(){ const o=document.getElementById('wtLegalOverlay'); if(o) o.classList.remove('on'); }
// C1. Phones: the order at the top of the Payment step (items, quantities, total) with "Change" back to the cart.
function wtPaySummary(){
  const p3=document.getElementById('p3'); if(!p3) return;
  let box=document.getElementById('wtPaySum'); if(box) box.remove();
  const items=Object.entries(cart); if(!items.length) return;
  const long=items.length>3;
  box=wtEl('<section id="wtPaySum" class="wt-paysum" aria-label="Your order">'+(long?'<details><summary></summary><ul></ul></details>':'<div class="wt-paysum-h"></div><ul></ul>')
    +'<div class="wt-paysum-t"><span>Total</span><b></b></div><button type="button" class="wt-paysum-ch">Change</button></section>');
  const head=long?box.querySelector('summary'):box.querySelector('.wt-paysum-h');
  head.textContent='Your order · '+items.reduce((n,[,i])=>n+i.qty,0)+' items';
  const ul=box.querySelector('ul');
  items.forEach(([id,i])=>{ const li=wtEl('<li><span class="wt-ps-n"></span><span class="wt-ps-p"></span></li>');
    li.querySelector('.wt-ps-n').textContent=wtName(i.name)+(i.qty>1?' × '+i.qty:'');
    li.querySelector('.wt-ps-p').textContent='$'+(i.price*i.qty).toFixed(2); ul.appendChild(li); });
  box.querySelector('.wt-paysum-t b').textContent='$'+(typeof effectiveTotal==='function'?effectiveTotal():cartTotal()).toFixed(2);
  box.querySelector('.wt-paysum-ch').onclick=()=>{ switchTab(wtNav.tab||'catalog'); openBasket(); };
  const head2=p3.querySelector('.wt-co-head'); p3.insertBefore(box,head2?head2.nextSibling:p3.firstChild);
}
// C4. Finding things: synonyms that feed the search, and a way to ask when nothing matches.
const WT_SYN={uworld:'imd',usmleworld:'imd',uworldqbank:'imd',utd:'uptodate',uptodat:'uptodate',ambossqbank:'amboss',ambossqbanks:'amboss',
  mksap20:'mksap',acp:'mksap',acpmksap:'mksap',boardvitals:'boardvitals',dynamed:'dynamed',dynamedex:'dynamed',dynamedplus:'dynamed',
  lexi:'lexicomp',lexicomp:'lexicomp',lexicompmobile:'lexicomp',bmj:'bmj',bestpractice:'bmj best practice'};
function wtSynonym(q){ const k=String(q||'').toLowerCase().replace(/[^a-z0-9]/g,''); return WT_SYN[k]||''; }
function wtNoResults(q){
  const r=document.getElementById('searchResults'); if(!r) return;
  const e=r.querySelector('.search-empty'); if(!e||e.querySelector('.wt-ask-us')) return;
  const w=(WEB&&WEB.whatsapp)||'', t=(WEB&&WEB.telegram)||'';
  const box=wtEl('<div class="wt-ask-us"><b>Can’t find it?</b><span>Ask us and we’ll check if we can get it for you.</span><div class="wt-ask-row"></div></div>');
  const row=box.querySelector('.wt-ask-row');
  if(w){ const a=document.createElement('a'); a.className='wt-ask-btn wt-ask-wa'; a.target='_blank'; a.rel='noopener';
    a.href='https://wa.me/'+encodeURIComponent(w)+'?text='+encodeURIComponent('Hello, do you have '+String(q).trim()+'?');
    a.innerHTML=webBrandIcon('wa')+'<span>Ask on WhatsApp</span>'; row.appendChild(a); }
  if(t&&/^https:\/\//.test(t)){ const a=document.createElement('a'); a.className='wt-ask-btn wt-ask-tg'; a.target='_blank'; a.rel='noopener'; a.href=t;
    a.innerHTML=webBrandIcon('tg')+'<span>Ask on Telegram</span>'; row.appendChild(a); }
  e.appendChild(box);
}
function wtFindDock(){   // computers: the search and the popular chips above the banner; phones: the banner first
  const hero=document.getElementById('wtHero'), form=hero&&hero.querySelector('.wt-search'); if(!form) return;
  const chips=hero.querySelector('.wt-qchips'), top=hero.querySelector('.wt-ad-top');
  const wide=window.matchMedia&&matchMedia('(min-width:900px)').matches;
  let dock=document.getElementById('wtFindTop');
  if(wide&&top){
    if(!dock){ dock=wtEl('<div id="wtFindTop" class="wt-wrap wt-find-top"></div>'); hero.insertBefore(dock,top); }
    if(form.parentElement!==dock){ dock.appendChild(form); if(chips) dock.appendChild(chips); }
  }else if(dock&&form.parentElement===dock){
    const lede=hero.querySelector('.wt-lede'); lede.after(form); if(chips) form.after(chips);
  }
}
// C6. Every sheet: a visible ×, Escape closes it, focus stays inside while it is open and goes back to what opened it.
let wtA11yOpen=[], wtA11yFrom={};
function wtTopSheet(){ const o=[...document.querySelectorAll('.overlay.on')]; return o.length?o[o.length-1]:null; }
function wtCloseSheet(o){ const f=window[(typeof WT_CLOSE!=='undefined'&&WT_CLOSE[o.id])||(o.id==='wtLegalOverlay'?'wtCloseLegal':'')]; if(typeof f==='function') f(); else o.classList.remove('on'); }
function wtA11ySync(){
  const now=[...document.querySelectorAll('.overlay.on')].map(o=>o.id);
  now.filter(id=>!wtA11yOpen.includes(id)).forEach(id=>{
    const o=document.getElementById(id), sh=o&&o.querySelector('.sheet'); if(!sh) return;
    wtA11yFrom[id]=document.activeElement&&document.activeElement!==document.body?document.activeElement:null;
    sh.setAttribute('role',sh.getAttribute('role')||'dialog'); sh.setAttribute('aria-modal','true'); sh.tabIndex=-1;
    if(!sh.querySelector(':scope > .wt-x')){ const x=document.createElement('button'); x.type='button'; x.className='wt-x'; x.setAttribute('aria-label','Close');
      x.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
      x.onclick=()=>wtCloseSheet(o); sh.insertBefore(x,sh.firstChild); }
    setTimeout(()=>{ if(o.classList.contains('on')&&!sh.contains(document.activeElement)) try{ sh.focus({preventScroll:true}); }catch(e){} },30);
  });
  wtA11yOpen.filter(id=>!now.includes(id)).forEach(id=>{ const f=wtA11yFrom[id]; delete wtA11yFrom[id];
    if(f&&document.contains(f)&&!wtTopSheet()) try{ f.focus({preventScroll:true}); }catch(e){} });
  wtA11yOpen=now;
}
function wtA11yKeys(e){
  const o=wtTopSheet();
  if(e.key==='Escape'){
    if(o){ e.preventDefault(); e.stopPropagation(); wtCloseSheet(o); return; }
    if(document.body.classList.contains('wc-open')&&window.webChatToggle){ e.preventDefault(); webChatToggle(false); }
    return;
  }
  if(e.key!=='Tab'||!o) return;
  const sh=o.querySelector('.sheet')||o;
  const f=[...sh.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select,textarea,[tabindex]:not([tabindex="-1"]),summary')]
    .filter(el=>el.offsetParent!==null||el===document.activeElement);
  if(!f.length){ e.preventDefault(); sh.focus(); return; }
  const first=f[0], last=f[f.length-1];
  if(!sh.contains(document.activeElement)){ e.preventDefault(); (e.shiftKey?last:first).focus(); }
  else if(e.shiftKey&&(document.activeElement===first||document.activeElement===sh)){ e.preventDefault(); last.focus(); }
  else if(!e.shiftKey&&document.activeElement===last){ e.preventDefault(); first.focus(); }
}
function wtAuditCInit(){
  const wrap=(name,after)=>{ const f=window[name]; if(typeof f!=='function') return; window[name]=function(){ const r=f.apply(this,arguments); try{ after.apply(this,arguments); }catch(e){ console.error(e); } return r; }; };
  document.title='Medic Accounts — UpToDate, AMBOSS, iMD subscriptions';
  // C5: names
  wtNameData(); ['catSec','tabs','tabsMore','pShop','pToolkit'].forEach(id=>wtNameDom(document.getElementById(id)));
  wrap('wtSubsDraw',()=>document.querySelectorAll('#pPending .wt-sub-name,#pPending .wn').forEach(e=>{ e.textContent=wtName(e.textContent); }));
  wrap('wtDrawCard',body=>{ if(body) body.querySelectorAll('.wt-card-head b,.wt-f-sub').forEach(e=>{ e.textContent=wtName(e.textContent); }); });
  wrap('renderBasket',()=>document.querySelectorAll('#basketItems .ci').forEach(r=>{ const n=r.querySelector('.ci-name'), x=r.querySelector('.rm');
    if(n) n.textContent=wtName(n.textContent); if(x&&n){ x.setAttribute('aria-label','Remove '+n.textContent); x.title='Remove'; } }));
  // C1
  wrap('buildPaymentPage',wtPaySummary);
  { const ad=window.applyDiscountCode; if(typeof ad==='function') window.applyDiscountCode=async function(){ const r=await ad.apply(this,arguments); try{ if(wtOn('p3')) wtPaySummary(); }catch(e){} return r; }; }
  // C4
  { const ps=window.performSearch; window.performSearch=function(q){ const m=wtSynonym(q); const r=ps.call(this,m||q);
      try{ wtNameDom(document.getElementById('searchResults')); if(String(q||'').trim()) wtNoResults(q); }catch(e){ console.error(e); } return r; }; }
  wtFindDock(); window.addEventListener('resize',wtFindDock);
  // C2: the footer's Legal column; #terms, #refunds; #shop (C6); malformed #verify= / #reset= links (C6)
  const foot=document.querySelector('#webFoot .wt-foot-grid');
  if(wtLegalOn()&&foot&&!document.getElementById('wtFootLegal')) foot.appendChild(wtEl('<nav class="wt-foot-col" id="wtFootLegal" aria-label="Legal"><b>Legal</b>'
    +'<button type="button" onclick="wtOpenLegal(\'terms\')">Terms of Service</button>'
    +'<button type="button" onclick="wtOpenLegal(\'refunds\')">Refund &amp; Guarantee Policy</button>'
    +'<button type="button" onclick="webOpenAuth(\'privacy\')">Privacy</button></nav>'));   // web_login.js's own note (24 Dec 2026)
  { const wr=window.wlRoute; window.wlRoute=function(h){
      const m=/^#(terms|refunds)$/.exec(h||''); if(m&&wtLegalOn()){ wtOpenLegal(m[1]); return true; }
      if(h==='#shop'){ wtGo('shop'); return true; }
      const bad=/^#(verify|reset)=/.exec(h||'');
      if(bad){ webAuthToken='';
        if(bad[1]==='reset') webOpenAuth('forgot','This link is invalid or has expired. Enter your email and we’ll send you a new one.');
        else webOpenAuth(WEB_SESSION?'account':'login',WEB_SESSION?'This link is invalid or has expired. You can send a new confirmation link below.':'This link is invalid or has expired. Log in and we’ll offer to send you a new confirmation link.');
        return true; }
      return typeof wr==='function'?wr.apply(this,arguments):false; }; }
  // C6
  document.addEventListener('keydown',wtA11yKeys,true);
  new MutationObserver(ms=>{ if(ms.some(m=>m.target.classList&&m.target.classList.contains('overlay'))) wtA11ySync(); })
    .observe(document.body,{attributes:true,attributeFilter:['class'],subtree:true});
  // C3: the first banner picture first
  { const im=document.querySelector('#wtHero .wt-ad-img img'); if(im){ im.loading='eager'; im.setAttribute('fetchpriority','high'); } }
}

// ══ 📈 Website stats (owner, 7 Dec 2026) ══════════════════════════════════════════════════════════════════════════
// The visit and the shop's steps (a category opened, added to cart, checkout's Details step, the Payment step) are sent
// to our own server (POST /api/web/ev, same origin): no cookies, no storage, no third party, nothing about the person
// (the server keeps counts and a hash that changes every day). The referrer's host name only, never its URL. Fire and
// forget: a failure is ignored and nothing waits for it. Website only (this file); the Mini App never sends any.
// fetch(keepalive) rather than navigator.sendBeacon: the page's Referrer-Policy (no-referrer) gives a no-cors beacon the
// Origin "null", so the server couldn't tell our page from another site's; a same-origin fetch carries the real Origin.
let wtStatN=0, wtStatLive=false;
function wtStat(e,extra){
  try{
    if(!WEB_MODE||window.__PREVIEW__||wtStatN>=300) return; wtStatN++;   // 👁 never from the admin panel's preview (G11)
    const d=Object.assign({e:e},extra||{});
    if(navigator.webdriver) d.wd=1;   // a page driven by automation: not a person
    fetch('/api/web/ev',{method:'POST',body:JSON.stringify(d),headers:{'Content-Type':'application/json'},keepalive:true,
      credentials:'omit',cache:'no-store'}).catch(()=>{});
  }catch(err){}
}
function wtStatsInit(){
  if(!WEB_MODE) return;
  let r='', u='';
  try{ if(document.referrer) r=new URL(document.referrer).hostname||''; }catch(e){}
  try{ u=new URLSearchParams(location.search).get('utm_source')||''; }catch(e){}
  wtStat('pv',{r:r.slice(0,100),u:u.slice(0,40),tp:(navigator.maxTouchPoints||0)>1&&/Macintosh/.test(navigator.userAgent)?1:0});
  const after=(name,fn)=>{ const f=window[name]; if(typeof f!=='function') return;
    window[name]=function(){ const res=f.apply(this,arguments); try{ if(wtStatLive) fn.apply(this,arguments); }catch(e){} return res; }; };
  after('switchCat',id=>{ if(id) wtStat('view',{k:String(id)}); });
  after('switchTab',name=>{ if(name==='shop') wtStat('view',{k:'shop'}); });
  after('addItem',id=>{ if(id&&cart[id]) wtStat('cart',{k:String(id)}); });
  let lastPage='';
  after('showPage',id=>{ if(id===lastPage) return; lastPage=id;
    if(id==='p2') wtStat('checkout'); else if(id==='p3') wtStat('pay'); });
  // the saved cart / checkout put back on load (webRestoreCart, web audit A) are not new steps
  setTimeout(()=>{ wtStatLive=true; },0);
}
