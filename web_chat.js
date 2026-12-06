// 🌐 Website chat widget (owner, 1–2 Dec 2026). Served only by the website: _web_page_html puts it in <head>, before
// index.html's own script, whose webInit() calls webChatInit(). The Telegram Mini App never loads it.
// ══ 🌐 Website chat (owner, 1–2 Dec 2026) ═════════════════════════════════════════════════════════════════════
// Only on the website and only when WEB.chat (WEB_CHAT_ENABLED on the shop). Logged-in customers (a confirmed email,
// Google, or a Telegram login: owner, 6 Dec 2026) chat with our AI assistant (the support chatbot answers through
// the shop); a hand-over goes to an admin, whose
// reply shows up here. Every message is set with textContent; only medicaccounts.app and wa.me links become links.
// Polling: every 1.5 s while an answer is on the way (90 s at most), every 10 s while the panel is open; while it is
// closed, web_theme.js's light check (wtPulse, every 45 s while the page is visible) brings the unread count, so the red
// dot shows on the chat button when a reply comes (owner, 6 Dec 2026).
// The official WhatsApp and Telegram logos in their brand colours (owner, 6 Dec 2026): the brands' own glyphs (the Simple
// Icons "whatsapp" and "telegram" paths), WhatsApp white on its #25D366 circle, Telegram's white paper plane on #26A5E4,
// for the chat header and the Help page's contact rows (web_theme.js uses them too).
const WEB_WA_PATH='M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z';
const WEB_TG_PATH='M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z';
const WEB_BRAND_SVG={
  wa:'<circle cx="12" cy="12" r="12" fill="#25D366"/><path fill="#fff" transform="translate(5 5) scale(.5833)" d="'+WEB_WA_PATH+'"/>',
  tg:'<circle cx="12" cy="12" r="11.6" fill="#fff"/><path fill="#26A5E4" d="'+WEB_TG_PATH+'"/>'
};
function webBrandIcon(n,cls){ return '<svg class="web-brand'+(cls?' '+cls:'')+'" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">'+(WEB_BRAND_SVG[n]||'')+'</svg>'; }
const WC_GREETING='Hi! Ask me about our subscriptions, prices, payment or your order.';
let wcOpen=false, wcMsgs=[], wcLast=0, wcPending=false, wcPendingSince=0, wcState='bot', wcLeft=null, wcTimer=null,
    wcLoaded=false, wcBusy=false, wcRetry=null, wcLocal=[], wcUnread=0, wcMax=1000;
function webChatInit(){
  if(!WEB||!WEB.chat) return;
  const b=document.createElement('button'); b.id='wcBtn'; b.type='button'; b.setAttribute('aria-label','Chat with us'); b.title='Chat with us';
  b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg><span class="wc-badge" id="wcBadge"></span>';
  b.onclick=()=>webChatToggle(true);   // every login, Telegram too, gets this panel (owner, 6 Dec 2026)
  document.body.appendChild(b);
  const p=document.createElement('div'); p.id='wcPanel'; p.setAttribute('role','dialog'); p.setAttribute('aria-label','Chat with Medic Accounts');
  const w=(WEB&&WEB.whatsapp)||'', tg=webChatTgUrl();
  p.innerHTML='<div class="wc-head"><div class="wc-av" aria-hidden="true"><img src="'+((typeof LOGOS!=='undefined'&&LOGOS.botIcon)||'img/bot-icon.jpg')+'" alt="" width="38" height="38"></div><div class="wc-ht"><b>Medic Accounts assistant</b><span id="wcSub">AI assistant, supervised by our admins</span></div>'
    +(w?'<a class="wc-wa" id="wcWa" href="https://wa.me/'+encodeURIComponent(w)+'" target="_blank" rel="noopener" aria-label="WhatsApp" title="WhatsApp"><span class="wc-ic" aria-hidden="true">'+webBrandIcon('wa')+'</span><span class="wc-lb">WhatsApp</span></a>':'')
    +(tg?'<a class="wc-wa" id="wcTg" target="_blank" rel="noopener" aria-label="Telegram" title="Telegram"><span class="wc-ic" aria-hidden="true">'+webBrandIcon('tg')+'</span><span class="wc-lb">Telegram</span></a>':'')
    +'<button class="wc-x" type="button" aria-label="Close the chat" onclick="webChatToggle(false)">✕</button></div>'
    +'<div class="wc-body" id="wcBody" aria-live="polite"></div>'
    +'<div class="wc-foot" id="wcFoot"><div class="wc-row"><textarea id="wcIn" rows="1" maxlength="1000" placeholder="Type your message…" aria-label="Your message"></textarea>'
    +'<button class="wc-send" id="wcSend" type="button">Send</button></div><div class="wc-meta"><span id="wcLeftTx"></span><span id="wcCount"></span></div></div>';
  if(tg){ const t=p.querySelector('#wcTg'); if(t) t.href=tg; }   // set as a property: never parsed as HTML
  document.body.appendChild(p);
  const ta=document.getElementById('wcIn');
  ta.addEventListener('keydown',e=>{ if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){ e.preventDefault(); webChatSend(); } });
  ta.addEventListener('input',()=>{ ta.style.height='auto'; ta.style.height=Math.min(132,ta.scrollHeight)+'px'; webChatMeta(); });
  document.getElementById('wcSend').onclick=()=>webChatSend();
  document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&wcOpen) webChatToggle(false); });
  webChatSetUnread(WEB_ME&&WEB_ME.chat_unread);
  let was=false; try{ was=JSON.parse(localStorage.getItem('medic_web_chat_open')||'false'); }catch(e){}
  if(was) webChatToggle(true);
}
function webChatSetUnread(n){
  wcUnread=Math.max(0,+n||0);
  const b=document.getElementById('wcBadge'); if(!b) return;
  b.textContent=wcUnread>99?'99+':String(wcUnread); b.classList.toggle('vis',wcUnread>0&&!wcOpen);
  const btn=document.getElementById('wcBtn'); if(btn) btn.setAttribute('aria-label',wcUnread>0?'Chat with us ('+wcUnread+' new)':'Chat with us');
}
function webChatToggle(open){
  const p=document.getElementById('wcPanel'); if(!p) return;
  wcOpen=!!open; p.classList.toggle('on',wcOpen); document.body.classList.toggle('wc-open',wcOpen);
  webStore('medic_web_chat_open',wcOpen?true:null);
  clearTimeout(wcTimer); wcTimer=null;
  if(!wcOpen){ webChatSetUnread(wcUnread); return; }
  webChatSetUnread(0);
  webChatDraw();
  if(WEB_SESSION&&webVerified()){ webChatPoll(); setTimeout(()=>{ const t=document.getElementById('wcIn'); if(t&&window.innerWidth>=900) t.focus(); },60); }
}
function webChatLinkify(el,text){   // text nodes, plus <a> only for our own site and WhatsApp
  const re=/https:\/\/(?:www\.)?(?:medicaccounts\.app|wa\.me)(?:\/[^\s<>"']*)?/g; let i=0, m;
  text=String(text||'');
  while((m=re.exec(text))){
    if(m.index>i) el.appendChild(document.createTextNode(text.slice(i,m.index)));
    const url=m[0].replace(/[.,!?)]+$/,''); const a=document.createElement('a'); a.href=url; a.target='_blank'; a.rel='noopener'; a.textContent=url;
    el.appendChild(a); i=m.index+url.length; re.lastIndex=i;
  }
  if(i<text.length) el.appendChild(document.createTextNode(text.slice(i)));
}
function webChatGate(body,foot){
  foot.style.display='none';
  const g=document.createElement('div'); g.className='wc-gate';
  if(!WEB_SESSION){
    g.innerHTML='<b>Log in to chat with our assistant</b>Ask about our subscriptions, prices, payment or your order.'
      +'<button class="w-cta" type="button" id="wcLogin">Log in</button><button class="wc-alt" type="button" id="wcReg">Create an account</button>';
    body.appendChild(g);
    document.getElementById('wcLogin').onclick=()=>{ webChatToggle(false); webOpenAuth('login','Log in to chat with our assistant.'); };
    document.getElementById('wcReg').onclick=()=>{ webChatToggle(false); webOpenAuth('register'); };
  } else {
    g.innerHTML='<b>Confirm your email first</b>Open the link we emailed you, then come back to chat.'
      +'<button class="w-cta" type="button" id="wcVerify">Resend the link</button>';
    body.appendChild(g);
    document.getElementById('wcVerify').onclick=()=>{ webChatToggle(false); webOpenAuth('account','Confirm your email address first: open the link we emailed you.'); };
  }
  if(WEB&&WEB.whatsapp){ const a=document.createElement('a'); a.className='wc-alt'; a.href='https://wa.me/'+encodeURIComponent(WEB.whatsapp);
    a.target='_blank'; a.rel='noopener'; a.textContent='Or message us on WhatsApp'; a.style.textDecoration='none'; g.appendChild(a); }
  const tg=webChatTgUrl();   // the owner, 1 Dec 2026: Telegram next to WhatsApp
  if(tg){ const a=document.createElement('a'); a.className='wc-alt'; a.href=tg; a.target='_blank'; a.rel='noopener';
    a.textContent='Or message us on Telegram'; a.style.textDecoration='none'; g.appendChild(a); }
}
// The website's Telegram contact (WEB.telegram, from WEB_TELEGRAM_URL): only an https://t.me/ link is used.
function webChatTgUrl(){ const t=String((WEB&&WEB.telegram)||''); return /^https:\/\/t\.me\/[A-Za-z0-9_]{3,64}$/.test(t)?t:''; }
function webChatDraw(){
  const body=document.getElementById('wcBody'), foot=document.getElementById('wcFoot'), sub=document.getElementById('wcSub');
  if(!body) return;
  sub.textContent=wcState==='admin'?'An admin is replying':(wcState==='waiting_admin'?'Waiting for an admin':'AI assistant, supervised by our admins');
  sub.className=wcState==='bot'?'':'wc-wait';
  body.textContent='';
  if(!WEB_SESSION||!webVerified()){ webChatGate(body,foot); return; }
  foot.style.display='';
  const bubble=(cls,text,who)=>{ const d=document.createElement('div'); d.className=cls;
    if(who){ const w=document.createElement('span'); w.className='wc-who'; w.textContent=who; d.appendChild(w); }
    const t=document.createElement('span'); webChatLinkify(t,text); d.appendChild(t); body.appendChild(d); return d; };
  bubble('wc-m',WC_GREETING);
  if(!wcLoaded){ const s=document.createElement('div'); s.className='wc-sys'; s.textContent='Loading…'; body.appendChild(s); }
  wcMsgs.forEach(m=>{
    if(m.from==='me') bubble('wc-m me',m.text);
    else if(m.from==='admin') bubble('wc-m admin',m.text,'Admin');
    else if(m.from==='bot') bubble('wc-m',m.text);
    else { const s=document.createElement('div'); s.className='wc-sys'; webChatLinkify(s,m.text); body.appendChild(s); }
  });
  wcLocal.forEach(l=>{ const s=document.createElement('div'); s.className='wc-sys err'; s.textContent=l.text;
    if(l.retry){ const r=document.createElement('button'); r.type='button'; r.textContent='Tap to retry'; r.onclick=()=>webChatSend(true); s.appendChild(document.createTextNode(' ')); s.appendChild(r); }
    body.appendChild(s); });
  if(wcPending){ const t=document.createElement('div'); t.className='wc-typing'; t.setAttribute('aria-label','The assistant is typing'); t.innerHTML='<i></i><i></i><i></i>'; body.appendChild(t);
    if(Date.now()-wcPendingSince>45000){ const s=document.createElement('div'); s.className='wc-sys'; s.textContent='Still working on it…'; body.appendChild(s); } }
  body.scrollTop=body.scrollHeight;
  webChatMeta();
}
function webChatMeta(){
  const ta=document.getElementById('wcIn'), c=document.getElementById('wcCount'), l=document.getElementById('wcLeftTx'), s=document.getElementById('wcSend');
  if(!ta) return;
  const n=ta.value.length; c.textContent=n>=800?n+' / '+wcMax:'';
  l.textContent=(wcLeft!=null&&wcLeft<=5)?(wcLeft===0?'No messages left today':wcLeft+' message'+(wcLeft===1?'':'s')+' left today'):'';
  s.disabled=wcBusy||!ta.value.trim()||wcLeft===0;
}
async function webChatPoll(){
  clearTimeout(wcTimer); wcTimer=null;
  if(!wcOpen||!WEB_SESSION||!webVerified()) return;
  const d=await webApi('GET','chat?seen=1'+(wcLast?'&after='+wcLast:''));
  if(d.ok){
    wcLoaded=true;
    (d.messages||[]).forEach(m=>{ if(!wcMsgs.some(x=>x.id===m.id)) wcMsgs.push(m); if(m.id>wcLast) wcLast=m.id; });
    if(d.pending&&!wcPending) wcPendingSince=Date.now();
    wcPending=!!d.pending; wcState=d.state||'bot'; wcLeft=(d.left_today!=null)?+d.left_today:wcLeft; wcMax=+d.max_chars||1000;
    webChatSetUnread(0); webChatDraw();
  } else if(d._status===401){ webChatDraw(); return; }
  if(!wcOpen) return;
  const fast=wcPending&&Date.now()-wcPendingSince<90000;
  wcTimer=setTimeout(webChatPoll,fast?1500:10000);
}
async function webChatSend(retry){
  const ta=document.getElementById('wcIn'); if(!ta||wcBusy) return;
  let text, cid;
  if(retry&&wcRetry){ text=wcRetry.text; cid=wcRetry.cid; }
  else { text=ta.value.trim(); if(!text) return; cid='c'+Date.now().toString(36)+Math.random().toString(36).slice(2,10); }
  if(text.length>wcMax){ wcLocal=[{text:'Messages can be at most '+wcMax+' characters. Please shorten it.'}]; webChatDraw(); return; }
  wcBusy=true; wcLocal=[]; webChatMeta();
  const d=await webApi('POST','chat_send',{text:text,client_id:cid});
  wcBusy=false;
  if(d.ok){
    wcRetry=null; if(ta.value.trim()===text){ ta.value=''; ta.style.height='auto'; }
    if(!wcMsgs.some(x=>x.id===d.id)) wcMsgs.push({id:d.id,from:'me',text:text});
    wcPending=true; wcPendingSince=Date.now(); if(d.left_today!=null) wcLeft=+d.left_today;
    webChatDraw(); clearTimeout(wcTimer); wcTimer=setTimeout(webChatPoll,1500);
  } else if(!d._status){            // no answer from the server: keep the text, same client_id on retry
    wcRetry={text:text,cid:cid}; wcLocal=[{text:'Couldn\'t send your message.',retry:true}]; webChatDraw();
  } else {
    wcRetry=null;
    if(d._status===401){ webChatDraw(); return; }
    wcLocal=[{text:d.error||'Your message could not be sent.'}];
    if(d._status===429&&/limit/.test(d.error||'')) wcLeft=0;
    webChatDraw();
  }
}
