// A tool page: Fold Lab's header and footer around the exercises, which run in
// practice/index.html, in a frame. The frame sends its height and the step it is on.
import { $, loadLessons, header } from './site.js';
import { PRACTICE, tickBar } from './tools.js';

const site = await loadLessons();
const wanted = new URLSearchParams(location.search).get('t');
const tool = site.tools.items.find(t => t.id === wanted) || site.tools.items[0];
header({ ...site, footer: site.tools.footer }, tool.id);
document.title = `${tool.title} · ${site.title}`;

// The step is kept in this page's own address, so a reload or a shared link opens the same one.
// ?preview opens a tool students cannot open yet.
const query = new URLSearchParams(location.search).has('preview') ? '?preview' : '';
const start = /^#\/(track|learn|s|guide)\b/.test(location.hash) ? location.hash : `#/track/${tool.id}`;
const frame = $('practice');
frame.title = tool.title;
frame.src = `${PRACTICE}index.html${query}${start}`;

// A link to another step of this tool changes only the part after the #.
window.addEventListener('hashchange', () => {
  if (/^#\/(track|learn|s|guide)\b/.test(location.hash)) frame.contentWindow.location.replace(`${PRACTICE}index.html${query}${location.hash}`);
});

window.addEventListener('message', e => {
  if (e.source !== frame.contentWindow || e.origin !== location.origin) return;
  if (e.data?.subject === 'lti.frameResize') frame.style.height = `${Math.ceil(e.data.height)}px`;
  if (e.data?.subject === 'fold-lab.route') {
    history.replaceState(history.state, '', `?t=${tool.id}${query && '&preview'}${e.data.hash}`);
    window.scrollTo(0, 0);
    tickBar(site);
  }
});
