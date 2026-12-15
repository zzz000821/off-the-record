const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const apiOrigin = location.hostname === 'zzz000821.github.io'
  ? 'https://off-the-record-geq.pages.dev'
  : location.origin;
const themes = [{name:'Judgement / Courage',note:'On being seen, holding back, and finding your voice.',prompts:['What if nobody could judge you — what would you dare to say?','What if being wrong was a beginning, rather than a failure?','What if you could show the part of yourself you usually hold back?']},{name:'Comparison',note:'On other people’s paths, and making room for your own.',prompts:['What if you stopped measuring yourself against others?','What if success had no audience — what would it look like to you?','What if you could move at your own pace, without falling behind?']},{name:'RCA / Making',note:'On unfinished ideas, experimentation, and the freedom to make.',prompts:['What if your creative process didn’t need to be justified?','What if you could make something without a grade, a deadline, or a crit?','What if the work you never show anyone became your starting point?']}];
$('#wall-art').src = $('.hero-art img').src;

// Project the four painted-panel corners onto a rectangle. Coordinates are
// normalized by the photo width so the crop works at any display size.
const [xx, xy, tx, yx, yy, ty, px, py] = [1.0526828819, -0.0426460016, -0.0311091359, 0.0074256096, 1.0395853371, -0.0972754851, -0.0107012979, -0.0792355648];
const artworkObserver = new ResizeObserver((changes) => {
  for (const {target, contentRect} of changes) {
    const {width} = contentRect;
    if (!width) continue;
    const matrix = [xx,yx,0,px/width, xy,yy,0,py/width, 0,0,1,0, tx*width,ty*width,0,1];
    target.firstElementChild.style.transform = `matrix3d(${matrix.join(',')})`;
  }
});
$$('.artwork-crop').forEach((element) => artworkObserver.observe(element));
const storageKey = 'off-the-record-private-v1';
let entries = [];
let publicCards = [];
let listRequest = 0;
try {
  const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
  if (Array.isArray(saved)) entries = saved;
} catch {}

async function api(path, options = {}) {
  const response = await fetch(new URL('/api/' + path, apiOrigin), {cache:'no-store', ...options});
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'Please try again.');
  return body;
}
function send(path, data) {
  return api(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
}
async function loadWall() {
  const request = ++listRequest;
  try {
    const data = await api('cards');
    if (request !== listRequest) return false;
    publicCards = data.cards;
    return true;
  } catch {
    if (request === listRequest) $('#wall-status').textContent = 'Could not load postcards. Please refresh the page.';
    return false;
  }
}

let theme = 0, question = 0, mode = 'text', filter = 'all';
let strokes = [], activeStroke, ink = '#24211e', audioData = '';
let recorder, recordingTimer, requestingAudio = false;
const drafts = new Map();
const drawing = $('#drawing'), ctx = drawing.getContext('2d');
const consent = $('#consent');
const status = (message) => { $('#status').textContent = message; };

async function route() {
  const anchor = location.hash.slice(1);
  const directCard = anchor.startsWith("card/") ? anchor.slice(5) : null;
  const id = directCard ? "explore" : ['home','write','explore'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home';
  $$('.page').forEach((page) => { page.hidden = page.id !== id; });
  $$('.top a').forEach((link) => {
    if (link.hash === '#' + id) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  });
  window.scrollTo(0,0);
  if (id === 'home' || id === 'explore') {
    if (!await loadWall() || location.hash.slice(1) !== anchor) return;
    if (id === 'home') renderHeroCards();
    else {
      renderCards();
      if (directCard) {
        const index = publicCards.findIndex(card => card.id === directCard);
        if (index >= 0) openCard(publicCards[index],index);
        else $('#wall-status').textContent = 'This postcard is unavailable.';
      }
    }
  }
}
window.addEventListener('hashchange', route);

function button(label, handler, pressed) {
  const el = document.createElement('button');
  el.type = 'button';
  el.textContent = label;
  el.onclick = handler;
  if (pressed !== undefined) el.setAttribute('aria-pressed', String(pressed));
  return el;
}

for (const [index, item] of themes.entries()) $('#theme').add(new Option(item.name, index));
$('#theme').onchange = (event) => selectQuestion(Number(event.target.value), 0);
function renderQuestion() {
  const prompts = themes[theme].prompts;
  $('#prompts').replaceChildren(...prompts.map((prompt, index) => button(prompt, () => {
    selectQuestion(theme, index);
    $('#prompts').children[index].focus();
  }, index === question)));
  $('#question').textContent = prompts[question];
  setPostcardArt($('#compose-face'), theme * 3 + question);
}
function selectQuestion(nextTheme, nextQuestion) {
  drafts.set(theme + '-' + question, {text:$('#writing').value, strokes, audioData, mode});
  theme = nextTheme;
  question = nextQuestion;
  const draft = drafts.get(theme + '-' + question);
  $('#writing').value = draft?.text || '';
  strokes = draft?.strokes || [];
  setAudio(draft?.audioData || '');
  consent.checked = false;
  updateConsent();
  setMode(draft?.mode || 'text');
  renderQuestion();
  draw();
  status('');
}
function setMode(nextMode) {
  if (mode !== nextMode) {
    consent.checked = false;
    updateConsent();
  }
  mode = nextMode;
  $('#drawing-tools').hidden = mode !== 'draw';
  $('#voice-face').hidden = mode !== 'voice';
  $$('[data-mode]').forEach((el) => {
    const active = el.dataset.mode === mode;
    el.setAttribute('aria-pressed', String(active));
    $('#panel-' + el.dataset.mode).hidden = !active;
  });
}
$$('[data-mode]').forEach((el) => { el.onclick = () => setMode(el.dataset.mode); });
function updateConsent() {
  $('#submit').textContent = consent.checked ? 'Pin to the wall' : 'Save private response';
}
consent.onchange = updateConsent;

function draw() {
  const {width, height} = drawing;
  ctx.clearRect(0,0,width,height);
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const stroke of strokes) {
    ctx.fillStyle = ctx.strokeStyle = stroke.ink;
    const [x,y] = stroke.points[0];
    ctx.beginPath();
    ctx.moveTo(x*width,y*height);
    for (const [px,py] of stroke.points.slice(1)) ctx.lineTo(px*width,py*height);
    if (stroke.points.length === 1) {
      ctx.arc(x*width,y*height,2,0,2*Math.PI);
      ctx.fill();
    } else ctx.stroke();
  }
  $('#undo').disabled = !strokes.length;
  $('#draw-guide').hidden = strokes.length > 0;
}
function drawingPoint(event) {
  const rect = drawing.getBoundingClientRect();
  const unit = (value) => Math.min(1,Math.max(0,value));
  return [unit((event.clientX-rect.left)/rect.width),unit((event.clientY-rect.top)/rect.height)];
}
drawing.onpointerdown = (event) => {
  if (event.button !== 0 || activeStroke) return;
  drawing.setPointerCapture(event.pointerId);
  activeStroke = {pointer:event.pointerId, ink, points:[drawingPoint(event)]};
  strokes.push(activeStroke);
  draw();
};
drawing.onpointermove = (event) => {
  if (activeStroke?.pointer !== event.pointerId) return;
  activeStroke.points.push(drawingPoint(event));
  draw();
};
drawing.onlostpointercapture = () => { activeStroke = null; };
$('#undo').onclick = () => { strokes.pop(); draw(); };
for (const el of $$('[data-ink]')) {
  el.setAttribute('aria-pressed',String(el.dataset.ink === ink));
  el.onclick = () => {
    ink = el.dataset.ink;
    $$('[data-ink]').forEach((item) => item.setAttribute('aria-pressed',String(item === el)));
  };
}

function setAudio(data) {
  audioData = data;
  const preview = $('#audio-preview');
  preview.pause();
  if (data) preview.src = data;
  else {
    preview.removeAttribute('src');
    preview.load();
  }
  preview.hidden = $('#remove-audio').hidden = !data;
}
function readAudio(file) {
  if (!file.size || file.size > 900000 || !file.type.startsWith('audio/')) {
    status('Choose an audio file under 900 KB or record a shorter clip.');
    return;
  }
  const reader = new FileReader();
  recordingControls(true);
  reader.onload = () => { setAudio(reader.result); status('Audio ready.'); };
  reader.onerror = () => status('This audio could not be read.');
  reader.onloadend = () => recordingControls(false);
  reader.readAsDataURL(file);
}
$('#voice-file').onchange = (event) => {
  if (event.target.files[0]) readAudio(event.target.files[0]);
  event.target.value = '';
};
$('#remove-audio').onclick = () => { setAudio(''); status('Audio removed.'); };
function recordingControls(busy) {
  $('#theme').disabled = $('#voice-file').disabled = $('#submit').disabled = busy;
  $$('#prompts button, [data-mode]').forEach((el) => { el.disabled = busy; });
}
$('#record').onclick = async () => {
  if (recorder?.state === 'recording') {
    recorder.stop();
    return;
  }
  if (requestingAudio) return;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    status('Microphone recording is unavailable here. You can choose an audio file.');
    return;
  }
  let stream;
  requestingAudio = true;
  recordingControls(true);
  try {
    stream = await navigator.mediaDevices.getUserMedia({audio:true});
    const mimeType = ['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus']
      .find((type) => MediaRecorder.isTypeSupported(type));
    recorder = new MediaRecorder(stream, mimeType ? {mimeType,audioBitsPerSecond:64000} : undefined);
    const chunks = [];
    recorder.ondataavailable = ({data}) => { if (data.size) chunks.push(data); };
    recorder.onstop = () => {
      clearTimeout(recordingTimer);
      stream.getTracks().forEach((track) => track.stop());
      recordingControls(false);
      $('#record').textContent = 'Start recording';
      readAudio(new Blob(chunks,{type:recorder.mimeType || chunks[0]?.type || 'audio/webm'}));
    };
    recorder.start();
    recordingTimer = setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); },30000);
    $('#record').textContent = 'Stop recording';
    status('Recording…');
  } catch {
    stream?.getTracks().forEach((track) => track.stop());
    recordingControls(false);
    status('Microphone unavailable. Allow access or choose an audio file.');
  } finally {
    requestingAudio = false;
  }
};
$('#composer').onsubmit = async (event) => {
  event.preventDefault();
  const content = mode === 'draw' ? (strokes.length ? drawing.toDataURL() : '')
    : mode === 'voice' ? audioData : $('#writing').value.trim();
  if (!content) {
    status('Add a response before saving.');
    return;
  }
  const share = consent.checked;
  $('#posted-link').hidden = true;
  recordingControls(true);
  consent.disabled = true;
  let posted;
  try {
    if (share) {
      posted = await send('cards',{theme,question,mode,content,share:true});
    } else {
      const next = [...entries,{theme,question,mode,content,share:false}];
      localStorage.setItem(storageKey,JSON.stringify(next));
      entries = next;
    }
  } catch {
    status('Could not save your response. Your input is still here. Please try again.');
    return;
  } finally {
    recordingControls(false);
    consent.disabled = false;
  }
  if (mode === 'text') $('#writing').value = '';
  if (mode === 'draw') { strokes = []; draw(); }
  if (mode === 'voice') setAudio('');
  consent.checked = false;
  updateConsent();
  if (share) {
    filter = 'all';
    const link = $('#posted-link');
    link.href = '#card/' + posted.id;
    link.hidden = false;
    status('Postcard shared. Save its link to return to replies.');
  } else status('Saved privately in this browser.');
};

const postcardArt = Array.from({length:7},(_,i)=>"./assets/postcard-"+(i+1)+".jpg");
function setPostcardArt(element, index) {
  element.style.setProperty('--postcard-art', `url("${postcardArt[index % postcardArt.length]}")`);
}

// The artwork's eyes occupy the middle band. Keep every pinned position outside it.
const positions = [[132,178],[735,175],[148,500],[754,502],[316,611],[570,606],
  [409,151],[462,477]];
const rotations = [-6,5,-7,5,3,-4,6,-5];

function shuffle(items) {
  const order = [...items];
  for (let i=order.length-1; i>0; i--) {
    const j = Math.floor(Math.random()*(i+1));
    [order[i],order[j]] = [order[j],order[i]];
  }
  return order;
}

// Sample fresh coordinates within separated areas above and below the eyes.
function randomWallPositions(count) {
  const perBand = [Math.ceil(count/2),Math.floor(count/2)];
  return shuffle(perBand.flatMap((slots,band) => Array.from({length:slots},(_,column) => {
    const spacing = 920/slots;
    const left = 48+column*spacing+Math.random()*(spacing-160);
    const top = band === 0 ? 90+Math.random()*104 : 484+Math.random()*123;
    return [left,top];
  })));
}

function decorateWallPosition(card,item,index,[left,top]) {
  decorateCard(card,item,index,left/1024*100+'%',(top-31)/(1024*.69)*100+'%');
}

function sharedCards() {
  return publicCards;
}

function decorateCard(card,item,index,left,top) {
  card.className = 'card postcard-face';
  setPostcardArt(card,index);
  card.style.left = left;
  card.style.top = top;
  card.style.setProperty('--tilt',rotations[index%rotations.length]+'deg');
  const pin = document.createElement('span');
  pin.className = 'pin';
  pin.setAttribute('aria-hidden','true');
  const label = document.createElement('small');
  label.textContent = 'Anonymous';
  const content = item.mode === 'draw' ? document.createElement('img') : document.createElement('span');
  content.className = 'card-text';
  content.dir = 'auto';
  if (item.mode === 'draw') {
    content.src = new URL(item.content, apiOrigin);
    content.alt = 'Handwritten response';
  } else content.textContent = item.mode === 'voice' ? 'Voice confession' : item.content;
  card.append(pin,content,label);
}

const heroInstallation = $('.hero-installation');
const heroVisibility = new IntersectionObserver(([entry], observer) => {
  if (!entry.isIntersecting) return;
  heroInstallation.classList.add('in-view');
  observer.disconnect();
}, {threshold:.12});
heroVisibility.observe(heroInstallation);

let heroCardCount = 0;
function renderHeroCards() {
  const items = sharedCards().slice(0,positions.length);
  if (heroCardCount === items.length && items.every(item=>[...$('#hero-cards').children].some(card=>card.dataset.id===item.id))) return;
  const animate = heroCardCount === 0;
  heroCardCount = items.length;
  const order = shuffle(items.map((_,index) => index));
  $('#hero-cards').replaceChildren(...order.map((index,step) => {
    const card = document.createElement('span');
    decorateWallPosition(card,items[index],index,positions[step]);
    card.dataset.id = items[index].id;
    if (animate) {
      card.classList.add('arriving');
      card.style.setProperty('--arrival',600+step*320+'ms');
    }
    return card;
  }));
}

let deck = [];
let nextCard = 0;
const shuffleButton = $('#shuffle');
function renderCards() {
  const matching = sharedCards().map((item,index) => ({item,index}))
    .filter(({item}) => filter === 'all' || item.theme === filter);
  deck = shuffle(matching);
  nextCard = 0;
  const options = [['All', 'all'],...themes.map((item,index) => [item.name,index])];
  $('#filters').replaceChildren(...options.map(([name,value], index) => button(name, () => {
    filter = value;
    renderCards();
    $('#filters').children[index].focus();
  }, value === filter)));
  $('#wall-status').textContent = deck.length ? '' : 'No postcards in this theme yet.';
  shuffleButton.disabled = deck.length < 2;
  showNextCards();
}
function showNextCards() {
  const cards = $('#cards');
  const batchSize = Math.min(deck.length,positions.length);
  const batch = Array.from({length:batchSize},(_,i) => deck[(nextCard+i)%deck.length]);
  nextCard = deck.length ? (nextCard+batchSize)%deck.length : 0;
  const previous = [...cards.children].map((card) => Number(card.dataset.index));
  const arranged = shuffle(batch);
  if (arranged.length > 1 && arranged.every(({index},slot) => index === previous[slot])) arranged.push(arranged.shift());
  const coordinates = randomWallPositions(arranged.length);
  cards.replaceChildren(...arranged.map(({item,index},slot) => {
    const card = button('', () => openCard(item,index));
    decorateWallPosition(card,item,index,coordinates[slot]);
    card.dataset.index = index;
    card.classList.add('reshuffled');
    card.style.setProperty('--shuffle-delay',70 + slot*115 + 'ms');
    card.setAttribute('aria-label', [themes[item.theme].name, 'Anonymous', card.querySelector('.card-text').textContent || 'Handwritten confession'].join(' · '));
    return card;
  }));
}
shuffleButton.onclick = async () => {
  const previous = publicCards.map(card=>card.id).join();
  if (await loadWall()) {
    if (previous !== publicCards.map(card=>card.id).join()) renderCards();
    else showNextCards();
  }
};
const detail = $('#detail');
const replyText = $('#reply-text');
const replyStatus = $('#reply-status');
let activeReplyKey;
let replyRequest = 0;
async function refreshReplies() {
  const id = activeReplyKey;
  const request = ++replyRequest;
  try {
    const data = await api('cards/'+encodeURIComponent(id)+'/replies');
    if (id === activeReplyKey && request === replyRequest) showReplies(data.replies);
  } catch {
    if (id === activeReplyKey) replyStatus.textContent = 'Could not load replies. Try Refresh replies.';
  }
}
$('#refresh-replies').onclick = refreshReplies;
$('#copy-card').onclick = async () => {
  const url = new URL(location.href);
  url.hash = 'card/' + activeReplyKey;
  try {
    await navigator.clipboard.writeText(url.href);
    replyStatus.textContent = 'Postcard link copied.';
  } catch {
    replyStatus.textContent = url.href;
  }
};
function showReplies(replies) {
  $('#no-replies').hidden = replies.length > 0;
  $('#reply-list').replaceChildren(...replies.map((text) => {
    const reply = document.createElement('li');
    const label = document.createElement('strong');
    label.textContent = 'Anonymous';
    const message = document.createElement('p');
    message.dir = 'auto';
    message.textContent = text;
    reply.append(label,message);
    return reply;
  }));
}
$('#reply-form').onsubmit = async (event) => {
  event.preventDefault();
  const text = replyText.value.trim();
  const id = activeReplyKey;
  const button = $('#reply-form button[type="submit"]');
  if (!id || !text) return;
  button.disabled = true;
  try {
    await send('cards/'+encodeURIComponent(id)+'/replies',{text});
    if (activeReplyKey === id) {
      replyText.value = '';
      replyStatus.textContent = 'Reply posted.';
      await refreshReplies();
    }
  } catch {
    if (activeReplyKey === id) replyStatus.textContent = 'Could not save your reply. Your text is still here.';
  } finally {
    button.disabled = false;
  }
};
function openCard(item,index) {
  setPostcardArt($('#detail-face'),index);
  $('#detail-label').textContent = 'Anonymous · ' + themes[item.theme].name;
  $('#detail-title').textContent = item.originalPrompt || themes[item.theme].prompts[item.question] || 'A thought left on the wall';
  const body = $('#detail-body');
  const el = document.createElement({voice:'audio',draw:'img',text:'p'}[item.mode]);
  if (item.mode === 'voice') { el.src = new URL(item.content, apiOrigin); el.controls = true; }
  if (item.mode === 'draw') { el.src = new URL(item.content, apiOrigin); el.alt = 'Handwritten confession'; }
  if (item.mode === 'text') { el.dir = 'auto'; el.textContent = item.content; }
  body.tabIndex = item.mode === 'text' ? 0 : -1;
  body.replaceChildren(el);
  activeReplyKey = item.id;
  replyText.value = '';
  replyStatus.textContent = '';
  showReplies([]);
  refreshReplies();
  if (!detail.open) detail.showModal();
  detail.scrollTop = 0;
}
detail.addEventListener('close', () => {
  if (detail.open) return;
  if (location.hash === '#card/' + activeReplyKey) history.replaceState(null,'','#explore');
  activeReplyKey = null;
  $('#detail-body').replaceChildren();
});
detail.onclick = (event) => {
  if (event.target !== detail) return;
  const rect = detail.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) detail.close();
};

for (const guide of $$('.response-guide')) guide.textContent = $('#writing').placeholder;
renderQuestion();
setMode('text');
draw();
route();
