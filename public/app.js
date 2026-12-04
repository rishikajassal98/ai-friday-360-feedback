const app = document.getElementById('app');
const SOURCES = ['self', 'manager', 'peer', 'direct_report', 'survey'];
const LABEL = { self: 'Self', manager: 'Manager', peer: 'Peer', direct_report: 'Direct report', survey: 'Survey', other: 'Other' };

// Every value from the server, feedback text especially, goes through esc() before it reaches the page.
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { 'content-type': 'application/json', ...opts.headers } });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || res.statusText);
  return body;
}

const tone = (s) => (s == null ? '' : s >= 0.35 ? 'pos' : s <= -0.15 ? 'neg' : 'mid');
const toneText = (s) => (s == null ? 'Not analyzed' : s >= 0.35 ? 'Positive' : s <= -0.15 ? 'Negative' : 'Mixed');
const pill = (s) => (s == null ? '<span class="small">Not analyzed</span>' : `<span class="pill ${tone(s)}">${toneText(s)} ${s > 0 ? '+' : ''}${s.toFixed(2)}</span>`);
// Diverging bar: center is neutral, fills left for negative and right for positive
const divBar = (s) => {
  const w = Math.abs(s) * 50;
  return `<div class="bar div" role="img" aria-label="${toneText(s)} ${s.toFixed(2)}"><i style="left:${s < 0 ? 50 - w : 50}%;width:${w}%;background:var(--${tone(s)})"></i></div>`;
};
const progress = (done, total) => `<div class="bar progress" role="img" aria-label="${done} of ${total} done"><i style="width:${total ? (done / total) * 100 : 0}%"></i></div>`;

function setNav(name) {
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === name));
}

async function loadSample(btn) {
  btn.disabled = true; btn.innerHTML = '<span class="spin"></span> Loading';
  await api('/api/sample', { method: 'POST' });
  location.hash = '#/'; route();
}

// ---------- Overview ----------
async function overview() {
  setNav('overview');
  const o = await api('/api/overview');
  if (!o.employees.length) {
    app.innerHTML = `<div class="card empty"><h1>No feedback yet</h1>
      <p class="sub">Upload JSON, CSV or text feedback, or start with the synthetic sample set.</p>
      <div class="row" style="justify-content:center"><button class="primary" id="sample">Load sample data</button><a class="btn" href="#/upload">Upload a file</a></div></div>`;
    document.getElementById('sample').onclick = (e) => loadSample(e.target);
    return;
  }
  const analyzed = o.employees.filter((e) => e.overall != null).length;
  app.innerHTML = `
    <h1>Feedback overview</h1>
    <p class="sub">Current cycle. Names of reviewers are never stored, and personal details in comments are masked on upload.</p>
    <div class="grid kpis">
      <div class="card kpi"><div class="n">${o.employees.length}</div><div class="l">Employees · ${analyzed} analyzed</div></div>
      <div class="card kpi"><div class="n">${o.feedback}</div><div class="l">Feedback entries</div></div>
      <div class="card kpi"><div class="n ${o.flagged ? 'mid' : ''}">${o.flagged}</div><div class="l">Comments flagged for bias or vagueness</div></div>
      <div class="card kpi"><div class="n">${o.actions_done}/${o.actions_total}</div><div class="l">Development actions done</div>${progress(o.actions_done, o.actions_total)}</div>
    </div>
    <div class="card" style="margin-bottom:16px">
      <h2>People</h2>
      <table><thead><tr><th>Employee</th><th>Sources covered</th><th>Sentiment</th><th>Growth areas</th><th>Plan progress</th><th>Flags</th></tr></thead>
      <tbody>${o.employees.map((e) => `
        <tr class="click" data-id="${esc(e.id)}" tabindex="0">
          <td><strong>${esc(e.name || e.id)}</strong><div class="small">${esc(e.role || '')}${e.department ? ' · ' + esc(e.department) : ''}</div></td>
          <td>${SOURCES.map((s) => `<span class="chip ${e.sources.includes(s) ? '' : 'off'}" title="${e.sources.includes(s) ? '' : 'Missing: '}${LABEL[s]}">${LABEL[s]}</span>`).join('')}
            <div class="small">${e.feedback_count} entries</div></td>
          <td>${pill(e.overall)}${e.stale ? '<div class="small">New feedback since last run</div>' : ''}</td>
          <td>${e.growth_areas.slice(0, 3).map((g) => `<div class="small">${esc(g)}</div>`).join('') || '<span class="small">-</span>'}</td>
          <td style="min-width:110px">${progress(e.actions_done, e.actions_total)}<div class="small">${e.actions_done}/${e.actions_total} done</div></td>
          <td>${e.flagged ? `<span class="pill mid">${e.flagged}</span>` : '<span class="small">0</span>'}</td>
        </tr>`).join('')}</tbody></table>
    </div>
    <div class="card">
      <h2>Organization themes</h2>
      ${o.themes.length ? `<p class="small" style="margin-top:-6px">Across analyzed employees, weakest first. Use this to plan group training.</p>
        ${o.themes.map((t) => `<div class="srow"><span>${esc(t.name)}<div class="small">${t.employees} people · ${t.mentions} mentions</div></span>${divBar(t.sentiment)}<span class="${tone(t.sentiment)}">${t.sentiment.toFixed(2)}</span></div>`).join('')}`
        : '<p class="small">Open an employee to run the analysis. Themes appear here once people are analyzed.</p>'}
    </div>`;
  app.querySelectorAll('tr[data-id]').forEach((tr) => {
    const go = () => (location.hash = `#/e/${tr.dataset.id}`);
    tr.onclick = go; tr.onkeydown = (ev) => ev.key === 'Enter' && go();
  });
}

// ---------- Employee ----------
async function employee(id) {
  setNav('');
  let d = await api(`/api/employees/${encodeURIComponent(id)}`);
  if (!d.analysis) {
    renderEmployee(d, true);
    d = await api(`/api/employees/${encodeURIComponent(id)}/analyze`, { method: 'POST' });
  }
  renderEmployee(d, false);
}

function renderEmployee(d, busy) {
  const { employee: e, analysis: a, feedback, actions } = d;
  const sentences = (a?.sentences || []).reduce((m, x) => m.set(x.id, [...(m.get(x.id) || []), x]), new Map());
  // Each sentence shows its own score and themes, so every number on the page can be traced to the words behind it
  const explain = (f) => (sentences.get(f.id) || [{ text: f.comment }]).map((x) => x.score == null ? esc(x.text)
    : `<span class="sent ${tone(x.score)}" title="${esc(x.themes.join(', ') || 'No theme')}">${esc(x.text)} <small>${x.score > 0 ? '+' : ''}${x.score.toFixed(2)}</small></span>`).join(' ');
  const rewrites = new Map((a?.rewrites || []).map((r) => [r.feedback_id, r.suggestion]));
  const planned = new Set(actions.map((x) => x.title));
  const done = actions.filter((x) => x.status === 'done').length;
  const refs = (ids) => (ids?.length ? `<span class="small">Based on ${ids.map((i) => `<a href="#/e/${esc(e.id)}/fb${i}">#${i}</a>`).join(', ')}</span>` : '');
  app.innerHTML = `
    <div class="head">
      <div><a href="#/" class="small">← Overview</a><h1>${esc(e.name || e.id)}</h1>
        <div class="small">${esc(e.role || '')}${e.department ? ' · ' + esc(e.department) : ''} · ${feedback.length} feedback entries · ID ${esc(e.id)}</div></div>
      <div class="row">
        <button id="rerun" ${busy ? 'disabled' : ''}>${busy ? '<span class="spin"></span> Analyzing' : 'Re-run analysis'}</button>
        <button id="erase" class="danger">Delete employee data</button>
      </div>
    </div>
    ${busy ? '<div class="note">Analyzing anonymized feedback.</div>' : ''}
    ${a ? `<div class="note ${a.stale ? 'warn' : ''}">${a.mode === 'claude' ? 'AI-generated by Claude' : 'Explainable NLP analysis, run locally with no LLM. Hover a sentence to see its themes'} · ${new Date(a.created_at).toLocaleString()}.
      ${a.stale ? '<strong>New feedback arrived since this run. Re-run to include it.</strong>' : ''} Suggestions support a conversation; a person makes every decision.</div>` : ''}
    ${a ? `
    <div class="grid two" style="margin-bottom:16px">
      <div class="card"><h2>Summary</h2><p style="margin-top:0">${esc(a.summary)}</p>
        <div class="row"><span>Overall</span>${pill(a.overall)}</div></div>
      <div class="card"><h2>Sentiment by source</h2>
        ${SOURCES.concat('other').filter((s) => a.by_source[s] != null).map((s) => `<div class="srow"><span>${LABEL[s]}</span>${divBar(a.by_source[s])}<span class="${tone(a.by_source[s])}">${a.by_source[s].toFixed(2)}</span></div>`).join('')}
        ${SOURCES.filter((s) => a.by_source[s] == null).length ? `<p class="small">No input yet from: ${SOURCES.filter((s) => a.by_source[s] == null).map((s) => LABEL[s]).join(', ')}.</p>` : ''}</div>
    </div>
    <div class="grid two" style="margin-bottom:16px">
      <div class="card"><h2>Themes</h2>
        ${a.themes.map((t) => `<div class="srow"><span>${esc(t.name)}</span>${divBar(t.sentiment)}<span class="small">${t.evidence_ids.length} refs</span></div>`).join('') || '<p class="small">No themes found.</p>'}</div>
      <div class="card">
        <h2>Strengths</h2><ul class="clean">${a.strengths.map((s) => `<li>${esc(s)}</li>`).join('') || '<li class="small">None identified</li>'}</ul>
        <h2 style="margin-top:16px">Growth areas</h2><ul class="clean">${a.growth_areas.map((s) => `<li>${esc(s)}</li>`).join('') || '<li class="small">None identified</li>'}</ul>
        ${a.blind_spots.length ? `<h2 style="margin-top:16px">Blind spots</h2><p class="small" style="margin-top:-8px">Where the self review differs from others</p><ul class="clean">${a.blind_spots.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
        ${a.hidden_strengths?.length ? `<h2 style="margin-top:16px">Hidden strengths</h2><p class="small" style="margin-top:-8px">Where others see more than the self review does</p><ul class="clean">${a.hidden_strengths.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
      </div>
    </div>
    <div class="grid two" style="margin-bottom:16px">
      <div class="card"><h2>Recommended development actions</h2>
        ${a.recommendations.map((r, i) => `<div class="rec"><h3>${esc(r.title)}</h3><div class="small">${esc(r.theme)} · about ${Number(r.timeframe_weeks) || 6} weeks</div>
          <p style="margin:6px 0;font-size:14px">${esc(r.why)}</p><ol>${r.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
          <div class="row" style="justify-content:space-between">${refs(r.evidence_ids)}
          <button class="primary" data-rec="${i}" ${planned.has(r.title) ? 'disabled' : ''}>${planned.has(r.title) ? 'In plan' : 'Add to plan'}</button></div></div>`).join('') || '<p class="small">No recommendations.</p>'}
      </div>
      <div class="card"><h2>Action plan</h2>
        ${actions.length ? `${progress(done, actions.length)}<p class="small">${done} of ${actions.length} done</p>
          <table><tbody>${actions.map((x) => `<tr><td><strong>${esc(x.title)}</strong><div class="small">${esc(x.theme || '')}${x.due ? ' · due ' + esc(x.due) : ''}</div></td>
            <td style="width:120px"><label class="small" for="st${x.id}" style="position:absolute;left:-9999px">Status</label>
            <select id="st${x.id}" data-action="${x.id}">${['todo', 'doing', 'done'].map((s) => `<option value="${s}" ${x.status === s ? 'selected' : ''}>${{ todo: 'To do', doing: 'In progress', done: 'Done' }[s]}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table>`
          : '<p class="small">Add recommended actions to build a plan, then track progress here.</p>'}
      </div>
    </div>` : ''}
    <div class="card"><h2>Feedback (anonymized)</h2>
      ${feedback.map((f) => `<div class="fb" id="fb${f.id}"><div class="row"><span class="small">#${f.id}</span><span class="chip">${LABEL[f.source] || esc(f.source)}</span>
        ${f.rating ? `<span class="small">Rating ${f.rating}/5</span>` : ''}${f.date ? `<span class="small">${esc(f.date)}</span>` : ''}</div>
        <div style="margin-top:4px">${explain(f)}</div>
        ${f.flags.map((g) => `<div class="flag"><strong>${esc(g.type)}:</strong> ${esc(g.why)} ${esc(g.fix)}</div>`).join('')}
        ${rewrites.has(f.id) ? `<div class="rewrite"><strong>Constructive rewrite:</strong> ${esc(rewrites.get(f.id))}</div>` : ''}</div>`).join('')}
    </div>`;

  document.getElementById('rerun').onclick = async (ev) => {
    ev.target.disabled = true; ev.target.innerHTML = '<span class="spin"></span> Analyzing';
    renderEmployee(await api(`/api/employees/${encodeURIComponent(e.id)}/analyze`, { method: 'POST' }), false);
  };
  document.getElementById('erase').onclick = async () => {
    if (!confirm(`Delete all feedback, analysis and plans for ${e.name || e.id}? This cannot be undone.`)) return;
    await api(`/api/employees/${encodeURIComponent(e.id)}`, { method: 'DELETE' });
    location.hash = '#/';
  };
  app.querySelectorAll('[data-rec]').forEach((b) => (b.onclick = async () => {
    const r = a.recommendations[b.dataset.rec];
    b.disabled = true;
    await api(`/api/employees/${encodeURIComponent(e.id)}/actions`, { method: 'POST',
      body: JSON.stringify({ title: r.title, detail: r.steps.join('\n'), theme: r.theme, weeks: r.timeframe_weeks }) });
    renderEmployee(await api(`/api/employees/${encodeURIComponent(e.id)}`), false);
  }));
  app.querySelectorAll('[data-action]').forEach((s) => (s.onchange = async () => {
    await api(`/api/actions/${s.dataset.action}`, { method: 'PATCH', body: JSON.stringify({ status: s.value }) });
    renderEmployee(await api(`/api/employees/${encodeURIComponent(e.id)}`), false);
  }));
}

// ---------- Upload ----------
function upload() {
  setNav('upload');
  app.innerHTML = `
    <h1>Add feedback</h1>
    <p class="sub">Upload survey exports, performance reviews or peer inputs. Reviewer identities are dropped and personal details are masked before anything is stored.</p>
    <div class="card" style="margin-bottom:16px">
      <div class="drop" id="drop"><p><strong>Drop a .json, .csv or .txt file here</strong></p>
        <label class="btn" for="file">Choose file</label><input type="file" id="file" accept=".json,.csv,.txt" hidden>
        <p class="small">or <button id="sample" type="button">load the synthetic sample set</button></p></div>
      <div id="result" aria-live="polite" style="margin-top:16px"></div>
    </div>
    <div class="card"><h2>Formats</h2>
      <p class="small"><strong>JSON</strong>: an array of objects. <strong>CSV</strong>: a header row with the same field names. Fields: <code>employee_id</code> (required), <code>comment</code> (required),
      <code>source</code> (self, manager, peer, direct_report, survey), <code>rating</code> (1 to 5), <code>employee_name</code>, <code>role</code>, <code>department</code>, <code>reviewer</code>, <code>date</code>.</p>
      <p class="small"><strong>TXT</strong>: one entry per line, <code>employee_id | source | comment</code>.</p>
      <p class="small">Systems can post the same data to <code>POST /api/feedback</code>. See docs/API.md.</p></div>`;
  const result = document.getElementById('result');
  const send = async (file) => {
    result.innerHTML = '<span class="spin"></span> Processing';
    try {
      const r = await api('/api/feedback', { method: 'POST', body: JSON.stringify({ filename: file.name, content: await file.text() }) });
      result.innerHTML = `<div class="note">${r.accepted} entries added from ${esc(r.file)}. ${r.pii_masked} personal details masked, ${r.reviewer_identities_dropped} reviewer identities dropped.
        ${r.rejected ? `<br><strong>${r.rejected} rows skipped:</strong> ${r.errors.slice(0, 5).map(esc).join('; ')}` : ''}</div><a href="#/">Go to overview →</a>`;
    } catch (err) { result.innerHTML = `<div class="note warn">${esc(err.message)}</div>`; }
  };
  const drop = document.getElementById('drop');
  document.getElementById('file').onchange = (ev) => ev.target.files[0] && send(ev.target.files[0]);
  document.getElementById('sample').onclick = (ev) => loadSample(ev.target);
  drop.ondragover = (ev) => { ev.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (ev) => { ev.preventDefault(); drop.classList.remove('over'); ev.dataTransfer.files[0] && send(ev.dataTransfer.files[0]); };
}

// ---------- Audit ----------
async function audit() {
  setNav('audit');
  const rows = await api('/api/audit');
  app.innerHTML = `<h1>Audit log</h1><p class="sub">Every upload, AI analysis, plan change and deletion. AI runs record the model, a hash of the exact input, and token use.</p>
    <div class="card"><table><thead><tr><th>Time (UTC)</th><th>User</th><th>Event</th><th>Employee</th><th>Details</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td class="small" style="white-space:nowrap">${esc(r.ts)}</td><td>${esc(r.actor)}</td><td><span class="chip">${esc(r.action)}</span></td>
      <td>${esc(r.employee_id || '')}</td><td><pre>${esc(JSON.stringify(r.detail, null, 1).slice(0, 600))}</pre></td></tr>`).join('') || '<tr><td colspan="5" class="small">Nothing yet</td></tr>'}
    </tbody></table></div>`;
}

// ---------- Router ----------
async function route() {
  const h = location.hash.slice(1) || '/';
  const m = h.match(/^\/e\/([\w-]+)(?:\/fb(\d+))?$/);
  const scroll = () => m?.[2] && document.getElementById(`fb${m[2]}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  // Jumping to an evidence comment on the page already shown should not reload it
  if (m?.[2] && document.getElementById(`fb${m[2]}`)) return scroll();
  try {
    if (m) { await employee(m[1]); scroll(); }
    else if (h === '/upload') upload();
    else if (h === '/audit') await audit();
    else await overview();
  } catch (err) {
    app.innerHTML = `<div class="card"><h2>Something went wrong</h2><p>${esc(err.message)}</p><a href="#/">Back to overview</a></div>`;
  }
}

window.addEventListener('hashchange', route);
route();

api('/api/status').then((s) => {
  const el = document.getElementById('mode');
  el.textContent = s.ai ? `AI: ${s.model}` : 'Explainable NLP · no LLM';
  el.classList.toggle('ai', s.ai);
});
