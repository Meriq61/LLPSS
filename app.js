const $ = id => document.getElementById(id);
const audio = $('audio');
let db, songs = [], lists = [], view = 'all', queue = [], current = null, shuffle = false, repeat = false, url;

const request = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const store = (name, mode = 'readonly') => db.transaction(name, mode).objectStore(name);

async function open() {
  const r = indexedDB.open('llps', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('songs', { keyPath: 'id', autoIncrement: true });
    r.result.createObjectStore('lists', { keyPath: 'id', autoIncrement: true });
  };
  db = await request(r);
}
async function load() {
  songs = await request(store('songs').getAll());
  lists = await request(store('lists').getAll());
  render();
}
function el(tag, text, props = {}) {
  return Object.assign(document.createElement(tag), { textContent: text }, props);
}
function visible() {
  const q = $('search').value.toLowerCase();
  const list = lists.find(l => l.id === view);
  return songs.filter(s =>
    (view === 'all' || (view === 'liked' ? s.liked : view === 'pop' ? s.pop || /pop[\s_-]*smoke/i.test(s.name) : list?.songs.includes(s.id))) &&
    s.name.toLowerCase().includes(q));
}
function render() {
  const nav = [['all', 'All songs'], ['liked', 'Liked'], ['pop', 'Pop Smoke'], ...lists.map(l => [l.id, l.name])];
  $('lists').replaceChildren(...nav.map(([id, name]) =>
    el('button', name, { className: id === view ? 'sel' : '', onclick: () => { view = id; render(); } })));
  const inList = typeof view === 'number';
  $('delList').hidden = !inList;
  $('profile').hidden = view !== 'pop';
  const shown = visible();
  $('songs').replaceChildren(...shown.map(s => {
    const row = el('div', '', { className: 'row' + (s.id === current ? ' playing' : '') });
    const title = el('button', s.name, { className: 't', onclick: () => { queue = shown.map(x => x.id); play(s.id); } });
    const like = el('button', s.liked ? '♥' : '♡', { className: s.liked ? 'on' : '', title: 'Like',
      onclick: async () => { s.liked = !s.liked; await save('songs', s); render(); } });
    row.append(title, like);
    if (!inList && lists.length) {
      const pick = el('select', '', { title: 'Add to playlist' });
      pick.append(new Option('+', ''), ...lists.map(l => new Option(l.name, l.id)));
      pick.onchange = async () => {
        const l = lists.find(x => x.id === Number(pick.value));
        if (!l.songs.includes(s.id)) l.songs.push(s.id);
        await save('lists', l);
        pick.value = '';
      };
      row.append(pick);
    }
    row.append(el('button', '✕', { title: inList ? 'Remove from playlist' : 'Remove from LLPS', onclick: () => remove(s) }));
    return row;
  }));
  if (!shown.length) $('songs').append(el('p', songs.length ? 'No songs here yet.' : 'Click "Add music", or drag MP3 files into this window.', { className: 'empty' }));
}
async function remove(s) {
  if (typeof view === 'number') {
    const l = lists.find(x => x.id === view);
    l.songs = l.songs.filter(id => id !== s.id);
    await save('lists', l);
  } else {
    if (!confirm(`Remove "${s.name}" from LLPS? The file on your PC is not deleted.`)) return;
    bury(s);
    await request(store('songs', 'readwrite').delete(s.id));
    changed();
  }
  load();
}
async function addFiles(files) {
  const audioFiles = [...files].filter(f => f.type.startsWith('audio/') || /\.(mp3|m4a|flac|wav|ogg|opus|aac)$/i.test(f.name));
  try {
    for (const f of audioFiles) {
      await request(store('songs', 'readwrite').add({ name: f.name.replace(/\.[^.]+$/, ''), file: f, liked: false, pop: view === 'pop' }));
    }
    $('msg').textContent = '';
  } catch (e) {
    $('msg').textContent = 'Could not save all songs. The browser may be out of space.';
  }
  navigator.storage?.persist?.();
  changed();
  load();
}
function play(id) {
  const s = songs.find(x => x.id === id);
  if (!s) return;
  current = id;
  if (url) URL.revokeObjectURL(url);
  audio.src = url = URL.createObjectURL(s.file);
  audio.play().catch(() => { $('msg').textContent = `Could not play "${s.name}".`; });
  $('now').textContent = s.name;
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: s.name, artist: 'LLPS' });
  render();
  showLyrics();
}
function step(dir, ended = false) {
  const q = queue.filter(id => songs.some(s => s.id === id));
  if (!q.length) return;
  let i = q.indexOf(current) + dir;
  if (shuffle && q.length > 1) {
    do i = Math.floor(Math.random() * q.length); while (q[i] === current);
  } else if (ended && !repeat && i >= q.length) return;
  play(q[(i + q.length) % q.length]);
}
function toggle() {
  if (current === null) { queue = visible().map(s => s.id); return play(queue[0]); }
  audio.paused ? audio.play() : audio.pause();
}
const clock = t => isFinite(t) ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : '0:00';

$('add').onclick = () => $('file').click();
$('file').onchange = async e => { await addFiles(e.target.files); e.target.value = ''; };
$('search').oninput = render;
$('newList').onclick = async () => {
  const name = prompt('Playlist name')?.trim();
  if (!name) return;
  view = await request(store('lists', 'readwrite').add({ name, songs: [] }));
  changed();
  load();
};
$('delList').onclick = async () => {
  if (!confirm('Delete this playlist?')) return;
  bury(lists.find(l => l.id === view));
  await request(store('lists', 'readwrite').delete(view));
  changed();
  view = 'all';
  load();
};
$('play').onclick = toggle;
$('next').onclick = () => step(1);
$('prev').onclick = () => audio.currentTime > 3 ? audio.currentTime = 0 : step(-1);
$('shuffle').onclick = () => $('shuffle').classList.toggle('on', shuffle = !shuffle);
$('repeat').onclick = () => $('repeat').classList.toggle('on', repeat = !repeat);
$('vol').oninput = e => audio.volume = e.target.value;
audio.volume = 0.8;
$('seek').oninput = e => { if (audio.duration) audio.currentTime = e.target.value / 100 * audio.duration; };
audio.ontimeupdate = () => {
  highlight();
  $('time').textContent = clock(audio.currentTime);
  $('dur').textContent = clock(audio.duration);
  $('seek').value = audio.duration ? audio.currentTime / audio.duration * 100 : 0;
};
audio.onplay = () => { $('play').textContent = '⏸'; $('play').classList.add('playing'); ctx?.resume(); };
audio.onpause = () => { $('play').textContent = '▶'; $('play').classList.remove('playing'); };
audio.onended = () => step(1, true);
addEventListener('keydown', e => {
  if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); toggle(); }
});
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); addFiles(e.dataTransfer.files); });
if ('mediaSession' in navigator) {
  navigator.mediaSession.setActionHandler('previoustrack', () => step(-1));
  navigator.mediaSession.setActionHandler('nexttrack', () => step(1));
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
let lrcSong;
const playing = () => songs.find(s => s.id === current);
function showLyrics() {
  const s = playing();
  $('lrcAdd').hidden = !s;
  $('lines').replaceChildren(...(s?.lrc?.length ? s.lrc.map(l => el('p', l.text || '♪'))
    : [el('p', s ? 'No lyrics yet. Import an LRC file for this song.' : 'Play a song first.')]));
  highlight();
}
function highlight() {
  const lrc = playing()?.lrc;
  if (!$('lyrics').open || !lrc?.length) return;
  const i = lrc.findLastIndex(l => l.time <= audio.currentTime);
  [...$('lines').children].forEach((p, n) => {
    if (n === i && !p.className) p.scrollIntoView({ block: 'nearest' });
    p.className = n === i ? 'on' : '';
  });
}
$('mic').onclick = () => { if ($('lyrics').open) return $('lyrics').close(); $('lyrics').show(); showLyrics(); };
$('lrcClose').onclick = () => $('lyrics').close();
$('lrcAdd').onclick = () => { lrcSong = playing(); $('lrcFile').click(); };
$('lrcFile').onchange = async e => {
  const f = e.target.files[0];
  if (!f || !lrcSong) return;
  const lrc = (await f.text()).split(/\r?\n/).flatMap(line => {
    const text = line.replace(/\[[^\]]*\]/g, '').trim();
    return [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)].map(m => ({ time: m[1] * 60 + Number(m[2]), text }));
  }).sort((a, b) => a.time - b.time);
  e.target.value = '';
  if (!lrc.length) return alert('That file has no timed lyric lines.');
  lrcSong.lrc = lrc;
  await save('songs', lrcSong);
  showLyrics();
};
const face = data => { $('face').style.backgroundImage = `url(${data})`; $('face').textContent = ''; };
if (localStorage.getItem('popPhoto')) face(localStorage.getItem('popPhoto'));
$('photo').onclick = () => $('photoFile').click();
$('photoFile').onchange = async e => {
  const f = e.target.files[0];
  if (!f) return;
  const img = await createImageBitmap(f), c = document.createElement('canvas'), side = Math.min(img.width, img.height);
  c.width = c.height = 300;
  c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 300, 300);
  const data = c.toDataURL('image/jpeg', 0.85);
  localStorage.setItem('popPhoto', data);
  localStorage.setItem('popPhotoMod', Date.now());
  changed();
  face(data);
};
$('popAdd').onclick = () => $('file').click();

// Sync through the private "music" bucket in Supabase
const sb = window.supabase?.createClient('https://obrywfeikgnetzycenvn.supabase.co', 'sb_publishable_sCfE7J6Wxes9YEhouwo1Hg_fH759ITH');
let syncing = false, again = false, timer;
async function save(name, item) {
  item.mod = Date.now();
  await request(store(name, 'readwrite').put(item));
  changed();
}
const changed = () => { clearTimeout(timer); timer = setTimeout(sync, 2000); };
const gone = () => JSON.parse(localStorage.getItem('gone') || '[]');
const bury = x => x?.uid && localStorage.setItem('gone', JSON.stringify([...gone(), x.uid]));
const session = async () => sb ? (await sb.auth.getSession()).data.session : null;
async function sync() {
  const user = (await session())?.user;
  if (!user) return;
  if (syncing) return again = true;
  syncing = true;
  const say = t => { $('msg').textContent = t; };
  const put = (n, x) => request(store(n, 'readwrite').put(x));
  try {
    say('Syncing…');
    const box = sb.storage.from('music'), dir = user.id + '/', have = new Set();
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await box.list(user.id, { limit: 1000, offset });
      if (error) throw error;
      data.forEach(f => have.add(f.name));
      if (data.length < 1000) break;
    }
    const get = async n => { const { data, error } = await box.download(dir + n); if (error) throw error; return data; };
    const far = have.has('library.json') ? JSON.parse(await (await get('library.json')).text()) : {};
    const dead = new Set([...(far.deleted || []), ...gone()]);
    // songs
    for (const r of far.songs || []) {
      if (dead.has(r.uid)) continue;
      let s = songs.find(x => x.uid === r.uid);
      const twin = !s && songs.find(x => x.name === r.name && x.file.size === r.size && !(far.songs.some(y => y.uid === x.uid)));
      if (twin) { s = twin; s.uid = r.uid; await put('songs', s); }
      if (s && (s.mod || 0) >= (r.mod || 0)) continue;
      const { size, ...info } = r;
      const next = { ...s, ...info, file: s?.file || await get(r.uid) };
      next.id = await put('songs', next);
      s ? Object.assign(s, next) : songs.push(next);
    }
    for (const s of songs) if (!s.uid) { s.uid = crypto.randomUUID(); await put('songs', s); }
    for (const l of lists) if (!l.uid) { l.uid = crypto.randomUUID(); await put('lists', l); }
    for (const [n, items] of [['songs', songs], ['lists', lists]])
      for (const x of [...items]) if (dead.has(x.uid)) { await request(store(n, 'readwrite').delete(x.id)); items.splice(items.indexOf(x), 1); }
    // playlists
    for (const r of far.lists || []) {
      if (dead.has(r.uid)) continue;
      const l = lists.find(x => x.uid === r.uid);
      if (l && (l.mod || 0) >= (r.mod || 0)) continue;
      const next = { ...l, ...r, songs: r.songs.map(u => songs.find(s => s.uid === u)?.id).filter(Boolean) };
      next.id = await put('lists', next);
      l ? Object.assign(l, next) : lists.push(next);
    }
    // picture
    let photo = localStorage.getItem('popPhoto'), photoMod = Number(localStorage.getItem('popPhotoMod') || 0);
    if (far.photo && (!photo || far.photoMod > photoMod)) {
      photo = far.photo; photoMod = far.photoMod;
      localStorage.setItem('popPhoto', photo); localStorage.setItem('popPhotoMod', photoMod); face(photo);
    }
    // upload
    const out = { songs: [], lists: [], deleted: [...dead], photo, photoMod };
    let failed = 0, n = 0;
    for (const { id, file, ...info } of songs) {
      say(`Syncing song ${++n} of ${songs.length}…`);
      if (!have.has(info.uid)) {
        const { error } = await box.upload(dir + info.uid, file, { contentType: file.type || 'audio/mpeg' });
        if (error) { failed++; continue; }
      }
      out.songs.push({ ...info, size: file.size });
    }
    for (const { id, ...l } of lists) out.lists.push({ ...l, songs: l.songs.map(i => songs.find(s => s.id === i)?.uid).filter(Boolean) });
    const { error } = await box.upload(dir + 'library.json', new Blob([JSON.stringify(out)], { type: 'application/json' }), { upsert: true, cacheControl: '0' });
    if (error) throw error;
    const old = [...dead].filter(u => have.has(u)).map(u => dir + u);
    if (old.length) await box.remove(old);
    if (typeof view === 'number' && !lists.some(l => l.id === view)) view = 'all';
    render();
    showLyrics();
    say(failed ? `Synced, but ${failed} song(s) did not upload. The free limit is 50 MB per song.` : 'Synced.');
  } catch (e) {
    say('Sync failed: ' + e.message);
  }
  syncing = false;
  if (again) { again = false; changed(); }
}
$('syncBtn').onclick = async () => {
  if (await session()) return sync();
  if (!sb) return alert('Syncing needs an internet connection.');
  $('login').showModal();
};
$('loginClose').onclick = () => $('login').close();
$('loginForm').onsubmit = async e => {
  e.preventDefault();
  const { email, password } = e.target.elements;
  const { error } = await sb.auth.signInWithPassword({ email: email.value, password: password.value });
  $('loginMsg').textContent = error ? error.message : '';
  if (!error) { $('login').close(); sync(); }
};
document.addEventListener('visibilitychange', () => { if (!document.hidden) changed(); });
// Equaliser. The audio engine only starts once a setting is changed.
let ctx, bands, pre;
const eqInputs = ['eqLow', 'eqMid', 'eqHigh'].map($);
function applyEq() {
  const values = eqInputs.map(i => Number(i.value));
  if (!ctx) {
    if (values.every(v => !v)) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    bands = [['lowshelf', 160], ['peaking', 1000], ['highshelf', 4000]].map(([type, hz]) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = hz;
      return f;
    });
    pre = ctx.createGain();
    ctx.createMediaElementSource(audio).connect(pre).connect(bands[0]).connect(bands[1]).connect(bands[2]).connect(ctx.destination);
  }
  ctx.resume();
  bands.forEach((f, n) => f.gain.value = values[n]);
  pre.gain.value = 10 ** (-Math.max(0, ...values) / 40); // headroom against distortion
}
function setEq(values) {
  eqInputs.forEach((input, n) => input.value = values[n]);
  localStorage.setItem('eq', values.join());
  applyEq();
}
eqInputs.forEach((input, n) => input.value = (localStorage.getItem('eq') || '0,0,0').split(',')[n]);
eqInputs.forEach(input => input.oninput = () => setEq(eqInputs.map(i => i.value)));
document.querySelectorAll('[data-eq]').forEach(btn => btn.onclick = () => setEq(btn.dataset.eq.split(',')));
$('eqBtn').onclick = () => $('eq').open ? $('eq').close() : ($('lyrics').close(), $('eq').show());
$('eqClose').onclick = () => $('eq').close();
document.addEventListener('click', applyEq);
open().then(load).then(sync);
