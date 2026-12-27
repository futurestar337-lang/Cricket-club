const h = htm.bind(React.createElement), { useState, useEffect } = React;
const now = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const rs = n => 'Rs ' + Number(n || 0).toLocaleString();
const sum = (a, k) => a.reduce((t, r) => t + Number(r[k] || 0), 0);
const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function csv(name, list) {
  if (!list.length) return alert('No records yet');
  const keys = Object.keys(list[0]).filter(k => k !== '_row' && k !== 'Photo' && k !== 'Request ID');
  const cell = v => '"' + String(v).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""') + '"';
  const text = [keys, ...list.map(r => keys.map(k => r[k]))].map(r => r.map(cell).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv' }));
  a.download = name + '.csv'; a.click();
}

// Shrinks a photo so it fits inside one sheet cell
async function shrink(file) {
  const img = await createImageBitmap(file), c = document.createElement('canvas');
  const s = Math.min(img.width, img.height);
  c.width = c.height = 220;
  c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 220, 220);
  return c.toDataURL('image/jpeg', 0.75);
}
const face = (name, photo) => photo ? h`<img class="face" src=${photo} alt=""/>` : h`<span class="face">${String(name || '?')[0].toUpperCase()}</span>`;

function PayBox({ pay, busy, onPay, onClose }) {
  const [amount, setAmount] = useState(pay.r['Remaining Amount']), [method, setMethod] = useState('Cash');
  return h`<div class="sheet"><div class="box"><h3>💰 ${pay.r['Player Name']}</h3><p>Due: ${rs(pay.r['Remaining Amount'])}</p>
    <label>Amount (minus corrects a mistake)<input type="number" value=${amount} onChange=${e => setAmount(e.target.value)}/></label>
    <select value=${method} onChange=${e => setMethod(e.target.value)}>${['Cash', 'JazzCash', 'Easypaisa', 'Bank'].map(m => h`<option key=${m}>${m}</option>`)}</select>
    <button class="p" disabled=${busy || !Number(amount)} onClick=${() => onPay(amount, method)}>${busy ? 'Saving…' : 'Add money'}</button> <button onClick=${onClose}>Cancel</button></div></div>`;
}

function Form({ fields, start, label, onSave, busy }) {
  const init = () => ({ newId: 'ID-' + rid().toUpperCase(), ...start });
  const [v, set] = useState(init);
  return h`<form class="card" key=${v.newId} onSubmit=${async e => { e.preventDefault(); if (await onSave(v)) set(init()); }}>
    ${fields.map(([k, type, opts]) => h`<label key=${k}>${k}
      ${type === 'file' ? h`<div>${v[k] && face('', v[k])}<input type="file" accept="image/*" onChange=${async e => { const f = e.target.files[0]; if (f) { const url = await shrink(f); set(o => ({ ...o, [k]: url })); } }}/></div>`
      : opts ? h`<select value=${v[k] || opts[0]} onChange=${e => set({ ...v, [k]: e.target.value })}>${opts.map(o => h`<option key=${o}>${o}</option>`)}</select>`
      : h`<input type=${type} required value=${v[k] ?? ''} onChange=${e => set({ ...v, [k]: e.target.value })}/>`}</label>`)}
    <button class="p" disabled=${busy}>${busy ? 'Saving…' : label}</button></form>`;
}

function App() {
  const [pin, setPin] = useState(sessionStorage.pin || '');
  const [data, setData] = useState(null), [tab, setTab] = useState('Home'), [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false), [q, setQ] = useState(''), [edit, setEdit] = useState(null), [receipt, setReceipt] = useState(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [paying, setPaying] = useState(null);
  useEffect(() => { const f = () => setOnline(navigator.onLine); addEventListener('online', f); addEventListener('offline', f); }, []);

  async function api(action, d, key = pin) {
    const res = await fetch(API_URL, { method: 'POST', body: JSON.stringify({ action, data: d, pin: key }), signal: AbortSignal.timeout(60000) });
    const j = await res.json();
    if (!j.ok) throw Error(j.error);
    return j.result;
  }
  async function run(action, d) {
    if (!navigator.onLine) { setMsg('You are offline. Nothing was saved.'); return false; }
    setBusy(true); setMsg('');
    try {
      const result = action === 'load' ? null : await api(action, d);
      setData(await api('load')); sessionStorage.pin = pin;
      if (result !== null) setMsg(action === 'bill' ? result + ' fee records created' : 'Saved: ' + result);
      return result === null ? true : result;
    } catch (e) {
      setMsg(e.name === 'TimeoutError' || e instanceof TypeError ? 'Connection problem. Your entry is still here; press the button again. It will not be saved twice.' : e.message);
      return false;
    } finally { setBusy(false); }
  }
  // The same payment keeps its request ID until the server confirms it
  async function pay(amount, method) {
    const { kind, r, idKey } = paying;
    const key = ['req', r[idKey], r['Paid Amount'], amount].join('|');
    const requestId = localStorage[key] || (localStorage[key] = rid());
    const no = await run('pay', { kind, id: r[idKey], amount, method, requestId });
    if (no) { setPaying(null); delete localStorage[key]; setReceipt({ no, name: r['Player Name'], id: r['Player ID'], kind, amount, method, date: now, left: r['Remaining Amount'] - amount }); }
  }

  if (!data) return h`<header>Futures Start Cricket Club</header><main><p>${msg}</p>
    <input type="password" placeholder="Club PIN" value=${pin} onChange=${e => setPin(e.target.value)}/>
    <button class="p" disabled=${busy} onClick=${() => run('load')}>${busy ? 'Opening…' : 'Open club records'}</button></main>`;

  const P = data.Players, M = data['Monthly Fees'], X = data['Match Fees'], E = data.Expenses, T = data.Tournaments, H = data['Payment History'];
  const match = r => (r['Full Name'] || r['Player Name'] || '').toString().toLowerCase().includes(q.toLowerCase()) || String(r['Player ID']).toLowerCase().includes(q.toLowerCase());
  const search = h`<input placeholder="Search name or Player ID" value=${q} onChange=${e => setQ(e.target.value)}/>`;
  const line = (key, a, b, btn, pid) => h`<div class="row" key=${key}>${pid && face(a, P.find(p => p['Player ID'] === pid)?.Photo)}<div class="grow"><b>${a}</b><br/><small>${b}</small></div>${btn}</div>`;

  const fees = (kind, list, idKey, when, total) => h`<${React.Fragment} key=${kind}>
    <${Form} key=${kind} busy=${busy} label="Create fees for active players" fields=${[[when, when === 'Month' ? 'month' : 'date'], ['Fee', 'number']]} onSave=${v => run('bill', { kind, when: v[when], total: v.Fee })}/>
    ${search}${list.filter(match).reverse().map(r => line(r[idKey], r['Player Name'], `${r[when]}, paid ${rs(r['Paid Amount'])} of ${rs(r[total])}, due ${rs(r['Remaining Amount'])}`,
      h`<button disabled=${busy} class="p" onClick=${() => setPaying({ kind, r, idKey })}>+ Add money</button>`, r['Player ID']))}<//>`;

  const records = (action, idKey, fields, list, title, sub) => h`<${React.Fragment} key=${action}>
    <${Form} key=${edit ? edit[idKey] : action} start=${edit || {}} busy=${busy} label=${edit ? 'Save changes' : 'Add'} fields=${fields}
      onSave=${async v => { const d = { ...v }; fields.forEach(([k, , o]) => o && (d[k] = d[k] || o[0])); const ok = await run(action, d); if (ok) setEdit(null); return ok; }}/>
    ${edit && h`<button onClick=${() => setEdit(null)}>Cancel edit</button>`}
    ${action === 'savePlayer' && search}
    ${list.filter(r => action !== 'savePlayer' || match(r)).map(r => line(r[idKey], r[title], sub(r), h`<button onClick=${() => { setEdit(r); scrollTo(0, 0); }}>Edit</button>`, action === 'savePlayer' && r[idKey]))}<//>`;

  const month = now.slice(0, 7), income = sum(H, 'Amount'), spent = sum(E, 'Amount');
  const views = {
    Home: () => h`<${React.Fragment}><div class="grid">${[['🧢', 'Active players', P.filter(p => p.Status === 'Active').length, 'Players'],
      ['💵', 'Collected this month', rs(sum(H.filter(t => String(t.Date).startsWith(month)), 'Amount')), 'History'],
      ['📅', 'Unpaid monthly', rs(sum(M, 'Remaining Amount')), 'Monthly'], ['🏏', 'Unpaid match', rs(sum(X, 'Remaining Amount')), 'Match'],
      ['💰', 'Total collected', rs(income), 'History'], ['🧾', 'Expenses', rs(spent), 'Expenses'], ['🏆', 'Balance', rs(income - spent), 'Backup']]
      .map(([i, a, b, to], n) => h`<button class="tile" key=${a} style=${{ '--h': [150, 205, 28, 350, 265, 12, 45][n], animationDelay: n * 70 + 'ms' }} onClick=${() => setTab(to)}><small>${a}</small><b>${b}</b></button>`)}</div>
      <div class="quick">${[['+ Monthly fee money', 'Monthly', '#16875a'], ['+ Match fee money', 'Match', '#1b6fa8'], ['+ Add expense', 'Expenses', '#a62632'], ['+ New player', 'Players', '#b4650f']]
      .map(([a, to, c]) => h`<button key=${to} style=${{ background: c }} onClick=${() => { setTab(to); scrollTo(0, 0); }}>${a}</button>`)}</div><//>`,
    Players: () => records('savePlayer', 'Player ID', [['Full Name', 'text'], ['Phone Number', 'tel'], ['Age', 'number'], ['Joining Date', 'date'], ['Status', '', ['Active', 'Inactive']], ['Photo', 'file']], P, 'Full Name', r => `${r['Player ID']}, ${r['Phone Number']}, ${r.Status}`),
    Monthly: () => fees('monthly', M, 'Payment ID', 'Month', 'Total Fee'),
    Match: () => fees('match', X, 'Match ID', 'Match Date', 'Match Fee'),
    Tournaments: () => records('saveTournament', 'Tournament ID', [['Tournament Name', 'text'], ['Registration Fee', 'number'], ['Date', 'date'], ['Participating Players', 'text']], T, 'Tournament Name', r => `${r.Date}, ${rs(r['Registration Fee'])}, ${r['Participating Players']}`),
    Expenses: () => records('saveExpense', 'Expense ID', [['Expense Name', 'text'], ['Category', 'text'], ['Amount', 'number'], ['Date', 'date'], ['Description', 'text']], E, 'Expense Name', r => `${r.Date}, ${r.Category}, ${rs(r.Amount)}`),
    History: () => [search, ...H.map(t => ({ ...t, name: P.find(p => p['Player ID'] === t['Player ID'])?.['Full Name'] })).filter(t => match({ ...t, 'Player Name': t.name })).reverse().map(t => line(t['Transaction ID'], t.name, `${t.Date}, ${t['Payment Type']}, ${rs(t.Amount)}`,
      h`<button onClick=${() => setReceipt({ no: t['Receipt Number'], name: t.name, id: t['Player ID'], kind: t['Payment Type'], amount: t.Amount, date: t.Date })}>Receipt</button>`))],
    Backup: () => h`<p><button class="p" disabled=${busy} onClick=${() => run('backup')}>Copy sheet to Google Drive</button></p>
      ${Object.keys(data).map(n => h`<p key=${n}><button onClick=${() => csv(n, data[n])}>Export ${n} CSV</button></p>`)}`
  };
  return h`<header><span class="ball"></span>Futures Start Cricket Club</header><main>
    ${paying && h`<${PayBox} pay=${paying} busy=${busy} onPay=${pay} onClose=${() => setPaying(null)}/>`}
    <nav>${Object.keys(views).map(t => h`<button key=${t} class=${t === tab ? 'p' : ''} onClick=${() => { setTab(t); setEdit(null); setQ(''); }}>${t}</button>`)}
    <button disabled=${busy} onClick=${() => run('load')}>Refresh</button></nav>
    ${(!online || msg || busy) && h`<p class="msg" role="status">${!online ? 'Offline: showing last loaded data' : busy ? 'Working…' : msg}</p>`}
    ${receipt && h`<div class="receipt row"><div><h2>Futures Start Cricket Club</h2>Receipt ${receipt.no}<br/>Date: ${receipt.date}<br/>Player: ${receipt.name} (${receipt.id})<br/>Fee: ${receipt.kind}<br/>Amount: <b>${rs(receipt.amount)}</b><br/>${receipt.method}${receipt.left !== undefined && h`<br/>Remaining: ${rs(receipt.left)}`}<p><button class="p" onClick=${() => print()}>Print</button> <button onClick=${() => setReceipt(null)}>Close</button></p></div></div>`}
    <div class="view" key=${tab}>${views[tab]()}</div></main>`;
}
ReactDOM.createRoot(document.getElementById('root')).render(h`<${App}/>`);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
