/* Entry point of the planner, the guest page and the RSVP page (app.html loads only this file).
   Importing every module first means they have all run before boot() starts; see js/README.md. */
import './core.js';
import './state.js';
import './layout.js';
import './draw.js';
import './panels.js';
import './actions.js';
import './files.js';
import './conflict.js';
import './access.js';
import './history.js';
import './import.js';
import './guest.js';
import './rsvp.js';
import './photos.js';
import './guestalbum.js';
import './album.js';
import './albumsave.js';
import './zip.js';
import './invites.js';
import './listview.js';
import './quicklist.js';
import './groups.js';
import './cards.js';
import './packs.js';
import './pagelook.js';
import './intro.js';
import './ptour.js';
import './timetable.js';
import './families.js';
import './familypage.js';
import './minimap.js';
import './pay.js';
import { boot } from './boot.js';
import { planSVG } from './draw.js';
import { catererModal } from './files.js';
import { PAYWAIT, payReturn } from './pay.js';

// For the browser tests and for debugging in the console.
window.__supra = { planSVG, catererModal, PAYWAIT, payReturn };

boot();
