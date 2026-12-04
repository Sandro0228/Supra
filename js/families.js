import { $, appState, esc, t, tn } from './core.js';
import { toast } from './state.js';
import { OPEN, QRLIB, det, loadScript, logSafe } from './panels.js';
import { fname, modal, offerFile } from './files.js';
/* G6b family links: in the Guests tab the couple make a link for relatives ("Bride's parents", "Aunt Nana") with a side
   and an optional group, and send it (copy, WhatsApp, QR). Whoever has a link adds names on the family page
   (/f/<token>, G6c); the couple review them (G6d). Links live in their own table (public.family_links, migration
   017), not in the plan, so they are saved right away and are not part of undo. Part of the planner; see js/README.md. */
const FAM = { list: null, names: [], busy: false, err: '', label: '', side: '', group: '', confirm: null, made: null };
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
      appState.SB.from('family_names').select('link_id,status').eq('event_id', appState.ROW.id)
    ]);
    if (a.error) throw a.error;
    if (b.error) throw b.error;
    FAM.list = a.data || [];
    FAM.names = b.data || [];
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
    if (FAM.list.length)
      body += `<ul class="invlist famlist" aria-label="${esc(t('famTitle'))}">${FAM.list.map(famRow).join('')}</ul>`;
    body += `<fieldset class="field famnew"><legend class="lbl">${t('famNew')}</legend>
      <label class="field"><span class="small">${t('famLabel')}</span><input id="fam-label" class="inp" maxlength="80" value="${esc(FAM.label)}" placeholder="${esc(t('famLabelPh'))}"></label>
      <div class="row2"><label class="field"><span class="small">${t('side')}</span><select id="fam-side">${SIDES.map(s => `<option value="${s}"${FAM.side === s ? ' selected' : ''}>${esc(s ? t(s) : t('famNoSide'))}</option>`).join('')}</select></label>
      <label class="field"><span class="small">${t('famGroup')}</span><input id="fam-group" class="inp" maxlength="60" value="${esc(FAM.group)}" placeholder="${esc(t('famGroupPh'))}"></label></div>
      <div class="row"><button type="button" class="btn" data-fam="make">${t('famMake')}</button></div></fieldset>`;
  }
  return det('families', t('famTitle'), body);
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
        toast(t('famSaveErr'));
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
  else return false;
  return true;
}

export { FAM, famClick, famInput, famLoad, famSection };
