// 🌐 Website chat widget (owner, 1–2 Dec 2026). Served only by the website: _web_page_html puts it in <head>, before
// index.html's own script, whose webInit() calls webChatInit(). The Telegram Mini App never loads it.
// ══ 🌐 Website chat (owner, 1–2 Dec 2026) ═════════════════════════════════════════════════════════════════════
// Only on the website and only when WEB.chat (WEB_CHAT_ENABLED on the shop). Logged-in customers with a confirmed
// email chat with our AI assistant (the support chatbot answers through the shop); a hand-over goes to an admin, whose
// reply shows up here. Every message is set with textContent; only medicaccounts.app and wa.me links become links.
// Polling: every 1.5 s while an answer is on the way (90 s at most), every 10 s while the panel is open, never while
// it is closed (the unread count comes with /me and /inbox).
const WC_GREETING='Hi! Ask me about our subscriptions, prices, payment or your order.';
let wcOpen=false, wcMsgs=[], wcLast=0, wcPending=false, wcPendingSince=0, wcState='bot', wcLeft=null, wcTimer=null,
    wcLoaded=false, wcBusy=false, wcRetry=null, wcLocal=[], wcUnread=0, wcMax=1000;
function webChatInit(){
  if(!WEB||!WEB.chat) return;
  // A Telegram login chats in Telegram (slice T): the same button opens our chatbot there (owner, 2 Dec 2026).
  const b=document.createElement('button'); b.id='wcBtn'; b.type='button'; b.setAttribute('aria-label','Chat with us'); b.title='Chat with us';
  b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg><span class="wc-badge" id="wcBadge"></span>';
  b.onclick=()=>{ if(webChatInTelegram()){ window.open(webChatBotUrl(),'_blank','noopener'); return; } webChatToggle(true); };
  document.body.appendChild(b);
  const p=document.createElement('div'); p.id='wcPanel'; p.setAttribute('role','dialog'); p.setAttribute('aria-label','Chat with Medic Accounts');
  const w=(WEB&&WEB.whatsapp)||'', tg=webChatTgUrl();
  p.innerHTML='<div class="wc-head"><div class="wc-av" aria-hidden="true">🤖</div><div class="wc-ht"><b>Medic Accounts assistant</b><span id="wcSub">AI assistant, supervised by our admins</span></div>'
    +(w?'<a class="wc-wa" id="wcWa" href="https://wa.me/'+encodeURIComponent(w)+'" target="_blank" rel="noopener" aria-label="WhatsApp" title="WhatsApp"><span class="wc-ic" aria-hidden="true">💬</span><span class="wc-lb">WhatsApp</span></a>':'')
    +(tg?'<a class="wc-wa" id="wcTg" target="_blank" rel="noopener" aria-label="Telegram" title="Telegram"><span class="wc-ic" aria-hidden="true">✈️</span><span class="wc-lb">Telegram</span></a>':'')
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
  if(was&&!webChatInTelegram()) webChatToggle(true);
}
function webChatInTelegram(){ return !!(WEB_ME&&WEB_ME.chat===false); }
function webChatBotUrl(){ const u=String((WEB&&WEB.chatbot)||''); return /^https:\/\/t\.me\/[A-Za-z0-9_]{5,32}$/.test(u)?u:'https://t.me/MedicAccounts_chatbot'; }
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
