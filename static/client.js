const $ = (id) => document.getElementById(id);
const all = (selector) => [...document.querySelectorAll(selector)];
const paths = {
  radio:
    'M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14M13 12a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  chat: 'M21 11a9 9 0 0 1-9 9c-1.4 0-2.7-.3-3.9-.8L3 21l1.6-5A9 9 0 1 1 21 11ZM8 11h.1M12 11h.1M16 11h.1',
  cup: 'M6 3h12v6a6 6 0 0 1-12 0ZM6 5H2v2q0 5 5 5M18 5h4v2q0 5-5 5M12 15v3m-5 3h10m-8 0q3-2 3-4 0 2 3 4',
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-1a7 5 0 0 1 7-5h2a7 5 0 0 1 7 5v1',
  bell: 'M10 20q2 3 4 0M5.5 11V9a6.5 6.5 0 1 1 13 0v2q0 3 2 5l-.5 1H4l-.5-1q2-2 2-5Z',
  pin: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  activity: 'M2 12h5l3-9 4 18 3-9h5',
  list: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM3 9h18M9 9v12M3 15h18',
  bars: 'M5 20v-6M12 20V4M19 20V9',
  down: 'm6 9 6 6 6-6',
  target: 'M21 12a9 9 0 1 1-9-9m5 9a5 5 0 1 1-5-5m0 5 9-9m-1-1v3h3',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9c0-4 6-4 6 0 0 2-3 2-3 5m0 3v.1',
  lock: 'M5 10h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1ZM8 10V7a4 4 0 1 1 8 0v3',
  stars: 'M10 3c0 6 3.5 9 8 9-5 0-8 4-8 10 0-6-3-10-8-10 5 0 8-3 8-9ZM19 2v6m-3-3h6m-3 12v4m-2-2h4',
  mic: 'M9 5a3 3 0 0 1 6 0v6a3 3 0 1 1-6 0ZM5 10v1a7 7 0 1 0 14 0v-1m-7 8v4m-3 0h6',
  send: 'm3 3 19 9-19 9 2-9Zm2 9h9',
  expand: 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5',
  close: 'm6 6 12 12M18 6 6 18',
  bat: 'm4 15 10-10 5 5L9 20H6l-2-2Zm12-7 5-5m-9 4 5 5',
};
function icon(key) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`;
}
all('[data-i]').forEach((i) => (i.innerHTML = icon(i.dataset.i)));
const esc = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const read = (key, storage = localStorage) => {
  try {
    return JSON.parse(storage.getItem(key));
  } catch {
    return null;
  }
};
function write(key, v, storage = localStorage) {
  try {
    storage.setItem(key, JSON.stringify(v));
  } catch {}
}
const api = '/api/matches/demo';
const teamNames = { IND: 'India', AUS: 'Australia' };
let account = read('auth', sessionStorage),
  saved = read('score-v1'),
  match = saved?.match,
  feed = saved?.balls || [];
let chats = [],
  ranks = [],
  picks = [],
  choice = '',
  key = '',
  notifications = read('wicket-alerts'),
  pushKey;
let connected = false,
  filter = 'All balls',
  tab = 'feed',
  visible = 12,
  dialog = '',
  pendingPick = false,
  toastTimer;
let lastSeq = match?.seq || 0;
const num = (n) => n.toFixed(2);
const badge = (v) =>
  v == null
    ? '<span class="badge blank" aria-hidden="true"></span>'
    : `<span class="badge c${v}">${v}</span>`;
const overs = (n) => `${Math.floor(n / 6)}.${n % 6}`;
function toast(msg) {
  $('toast').textContent = msg;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), 3700);
}
function session(v) {
  account = v;
  write('auth', v, sessionStorage);
  $('sign').querySelector('span').textContent = account?.user?.name || 'Sign in';
  if (!v) {
    picks = [];
    choice = '';
    renderPick();
  }
}
async function request(url, body, method = body ? 'POST' : 'GET') {
  let r;
  try {
    r = await fetch(url, {
      method,
      body: body ? JSON.stringify(body) : undefined,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(account ? { Authorization: 'Bearer ' + account.token } : {}),
      },
      signal: AbortSignal.timeout(body && /\/(ask|chat)$/.test(url) ? 13500 : 9500),
    });
  } catch {
    throw Error('Unable to connect. Please try again.');
  }
  const result = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && account) session(null);
    throw Error(typeof result.detail === 'string' ? result.detail : 'Request failed. Try again.');
  }
  return result;
}
function renderScore() {
  if (!match) return;
  const s = match.score;
  const team = (k, current) =>
    `<span class="team"><img src="/${k.toLowerCase()}.svg" alt="">${teamNames[k]}${current ? icon('bat') : ''}</span>`;
  const total = (v) => `<strong>${v.runs}/${v.wickets}</strong><small>(${v.overs} ov)</small>`;
  $('score').innerHTML = `<div class="scoreRow">${team(s.team, true)}${total(s)}</div>
    <div class="scoreRow second">${team(s.opponent, false)}${s.target && match.previous ? total(match.previous.score) : '<strong class="yet">Yet to bat</strong>'}</div>`;
  const need = s.target - s.runs,
    left = 120 - s.legalBalls;
  const info = s.ended
    ? s.result
    : s.target
      ? `Australia need ${need} off ${left} balls`
      : `India batting · 1st innings`;
  $('equation').innerHTML =
    `<span class="situation">${esc(info)}</span><span>CRR <b>${num(s.runRate)}</b></span>` +
    (s.target && !s.ended ? `<span>RRR <b>${num((need * 6) / left)}</b></span>` : '') +
    (s.freeHit && !s.ended ? '<b>Free hit</b>' : '');
  document.title = `${s.team} ${s.runs}/${s.wickets} (${s.overs}) · Krikbuzz Live`;
  let units = s.thisOver.map(badge);
  let legal = s.thisOver.filter((v) => !['Wd', 'Nb'].includes(v)).length;
  if (!s.ended) while (legal++ < 6) units.push(badge(null));
  $('strip').innerHTML =
    `<strong>Over ${s.over}</strong><div class="chips">${units.join('')}</div><span>${s.overRuns} run${s.overRuns === 1 ? '' : 's'}</span>`;
  renderPick();
  renderTab();
  write('score-v1', { match, balls: feed.slice(-60) });
}
function renderTab() {
  if (!match) return;
  if (tab === 'card') {
    $('card').innerHTML =
      scorecard(match.score) +
      (match.previous
        ? `<div class="highlights"><h3>${match.previous.score.team} innings highlights${match.previous.summarySource === 'gemini' ? ' · Gemini' : ''}</h3><ul>${match.previous.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul></div><details><summary>Previous innings</summary>${scorecard(match.previous.score)}</details>`
        : '');
  } else if (tab === 'over') {
    const grouped = new Map();
    for (const b of feed.filter((b) => b.innings === match.innings)) {
      if (!grouped.has(b.over)) grouped.set(b.over, []);
      grouped.get(b.over).push(b);
    }
    $('over').innerHTML =
      '<h2>Overs breakdown</h2><p class="statLine">Current innings · Most recent deliveries</p>' +
      [...grouped]
        .reverse()
        .map(
          ([o, balls]) =>
            `<div class="overLine"><strong>Over ${o}</strong><div class="chips">${balls.map((b) => badge(b.outcome)).join('')}</div><span>${balls.at(-1).overRuns} runs</span></div>`,
        )
        .join('');
  } else renderFeed();
}
function renderFeed() {
  const subset = feed
    .filter(
      (b) =>
        filter === 'All balls' ||
        (filter === 'Boundaries' && [4, 6].includes(b.batRuns)) ||
        (filter === 'Wickets' && b.wicket) ||
        (filter === 'Extras' && !b.legal),
    )
    .reverse();
  let html = '';
  for (const b of subset.slice(0, visible)) {
    if ((b.overComplete || b.inningsComplete) && filter === 'All balls') {
      html += `<div class="endover"><b>${b.inningsComplete ? 'End of innings' : 'End of over ' + b.over}</b><span>${b.overRuns} runs · ${b.team} ${b.score.runs}/${b.score.wickets}</span></div>`;
    }
    html += `<article class="delivery ${b === subset[0] ? 'latest' : ''}"><time>${b.ball}</time>${badge(b.outcome)}<div><b>${esc(b.bowler)} to ${esc(b.batter)}</b><p>${esc(b.commentary)}${b.commentarySource === 'gemini' ? ' <small class="ai-credit">Gemini</small>' : ''}</p></div></article>`;
  }
  $('commentary').innerHTML = html || '<p class="empty">No matching deliveries in the recent feed.</p>';
  $('more').hidden = subset.length <= visible;
}
function scorecard(s) {
  function table(columns, rows) {
    return `<table><thead><tr>${columns.map((c) => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${v}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }
  return (
    `<div class="menuTitle"><h3>${teamNames[s.team]}</h3><strong>${s.runs}/${s.wickets} (${s.overs})</strong></div>` +
    table(
      ['Batting', 'R', 'B', '4s', '6s', 'SR'],
      s.batters.map((b, i) => [
        esc(b.name) + (i === s.striker && !s.ended ? ' *' : '') + (b.out ? ' <small>out</small>' : ''),
        `<b>${b.runs}</b>`,
        b.balls,
        b.fours,
        b.sixes,
        b.balls ? num((100 * b.runs) / b.balls) : '–',
      ]),
    ) +
    `<div class="statLine"><span>Extras ${s.extras}</span><span>Partnership ${s.partnership} (${s.partnershipBalls})</span></div>` +
    table(
      ['Bowling', 'O', 'R', 'W', 'Econ'],
      s.bowlers.map((p, i) => [
        esc(p.name) + (s.bowler === i && !s.ended ? ' *' : ''),
        overs(p.balls),
        p.runs,
        p.wickets,
        p.balls ? num((p.runs * 6) / p.balls) : '–',
      ]),
    )
  );
}
function activate(i) {
  const tabs = all('[role=tab]');
  tabs.forEach((t, n) => {
    const panel = t.getAttribute('aria-controls');
    t.setAttribute('aria-selected', String(n === i));
    t.tabIndex = n === i ? 0 : -1;
    $(panel).hidden = n !== i;
    if (n === i) {
      tab = panel;
      t.focus({ preventScroll: true });
    }
  });
  renderTab();
}
all('[role=tab]').forEach((t, i) => {
  t.onclick = () => activate(i);
  t.onkeydown = (e) => {
    const n = { ArrowLeft: (i + 2) % 3, ArrowRight: (i + 1) % 3, Home: 0, End: 2 }[e.key];
    if (n != null) {
      e.preventDefault();
      activate(n);
    }
  };
});
$('more').onclick = () => {
  visible += 12;
  renderFeed();
};
function toggleFilters(open) {
  $('filter').setAttribute('aria-expanded', String(open));
  $('filters').hidden = !open;
}
$('filter').onclick = () => toggleFilters($('filters').hidden);
document.addEventListener('click', (e) => {
  if (!e.target.closest('#filter')) toggleFilters(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('filters').hidden) {
    toggleFilters(false);
    $('filter').focus();
  }
});
all('#filters button').forEach(
  (b) =>
    (b.onclick = () => {
      filter = b.textContent;
      $('filter').querySelector('span').textContent = filter;
      visible = 12;
      renderFeed();
      $('filter').focus();
    }),
);

function renderPick() {
  if (!match) return;
  const next = match.nextPrediction;
  const k = next.innings + '-' + next.over;
  if (key !== k) {
    key = k;
    choice = '';
    if (account) loadPicks();
  }
  const locked = picks.find((p) => p.innings === next.innings && p.over === next.over);
  const past = picks.find((p) => p.points != null || p.void);
  $('askPick').innerHTML =
    `How many runs in <b>over ${next.over}</b>${next.innings !== match.innings ? ' of the next innings' : ''}?`;
  all('[data-pick]').forEach((b) => {
    b.setAttribute('aria-pressed', String((locked?.bucket || choice) === b.dataset.pick));
    b.disabled = !!locked || pendingPick || !connected;
  });
  $('lock').disabled = !!locked || pendingPick || !connected;
  $('lock').querySelector('span').textContent = locked
    ? 'Prediction locked'
    : pendingPick
      ? 'Saving…'
      : 'Lock prediction';
  $('pickInfo').querySelector('span').textContent = past
    ? `Over ${past.over} · ${past.void ? 'Voided' : '+' + past.points + ' points'}`
    : 'Earn up to 10 points per over';
}
async function loadPicks() {
  if (!account) return;
  const who = account;
  try {
    const data = await request(api + '/predictions');
    if (account === who) {
      picks = data.predictions;
      renderPick();
    }
  } catch (e) {
    toast(e.message);
  }
}
all('[data-pick]').forEach(
  (b) =>
    (b.onclick = () => {
      choice = b.dataset.pick;
      renderPick();
    }),
);
$('lock').onclick = async () => {
  if (!choice) {
    toast('Choose a runs range first.');
    return;
  }
  if (!account) {
    auth(false);
    return;
  }
  const { innings, over } = match.nextPrediction;
  pendingPick = true;
  renderPick();
  try {
    await request(api + '/predictions', { innings, over, bucket: choice });
    toast(`Prediction saved for over ${over}.`);
  } catch (e) {
    toast(e.message);
  } finally {
    pendingPick = false;
    await loadPicks();
    renderPick();
  }
};
const modal = $('dialog');
function open(name, title, html) {
  dialog = name;
  $('heading').textContent = title;
  $('panel').innerHTML = html;
  if (!modal.open) modal.showModal();
  $('panel').querySelector('input')?.focus();
}
function close() {
  modal.close();
  dialog = '';
}
$('close').onclick = close;
modal.onclose = () => {
  dialog = '';
};
modal.onclick = (e) => {
  if (e.target === modal && !e.target.closest('#panel')) {
    const r = modal.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
  }
};
$('rules').onclick = () =>
  open(
    'rules',
    'How predictions work',
    `<p>Choose the total runs for the next over, including extras. Submit one pick before its first delivery, even if that ball is a wide.</p>
  <div class="rule"><b>10 pts</b>Correct range</div><div class="rule"><b>3 pts</b>Neighbouring range</div><div class="rule"><b>0 pts</b>Opposite range</div>
  <p>The leaderboard updates after the over. A shortened final over counts. Picks for overs that never start are void.</p>`,
  );
function auth(signup, after = '') {
  open(
    'auth',
    signup ? 'Create your account' : 'Sign in to Krikbuzz',
    `<form id="auth">
    ${signup ? '<label>Name<input name="name" maxlength="36" autocomplete="name" required></label>' : ''}
    <label>Email<input name="email" type="email" maxlength="254" required autocomplete="email"></label>
    <label>Password<input type="password" name="password" placeholder="At least 8 characters" minlength="8" maxlength="128" required autocomplete="${signup ? 'new' : 'current'}-password"></label>
    <button class="primary wide" type="submit">${signup ? 'Create account' : 'Sign in'}</button><p class="error" role="alert"></p></form>
    <button class="more" id="switch">${signup ? 'Already registered? Sign in' : 'New here? Create an account'}</button>`,
  );
  $('switch').onclick = () => auth(!signup, after);
  $('auth').onsubmit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    form.querySelector('button').disabled = true;
    try {
      const r = await request(
        '/api/auth/' + (signup ? 'signup' : 'login'),
        Object.fromEntries(new FormData(form)),
      );
      session(r);
      await loadPicks();
      if (after === 'chat') chatPanel();
      else if (after === 'alerts') alertPanel();
      else {
        close();
        toast('Signed in as ' + r.user.name);
      }
    } catch (err) {
      form.querySelector('.error').textContent = err.message;
    } finally {
      form.querySelector('button').disabled = false;
    }
  };
}
$('sign').onclick = () => {
  if (!account) {
    auth(false);
    return;
  }
  open(
    'profile',
    account.user.name,
    `<p>${esc(account.user.email)}</p><p>${account.user.role === 'admin' ? 'Match admin' : 'Fan account'}</p>
   <h3>Recent predictions</h3>${
     picks
       .slice(0, 5)
       .map(
         (p) =>
           `<div class="statLine"><span>Over ${p.over} · ${p.bucket} runs</span><b>${p.void ? 'Void' : p.points == null ? 'Pending' : '+' + p.points + ' pts'}</b></div>`,
       )
       .join('') || '<p>You have no predictions yet.</p>'
   }
    <button class="primary wide" id="logout">Sign out</button>`,
  );
  $('logout').onclick = async () => {
    try {
      if (notifications) await disableAlerts();
      await request('/api/auth/logout', {});
      session(null);
      close();
    } catch (e) {
      $('logout').textContent = e.message;
    }
  };
};
function chatRows(items) {
  return (
    items
      .map(
        (c) =>
          `<div class="chatRow"><span class="avatar">${esc(c.name[0].toUpperCase())}</span><div><b>${esc(c.name)}<time>${new Date(c.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></b>${esc(c.text)}</div></div>`,
      )
      .join('') || '<p class="empty">Be the first to talk about this match.</p>'
  );
}
function messages() {
  $('smallChat').innerHTML = chatRows(chats.slice(-3));
  if (dialog === 'chat') {
    const el = $('messages'),
      near = el.scrollHeight - el.scrollTop - el.clientHeight < 70;
    el.innerHTML = chatRows(chats);
    if (near) el.scrollTop = el.scrollHeight;
  }
}
function addChat(c) {
  if (!chats.some((x) => x.id === c.id)) {
    chats = [...chats, c].sort((a, b) => a.id - b.id).slice(-60);
    messages();
  }
}
function chatPanel() {
  open(
    'chat',
    'Fan chat',
    `<div id="messages" role="log" aria-label="Match chat"></div>${account ? `<form id="chatForm" class="compose"><input aria-label="Chat message" name="text" placeholder="Share a thought…" required maxlength="280" autocomplete="off"><button aria-label="Send message">${icon('send')}</button></form><p class="error" role="alert"></p>` : '<button id="chatLogin" class="wide primary">Sign in to chat</button>'}`,
  );
  if ($('aiNote') && !$('aiNote').hidden)
    $('messages').insertAdjacentHTML('afterend', '<p class="ai-note">Public chat · Messages may be reviewed by Gemini. Avoid personal details.</p>');
  messages();
  if (!account) {
    $('chatLogin').onclick = () => auth(false, 'chat');
    return;
  }
  $('chatForm').onsubmit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget,
      input = form.elements.text;
    form.nextElementSibling.textContent = '';
    form.querySelector('button').disabled = true;
    try {
      const { message } = await request(api + '/chat', { text: input.value });
      addChat(message);
      input.value = '';
      input.focus();
    } catch (err) {
      if (form.nextElementSibling) form.nextElementSibling.textContent = err.message;
    } finally {
      form.querySelector('button').disabled = false;
    }
  };
}
function rankPanel() {
  open(
    'ranks',
    'Leaderboard',
    '<p>Points from completed overs in the demo series</p><div id="rows"></div>',
  );
  showRanks();
  request(api + '/leaderboard')
    .then((r) => {
      ranks = r.leaderboard;
      showRanks();
    })
    .catch((e) => {
      if ($('rows')) $('rows').textContent = e.message;
    });
}
function showRanks() {
  if (dialog !== 'ranks') return;
  $('rows').innerHTML = ranks.length
    ? `<table><thead><tr><th>Fan</th><th>Played</th><th>Correct</th><th>Points</th></tr></thead><tbody>${ranks.map((r, i) => `<tr><td>${i + 1}. ${esc(r.name)}${account?.user?.id === r.userId ? ' (you)' : ''}</td><td>${r.played}</td><td>${r.correct}</td><td><b>${r.points}</b></td></tr>`).join('')}</tbody></table>`
    : '<p class="empty">No scores yet. Predict the next over to enter the leaderboard.</p>';
}
all('[data-open]').forEach(
  (b) =>
    (b.onclick = () => {
      const dest = b.dataset.open;
      if (dest === 'ranks') {
        rankPanel();
        return;
      }
      if (dest === 'chat') {
        chatPanel();
        return;
      }
      const el = $(dest);
      if (dest === 'main') window.scrollTo(0, 0);
      else el.scrollIntoView({ block: 'center' });
      all('.mobile button').forEach((n) => n.classList.toggle('on', n.dataset.open === dest));
      if (dest === 'ask') $('question').elements.question.focus({ preventScroll: true });
    }),
);
let asking = false;
async function ask(q) {
  if (!q.trim() || asking) return;
  const el = $('response');
  asking = true;
  el.hidden = false;
  el.textContent = 'Reading the scorecard…';
  try {
    const r = await request(api + '/ask', { question: q });
    el.innerHTML = `<small>${esc(q)} · Ball #${r.seq}${r.answerSource === 'gemini' ? ' · Gemini' : ''}</small>${esc(r.answer)}`;
    $('question').reset();
  } catch (e) {
    el.textContent = e.message;
  } finally {
    asking = false;
  }
}
$('question').onsubmit = (e) => {
  e.preventDefault();
  ask(e.currentTarget.elements.question.value);
};
all('.suggest button').forEach((b) => (b.onclick = () => ask(b.textContent)));
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (Recognition) {
  const mic = $('mic');
  mic.hidden = false;
  mic.onclick = () => {
    const r = new Recognition();
    r.lang = 'en-IN';
    r.onstart = () => {
      mic.classList.add('active');
      mic.disabled = true;
      toast('Listening…');
    };
    r.onerror = () => toast('Voice input unavailable. Type a question instead.');
    r.onresult = (e) => {
      $('question').elements.question.value = e.results[0][0].transcript;
      ask(e.results[0][0].transcript);
    };
    r.onend = () => {
      mic.classList.remove('active');
      mic.disabled = false;
    };
    try {
      r.start();
    } catch {
      toast('Voice input unavailable.');
    }
  };
}

async function disableAlerts() {
  if (notifications === 'push') {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) {
      await request(api + '/push', { endpoint: sub.endpoint }, 'DELETE');
      await sub.unsubscribe();
    }
  }
  notifications = false;
  saveAlerts();
}
function saveAlerts() {
  write('wicket-alerts', notifications);
  $('bell').classList.toggle('active', !!notifications);
}
function alertPanel() {
  const canPush = pushKey && 'PushManager' in window && 'serviceWorker' in navigator;
  open(
    'alerts',
    'Wicket alerts',
    `<p>${canPush ? 'Receive a browser notification when a wicket falls, even when this tab is closed.' : 'Get a notification whenever a wicket falls while this page is connected.'}</p>
    <button id="toggleAlerts" class="wide primary">${notifications ? 'Turn off alerts' : 'Enable alerts'}</button><p role="alert" class="error" id="alertError"></p>`,
  );
  $('toggleAlerts').onclick = async () => {
    try {
      if (notifications) await disableAlerts();
      else {
        if (canPush && !account) {
          auth(false, 'alerts');
          return;
        }
        if (!('Notification' in window) || (await Notification.requestPermission()) !== 'granted')
          throw Error('Allow notifications in your browser settings first.');
        if (canPush) {
          const reg = await navigator.serviceWorker.ready;
          const sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: pushKey,
          });
          await request(api + '/push', sub.toJSON());
        }
        notifications = canPush ? 'push' : 'live';
        saveAlerts();
      }
      close();
      toast(notifications ? 'Wicket alerts enabled.' : 'Wicket alerts off.');
    } catch (e) {
      if ($('alertError')) $('alertError').textContent = e.message;
    }
  };
}
$('bell').onclick = alertPanel;
async function wicket(ball) {
  if (notifications !== 'live' || !('Notification' in window) || Notification.permission !== 'granted')
    return;
  const title = `Wicket! ${ball.team} ${ball.score.runs}/${ball.score.wickets}`;
  const opts = { body: ball.commentary, tag: 'krik-' + ball.seq, icon: '/icon-192.png' };
  if ('serviceWorker' in navigator)
    await (await navigator.serviceWorker.ready).showNotification(title, opts);
  else new Notification(title, opts);
}
let socket,
  retry,
  delay = 600,
  lastSeen = 0,
  polling = false;
function status(v, msg = '') {
  connected = v;
  $('status').classList.toggle('off', !v);
  $('status').textContent = v ? 'Live' : navigator.onLine ? 'Syncing' : 'Offline';
  $('warning').hidden = !msg;
  $('warning').textContent = msg;
  renderPick();
}
function addBall(b, live) {
  if (b.seq <= lastSeq) return;
  if (b.seq !== lastSeq + 1) {
    socket?.close();
    return;
  }
  const { match: state, ...ball } = b;
  lastSeq = ball.seq;
  feed.push(ball);
  feed = feed.slice(-150);
  if (state) {
    match = state;
    renderScore();
    if (ball.inningsComplete && account) loadPicks();
  }
  if (live && ball.wicket && Date.now() - ball.timestamp < 10000) wicket(ball).catch(() => {});
}
function receive(e) {
  const msg = JSON.parse(e.data);
  lastSeen = Date.now();
  if (msg.type === 'ball') addBall(msg, connected);
  if (msg.type === 'sync') {
    match = msg.match;
    delay = 600;
    status(true);
    renderScore();
    if (account) loadPicks();
    request(api + '/chat')
      .then((r) => {
        r.messages.forEach(addChat);
      })
      .catch(() => {});
    request(api + '/leaderboard')
      .then((r) => {
        ranks = r.leaderboard;
        showRanks();
      })
      .catch(() => {});
  }
  if (msg.type === 'chat') addChat(msg.message);
  if (msg.type === 'leaderboard') {
    ranks = msg.leaderboard;
    showRanks();
    loadPicks();
  }
  if (msg.type === 'commentary') {
    const b = feed.find((b) => b.seq === msg.seq);
    if (b) {
      b.commentary = msg.commentary;
      b.commentarySource = msg.commentarySource || 'provider';
      b.ai = true;
      if (tab === 'feed') renderFeed();
    }
  }
  if (msg.type === 'summary' && match.previous?.score.innings === msg.innings) {
    match.previous.highlights = msg.highlights;
    match.previous.summarySource = msg.summarySource;
    renderTab();
  }
}
function connect() {
  if (!navigator.onLine) {
    status(false, 'Offline. Showing the last saved scorecard.');
    return;
  }
  clearTimeout(retry);
  const target = new URL('/ws', document.baseURI);
  target.protocol = target.protocol === 'https:' ? 'wss:' : 'ws:';
  target.searchParams.set('matchId', 'demo');
  target.searchParams.set('since', lastSeq);
  const ws = new WebSocket(target);
  socket = ws;
  lastSeen = Date.now();
  ws.onmessage = (e) => {
    if (socket === ws) receive(e);
  };
  ws.onclose = (e) => {
    if (socket !== ws) return;
    if (e.code === 1008) {
      lastSeq = 0;
      feed = [];
      match = null;
      boot();
      return;
    }
    status(
      false,
      navigator.onLine ? 'Reconnecting to live scores…' : 'Offline. Showing the last saved scorecard.',
    );
    if (navigator.onLine) {
      retry = setTimeout(connect, delay + Math.random() * 200);
      delay = Math.min(10000, delay * 2);
      if (delay > 2000) refresh();
    }
  };
}
// HTTP catch-up keeps the score usable on networks which filter WebSocket upgrades.
async function refresh() {
  if (polling || !navigator.onLine || socket?.readyState === WebSocket.OPEN) return;
  polling = true;
  try {
    const data = await request(api);
    const gap = data.match.seq - lastSeq;
    let missed =
      gap > data.balls.length ? (await request(api + '/balls?since=' + lastSeq)).balls : data.balls;
    if (socket?.readyState === WebSocket.OPEN) return;
    for (const b of missed) if (b.seq <= data.match.seq) addBall(b, false);
    if (data.match.seq === lastSeq) {
      match = data.match;
      ranks = data.leaderboard;
      chats = data.chats;
      status(true, 'Using HTTP updates while the live socket reconnects.');
      renderScore();
      messages();
      showRanks();
    }
  } catch {
    status(false, 'Reconnecting. Showing the last saved scorecard.');
  } finally {
    polling = false;
  }
}
async function boot() {
  try {
    const data = await request(api);
    pushKey = data.pushKey;
    if ($('aiNote')) $('aiNote').hidden = data.aiProvider !== 'Gemini';
    if (!match || data.match.seq < lastSeq) {
      match = data.match;
      feed = data.balls;
      lastSeq = match.seq;
    } else {
      // Restore late commentary edits also for balls that we have already acknowledged.
      const latest = new Map(data.balls.map((b) => [b.seq, b]));
      feed = feed.map((b) => latest.get(b.seq) || b);
      if (data.match.seq === lastSeq) match = data.match;
    }
    ranks = data.leaderboard;
    chats = data.chats;
    messages();
    renderScore();
    connect();
  } catch {
    status(
      false,
      match ? 'Offline. Showing the last saved scorecard.' : 'Unable to load the match. Retrying…',
    );
    retry = setTimeout(boot, 3000);
  }
}
window.addEventListener('online', () => {
  clearTimeout(retry);
  if (socket) socket.onclose = null;
  socket?.close();
  boot();
});
window.addEventListener('offline', () => {
  clearTimeout(retry);
  socket?.close();
  status(false, 'Offline. Showing the last saved scorecard.');
});
setInterval(() => {
  if (!navigator.onLine) return;
  if (socket && socket.readyState <= 1 && Date.now() - lastSeen > 9500) socket.close();
  else if (socket?.readyState === 3 && delay > 2000 && !polling) refresh();
}, 1500);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
session(account);
saveAlerts();
if (match) renderScore();
boot();
