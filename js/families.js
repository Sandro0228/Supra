import { $, appState, esc, skel, t, tn, uid } from './core.js';
import { commit, mkGuest, toast } from './state.js';
import { OPEN, QRLIB, det, loadScript, logSafe, renderLeft } from './panels.js';
import { offerGroups } from './groups.js';
import { fname, modal, offerFile } from './files.js';
import { feat, lockBox, paywall } from './access.js';
/* G6b family links: in the Guests tab the couple make a link for relatives ("Bride's parents", "Aunt Nana") with a side
   and an optional group, and send it (copy, WhatsApp, QR). Whoever has a link adds names on the family page
   (/f/<token>, G6c); the couple review them (G6d). Links live in their own table (public.family_links, migration
   017), not in the plan, so they are saved right away and are not part of undo. Part of the planner; see js/README.md.
   G6d: the names families sent wait at the top of the section ("From the families · 7 new") until the couple add
   them (into Unseated guests, one undoable change, free limit as usual) or don't; the family page shows which. */
const FAM = {
  list: null,
  names: [],
  busy: false,
  err: '',
  label: '',
  side: '',
  group: '',
  confirm: null,
  made: null,
  tick: new Map(), // names ticked or unticked by hand; the rest follow tickedByDefault
  saving: false,
  opened: false
};
const SIDES = ['', 'bride', 'groom', 'both'];
const famLink = l => `${location.origin}/f/${l.token}`;
const famById = id => (FAM.list || []).find(l => l.id === id);

async function famLoad() {
  if (!appState.SB || !appState.ROW || FAM.busy) return;
  FAM.busy = true;
  FAM.err = '';
  try {
    const [a, b] = await Promise.all([
      appState.SB.from('family_links').select('*').eq('event_id', appState.ROW.id).order('created_at'),
      appState.SB.from('family_names')
        .select('id,link_id,name,group_name,hh,status')
        .eq('event_id', appState.ROW.id)
        .order('sent_at')
    ]);
    if (a.error) throw a.error;
    if (b.error) throw b.error;
    FAM.list = a.data || [];
    FAM.names = b.data || [];
    // G6d: names waiting for the couple open the section once per visit
    if (!FAM.opened && waiting().length) {
      FAM.opened = true;
      OPEN.add('families');
    }
  } catch (e) {
    logSafe('families', e);
    FAM.err = t('famLoadErr');
  }
  FAM.busy = false;
  famRender();
}
/* Redraws only this section: the rest of the Guests tab (a list being typed into "Add guests", other open
   sections) stays as it is. */
function famRender(focus) {
  const d = document.querySelector('#left details[data-sec=families]');
  if (!d) return;
  const active = document.activeElement,
    inside = d.contains(active) ? active?.id : null,
    tmp = document.createElement('div');
  tmp.innerHTML = famSection();
  d.replaceWith(tmp.firstElementChild);
  const el = focus ? document.querySelector(focus) : inside ? $('#' + CSS.escape(inside)) : null;
  if (el) el.focus({ preventScroll: true });
}
// "3 waiting · 5 added" for one link
function famCounts(l) {
  const mine = FAM.names.filter(n => n.link_id === l.id),
    n = s => mine.filter(x => x.status === s).length,
    parts = [];
  if (n('waiting')) parts.push(tn('famWaitingN', n('waiting')));
  if (n('added')) parts.push(tn('famAddedN', n('added')));
  return parts.length ? parts.join(' · ') : t('famNoneYet');
}
function famRow(l) {
  const nm = l.label || t('famNoLabel'),
    sr = `<span class="sr"> · ${esc(nm)}</span>`,
    msg = t('famMsg', { event: appState.S.event.name || '', link: famLink(l) });
  return `<li class="invrow famrow${l.open ? '' : ' off'}${FAM.made === l.id ? ' new' : ''}" data-fam-row="${esc(l.id)}">
    <div class="invtop"><b>${esc(nm)}</b>${l.open ? '' : `<span class="chip small">${t('famOff')}</span>`}</div>
    <p class="small muted">${esc([l.side ? t(l.side) : '', l.group_name].filter(Boolean).join(' · ') || t('famNoSide'))} · ${esc(famCounts(l))}</p>
    ${
      l.open
        ? `<div class="row invsend"><button type="button" class="btn sm" data-fam="copy" data-id="${esc(l.id)}">${t('famCopy')}${sr}</button><a class="btn sm" href="https://wa.me/?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener noreferrer">WhatsApp${sr}</a><button type="button" class="btn sm" data-fam="qr" data-id="${esc(l.id)}">QR${sr}</button></div>`
        : ''
    }
    <div class="row"><button type="button" class="linkbtn" data-fam="${l.open ? 'off' : 'on'}" data-id="${esc(l.id)}">${t(l.open ? 'famTurnOff' : 'famTurnOn')}${sr}</button><button type="button" class="linkbtn" data-fam="rotate" data-id="${esc(l.id)}">${t('famNewLink')}${sr}</button></div>
    ${
      FAM.confirm === l.id
        ? `<div class="confirm" role="group" aria-label="${esc(t('famRotateQ'))}"><span>${t('famRotateQ')}</span><div class="row"><button type="button" class="btn sm primary" data-fam="rotate-yes" data-id="${esc(l.id)}">${t('famRotateYes')}</button><button type="button" class="btn sm" data-fam="nope" data-id="${esc(l.id)}">${t('keepIt')}</button></div></div>`
        : ''
    }
  </li>`;
}
/* ---------- G6d the review ---------- */
const waiting = () => FAM.names.filter(n => n.status === 'waiting');
/* Each waiting name with what the planner knows about it: already in the plan (same skeleton, so Latin and Georgian
   spellings match) or sent twice (by another link, or twice by one). Those start unticked; the rest ticked. */
function review() {
  const have = new Set(Object.values(appState.S.guests).map(g => skel(g.name))),
    seen = new Set();
  return waiting().map(n => {
    const k = skel(n.name),
      r = { n, inPlan: have.has(k), twice: seen.has(k) };
    seen.add(k);
    r.ticked = FAM.tick.has(n.id) ? FAM.tick.get(n.id) : !r.inPlan && !r.twice;
    return r;
  });
}
function reviewBox() {
  const rs = review();
  if (!rs.length) return '';
  const on = rs.filter(r => r.ticked).length,
    off = FAM.saving ? ' disabled aria-busy="true"' : '',
    byLink = new Map();
  rs.forEach(r => {
    if (!byLink.has(r.n.link_id)) byLink.set(r.n.link_id, []);
    byLink.get(r.n.link_id).push(r);
  });
  let h = `<div class="famreview" role="group" aria-labelledby="famrev-h"><h3 id="famrev-h" tabindex="-1">${esc(t('famRevTitle'))} · ${esc(tn('famNewN', rs.length))}</h3><p class="small muted">${t('famRevHint')}</p>`;
  byLink.forEach((list, lid) => {
    const l = famById(lid) || {};
    h += `<p class="lbl famfrom">${esc([l.label || t('famNoLabel'), l.side ? t(l.side) : '', l.group_name].filter(Boolean).join(' · '))}</p><ul class="famnames">${list
      .map(
        r =>
          `<li><label><input type="checkbox" id="famck-${esc(r.n.id)}" data-famck="${esc(r.n.id)}"${r.ticked ? ' checked' : ''}${off}><span>${esc(r.n.name)}${r.n.group_name ? ` <small class="muted">${esc(r.n.group_name)}</small>` : ''}</span>${r.inPlan ? `<span class="chip small">${t('famInPlan')}</span>` : r.twice ? `<span class="chip small">${t('famTwice')}</span>` : ''}</label></li>`
      )
      .join('')}</ul>`;
  });
  if (FAM.confirm === 'decline')
    h += `<div class="confirm" role="group" aria-label="${esc(tn('famDeclineQ', on))}"><span>${esc(tn('famDeclineQ', on))}</span><div class="row"><button type="button" class="btn sm" data-fam="decline-yes"${off}>${t('famDeclineYes')}</button><button type="button" class="btn sm" data-fam="decline-no">${t('keepIt')}</button></div></div>`;
  else
    h += `<div class="row"><button type="button" class="btn primary" data-fam="add"${on ? off : ' disabled'}>${esc(tn('famAddN', on))}</button><button type="button" class="btn" data-fam="decline"${on ? off : ' disabled'}>${esc(tn('famDeclineN', on))}</button></div>`;
  return h + '</div>';
}
// Marks names added or declined on the server; the family page shows it.
async function famMark(ids, status) {
  // in batches: every id goes into the address, which a few hundred would make too long for the server
  let error = null;
  for (let i = 0; i < ids.length && !error; i += 100)
    ({ error } = await appState.SB.from('family_names')
      .update({ status })
      .in('id', ids.slice(i, i + 100)));
  if (error) {
    logSafe('fammark', error);
    return false;
  }
  FAM.names.forEach(n => ids.includes(n.id) && (n.status = status));
  ids.forEach(id => FAM.tick.delete(id));
  return true;
}
/* Add: the ticked names go to Unseated guests with their link's side and their group (from the family's "# heading",
   else the link's group); people sent together as a household stay one. One undoable change; a free plan that would
   pass its limit opens the pass panel and nothing is marked. */
async function famAdd() {
  const picked = review().filter(r => r.ticked);
  if (!picked.length || FAM.saving) return;
  const before = new Set(Object.keys(appState.S.guests));
  const ok = commit(() => {
    const hh = {};
    picked.forEach(({ n }) => {
      const l = famById(n.link_id) || {},
        extra = { group: n.group_name || l.group_name || '', side: l.side || '' };
      if (n.hh) extra.hh = hh[n.link_id + ':' + n.hh] = hh[n.link_id + ':' + n.hh] || uid();
      appState.S.waiting.push(mkGuest(n.name, undefined, extra));
    });
  });
  if (!ok) return;
  const fresh = Object.keys(appState.S.guests).filter(id => !before.has(id));
  FAM.saving = true;
  famRender();
  const marked = await famMark(
    picked.map(r => r.n.id),
    'added'
  );
  FAM.saving = false;
  offerGroups(fresh);
  renderLeft();
  toast(marked ? tn('famAddedToast', fresh.length) : t('famMarkErr'));
  ($('#famrev-h') || $('#left details[data-sec=families] summary'))?.focus({ preventScroll: true });
}
async function famDecline() {
  const ids = review()
    .filter(r => r.ticked)
    .map(r => r.n.id);
  FAM.confirm = null;
  if (!ids.length) return famRender();
  FAM.saving = true;
  famRender();
  const ok = await famMark(ids, 'declined');
  FAM.saving = false;
  toast(ok ? tn('famDeclinedToast', ids.length) : t('famMarkErr'));
  famRender('#famrev-h');
  if (!$('#famrev-h')) $('#left details[data-sec=families] summary')?.focus({ preventScroll: true });
}

/* The Guests tab's "Ask the families" section. */
function famSection() {
  let body = `<p class="small muted">${t('famHint')}</p>`;
  if (FAM.err)
    body += `<div class="confirm danger" role="alert"><span>${esc(FAM.err)}</span><div class="row"><button type="button" class="btn sm" data-fam="reload">${t('invRetry')}</button></div></div>`;
  else if (!FAM.list) {
    // loaded when the section is first opened (the Guests tab's toggle listener in actions.js), or here if it
    // is drawn open before that
    if (!FAM.busy && OPEN.has('families')) setTimeout(famLoad);
    body += `<p class="small muted" role="status">${t('invLoading')}</p>`;
  } else {
    body += reviewBox();
    if (FAM.list.length)
      body += `<ul class="invlist famlist" aria-label="${esc(t('famTitle'))}">${FAM.list.map(famRow).join('')}</ul>`;
    if (!feat('families'))
      body += lockBox('families'); // P2: shown with its price, never hidden
    else
      body += `<fieldset class="field famnew"><legend class="lbl">${t('famNew')}</legend>
      <label class="field"><span class="small">${t('famLabel')}</span><input id="fam-label" class="inp" maxlength="80" value="${esc(FAM.label)}" placeholder="${esc(t('famLabelPh'))}"></label>
      <div class="row2"><label class="field"><span class="small">${t('side')}</span><select id="fam-side">${SIDES.map(s => `<option value="${s}"${FAM.side === s ? ' selected' : ''}>${esc(s ? t(s) : t('famNoSide'))}</option>`).join('')}</select></label>
      <label class="field"><span class="small">${t('famGroup')}</span><input id="fam-group" class="inp" maxlength="60" value="${esc(FAM.group)}" placeholder="${esc(t('famGroupPh'))}"></label></div>
      <div class="row"><button type="button" class="btn" data-fam="make">${t('famMake')}</button></div></fieldset>`;
  }
  const w = FAM.list ? waiting().length : 0;
  return det(
    'families',
    t('famTitle') + (w ? ` <span class="chip small famnewchip">${esc(tn('famNewN', w))}</span>` : ''),
    body
  );
}

/* ---------- clicks and typing ---------- */
async function famUpdate(l, change, focus) {
  const { data, error } = await appState.SB.from('family_links').update(change).eq('id', l.id).select().single();
  if (error) {
    logSafe('famupdate', error);
    toast(t('famSaveErr'));
    return;
  }
  Object.assign(l, data);
  famRender(focus);
}
async function famAct(k, id) {
  const l = famById(id);
  switch (k) {
    case 'reload':
      FAM.list = null;
      FAM.err = '';
      famLoad();
      famRender();
      return;
    case 'make': {
      const row = {
        event_id: appState.ROW.id,
        label: FAM.label.trim().slice(0, 80),
        side: FAM.side,
        group_name: FAM.group.trim().slice(0, 60)
      };
      const { data, error } = await appState.SB.from('family_links').insert(row).select().single();
      if (error) {
        logSafe('fammake', error);
        // 018: family links need Standard (the lock shows before this; a plan that changed meanwhile ends here)
        if (/standard required/i.test(error.message || '')) paywall('families');
        else toast(t('famSaveErr'));
        return;
      }
      FAM.list.push(data);
      FAM.made = data.id;
      FAM.label = FAM.group = '';
      FAM.side = '';
      toast(t('famMade'));
      famRender(`[data-fam="copy"][data-id="${CSS.escape(data.id)}"]`);
      return;
    }
    case 'copy': {
      if (!l) return;
      const u = famLink(l);
      (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(
        () => toast(t('famCopied')),
        () => toast(t('copyFail', { url: u }))
      );
      return;
    }
    case 'qr':
      if (l) famQR(l);
      return;
    case 'off':
    case 'on':
      if (l)
        famUpdate(l, { open: k === 'on' }, `[data-fam="${k === 'on' ? 'off' : 'on'}"][data-id="${CSS.escape(id)}"]`);
      return;
    case 'rotate':
      FAM.confirm = id;
      famRender(`[data-fam="rotate-yes"][data-id="${CSS.escape(id)}"]`);
      return;
    case 'nope':
      FAM.confirm = null;
      famRender(`[data-fam="rotate"][data-id="${CSS.escape(id)}"]`);
      return;
    case 'add':
      famAdd();
      return;
    case 'decline':
      FAM.confirm = 'decline';
      famRender('[data-fam="decline-yes"]');
      return;
    case 'decline-no':
      FAM.confirm = null;
      famRender('[data-fam="decline"]');
      return;
    case 'decline-yes':
      famDecline();
      return;
    case 'rotate-yes': {
      if (!l) return;
      const { data, error } = await appState.SB.rpc('rotate_family_link', { p_link: id });
      FAM.confirm = null;
      if (error || !data) {
        logSafe('famrotate', error);
        toast(t('famSaveErr'));
      } else {
        l.token = data;
        toast(t('famRotated'));
      }
      famRender(`[data-fam="copy"][data-id="${CSS.escape(id)}"]`);
      return;
    }
  }
}
// The link as a QR code to show on a phone or print, with a download.
async function famQR(l) {
  modal(
    `<h2>${esc(l.label || t('famNoLabel'))}</h2><p class="muted small">${t('famQrHint')}</p><div id="famqr" class="famqr"></div><div class="row"><button type="button" class="btn" id="famqrdl">${t('famQrDl')}</button></div>`
  );
  const box = $('#famqr');
  try {
    await loadScript(QRLIB);
    new window.QRCode(box, {
      text: famLink(l),
      width: 220,
      height: 220,
      colorDark: '#24302A',
      colorLight: '#FFFFFF',
      correctLevel: window.QRCode.CorrectLevel.M
    });
    box.querySelectorAll('img,canvas').forEach(el => {
      el.setAttribute('alt', '');
      el.setAttribute('aria-hidden', 'true');
    });
    $('#famqrdl').onclick = () =>
      box
        .querySelector('canvas')
        ?.toBlob(
          b => b && offerFile(fname('-' + (l.label || 'family').replace(/[^\p{L}\p{N}]+/gu, '-') + '-QR.png'), b)
        );
  } catch (e) {
    box.textContent = famLink(l);
  }
}
/* Clicks in the section; true when handled. */
function famClick(b) {
  if (!b.dataset.fam) return false;
  famAct(b.dataset.fam, b.dataset.id);
  return true;
}
/* Typing in the new-link fields is kept across redraws; true when handled. */
function famInput(e) {
  const id = e.target.id;
  if (id === 'fam-label') FAM.label = e.target.value;
  else if (id === 'fam-side') FAM.side = e.target.value;
  else if (id === 'fam-group') FAM.group = e.target.value;
  else if (e.target.dataset.famck) {
    // G6d: ticking a name redraws the section (button counts), keeping focus on the box
    FAM.tick.set(e.target.dataset.famck, e.target.checked);
    if (FAM.confirm === 'decline') FAM.confirm = null;
    famRender();
  } else return false;
  return true;
}

export { FAM, famClick, famInput, famLoad, famSection };
