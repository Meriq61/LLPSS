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
      onclick: async () => { s.liked = !s.liked; await request(store('songs', 'readwrite').put(s)); render(); } });
    row.append(title, like);
    if (!inList && lists.length) {
      const pick = el('select', '', { title: 'Add to playlist' });
      pick.append(new Option('+', ''), ...lists.map(l => new Option(l.name, l.id)));
      pick.onchange = async () => {
        const l = lists.find(x => x.id === Number(pick.value));
        if (!l.songs.includes(s.id)) l.songs.push(s.id);
        await request(store('lists', 'readwrite').put(l));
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
    await request(store('lists', 'readwrite').put(l));
  } else {
    if (!confirm(`Remove "${s.name}" from LLPS? The file on your PC is not deleted.`)) return;
    await request(store('songs', 'readwrite').delete(s.id));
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
  load();
};
$('delList').onclick = async () => {
  if (!confirm('Delete this playlist?')) return;
  await request(store('lists', 'readwrite').delete(view));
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
audio.onplay = () => $('play').textContent = '⏸';
audio.onpause = () => $('play').textContent = '▶';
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
  await request(store('songs', 'readwrite').put(lrcSong));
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
  face(data);
};
$('popAdd').onclick = () => $('file').click();
open().then(load);
