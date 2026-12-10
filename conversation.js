// Portrait (US Letter) PDF for Executive Conversations and Book Recommendations (post type csf_exec_conv).
// Called from render.js when the page has the conversation layout (.csf-conv-prose).
// Cover redesigned Nov 13 2026 (see the cover section below): same design as the cover in the page's Downloads block.
// Body pages: design approved Nov 9 2026, one solid site blue (#071D46), no gradients or fades;
//  - body pages: practice tag top right (links to the practice page), page number bottom right;
//    Executive Conversation = all questions and answers in two columns;
//    Book = one page per question with its image, then the author image and the three end columns;
//  - no in-text links (only the practice tag and the Connect with us button link out);
//  - last block on every PDF: "WHO WE ARE" (homepage meta description, read live) + centered
//    "Connect with us" button (the practice's Contact link from the page header).
// Book cover title = the real book title, read from the ABOUT THE BOOK column ("<title> was written by ...");
// falls back to the book name shown above the questions.
// Everything is read from the live page, so new conversations need no changes here.
const { PDFDocument, PDFName, PDFString, PDFArray } = require('pdf-lib');

module.exports = async function conversationPdf(b, p, OUT) {
  const d = await p.evaluate(() => {
    const q = (s, r) => (r || document).querySelector(s);
    const T = (s, r) => { const e = q(s, r); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; };
    // in-text links (including automatic contextual links) are dropped: only the text is kept, so the PDF never points to a page that may later be removed
    const clean = el => { const c = el.cloneNode(true); c.querySelectorAll('*').forEach(n => { if (!['STRONG', 'B', 'EM', 'I', 'SUP', 'BR'].includes(n.tagName)) { n.replaceWith(...n.childNodes); return; } [...n.attributes].forEach(a => n.removeAttribute(a.name)); }); return c.innerHTML.trim(); };
    const paras = el => el ? [...el.querySelectorAll('p')].filter(x => x.textContent.trim()).map(clean) : [];
    const src = img => img ? (img.currentSrc || img.src || img.getAttribute('data-src') || '') : '';
    const svc = q('.csf-chm-service');
    const contact = [...document.querySelectorAll('header a, nav a, a')].find(a => /^\s*contact\s*$/i.test(a.textContent) && /contact/i.test(a.href));
    const out = {
      title: T('.csf-report-hero__title') || T('h1'), standfirst: T('.csf-profile__bio'),
      hero: ((q('.csf-report-hero__media') || { getAttribute: () => '' }).getAttribute('data-csf-cover') || src(q('.csf-report-hero__media img'))), og: ((q('meta[property="og:image"]') || {}).content || ''),
      practice: svc ? svc.textContent.trim() : '', practiceUrl: svc ? svc.href : '',
      contact: contact ? contact.href : location.origin + '/contact/', origin: location.origin,
      book: !!q('.csf-book-interview-body'),
      // guest identity written by the CSF Company Pages plugin (0.8.64+) for the Downloads cover; the PDF cover uses the same name and role (Dec 10 2026)
      guestName: ((q('.csf-report-hero__media') || { getAttribute: () => '' }).getAttribute('data-csf-guest-name') || '').trim(),
      guestRole: ((q('.csf-report-hero__media') || { getAttribute: () => '' }).getAttribute('data-csf-guest-role') || '').trim(),
      fonts: (() => { const o = []; for (const sh of document.styleSheets) { let rules; try { rules = sh.cssRules; } catch (e) { continue; } const base = sh.href || location.href; for (const r of rules) { if (r.type === 5) o.push(r.cssText.replace(/url\((['"]?)([^'")]+)\1\)/g, (m, qq, u) => 'url("' + new URL(u, base).href + '")')); } } return o.join('\n'); })()
    };
    if (out.book) {
      out.part = T('.csf-book-interview-part');
      out.sections = [...document.querySelectorAll('.csf-book-interview-section')].map(s => ({ q: T('h2, h3', s), img: src(q('figure img', s)), a: paras(q('.csf-book-interview-answer', s)) }));
      out.endImg = src(q('.csf-book-end__image img'));
      // the column links (About the author, profile, Related interview, Order the book) stay on the website only
      const noLinks = el => { if (!el) return []; const c = el.cloneNode(true); c.querySelectorAll('.csf-book-end__link').forEach(n => n.remove()); [...c.querySelectorAll('p')].forEach(x => { const a = x.querySelector('a'); if (a && x.textContent.trim() === a.textContent.trim()) x.remove(); }); return paras(c); };
      out.cols = [...document.querySelectorAll('.csf-book-end__column')].map(c => ({ h: T('h2, h3, h4', c), body: noLinks(q('.csf-book-end__copy', c)) }));
    } else if (q('.csf-findings-input')) {
      // Findings with Contributors (added Nov 19 2026): opening findings, then each contributor's input under his name, then the conclusion.
      // The name label at the start of each input ("<strong>Name:</strong>") is dropped because the name is the heading above it.
      const strip = el => { const c = el.cloneNode(true); const f = c.firstElementChild; if (f && f.tagName === 'STRONG' && /:\s*$/.test(f.textContent)) f.remove(); return clean(c).replace(/^\s+/, ''); };
      const qa = [];
      const op = paras(q('.csf-findings-opening')); if (op.length) qa.push({ who: '', a: op });
      document.querySelectorAll('.csf-findings-input').forEach(box => {
        const name = T('figcaption', box);
        const a = [...box.querySelectorAll(':scope > p')].filter(x => x.textContent.trim()).map(strip);
        if (name) qa.push({ q: name }); if (a.length) qa.push({ who: name, a });
      });
      const cc = q('.csf-findings-conclusion');
      if (cc) { const a = [...cc.querySelectorAll('p')].filter(x => x.textContent.trim() && !x.closest('aside, .csf-conv-editorial-card, .csf-er-autolink-note')).map(clean); if (a.length) qa.push({ who: '', a }); }
      out.qa = qa;
    } else {
      const qa = [];
      // any depth: some older conversations were pasted inside nested <div>s; cards/notes are skipped
      [...document.querySelectorAll('.csf-conv-prose p')].filter(el => !el.closest('aside, .csf-conv-editorial-card, .csf-er-autolink-note')).forEach(el => {
        if (!el.textContent.trim()) return;
        const st = el.firstElementChild && el.firstElementChild.tagName === 'STRONG' && el.innerHTML.trim().startsWith('<strong') ? el.firstElementChild : null;
        const label = st ? st.textContent.trim() : '';
        const c = el.cloneNode(true); if (st) c.firstElementChild.remove();
        const html = clean(c).replace(/^\s+/, '');
        if (/^City Shift Finance\s*:?$/i.test(label)) qa.push({ q: c.textContent.trim() });
        else if (label) qa.push({ who: label.replace(/:$/, ''), a: [html] });
        else if (qa.length && qa[qa.length - 1].a) qa[qa.length - 1].a.push(html);
        else qa.push({ who: '', a: [html] });
      });
      out.qa = qa;
    }
    return out;
  });
  if (!d.title) throw new Error('Conversation title not found on the page');
  if (d.book ? !(d.sections || []).length : !(d.qa || []).some(x => x.q)) throw new Error('Conversation questions not found on the page');

  // images as data URLs (the PDF never depends on the site being reachable later)
  // images are re-encoded as JPEG (max 1800px wide) so the download stays small (a book PDF was 14 MB with PNGs)
  const shrink = u => p.evaluate(async src => { const i = new Image(); i.src = src; await i.decode(); const k = Math.min(1, 1800 / i.naturalWidth); const c = document.createElement('canvas'); c.width = Math.round(i.naturalWidth * k); c.height = Math.round(i.naturalHeight * k); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.86); }, u).catch(() => u);
  const data = async u => { if (!u) return ''; try { const r = await p.request.get(u); if (r.ok() && /^image\//.test(r.headers()['content-type'] || '')) return await shrink('data:' + r.headers()['content-type'] + ';base64,' + (await r.body()).toString('base64')); } catch (e) {} return ''; };
  const hero = (await data(d.hero)) || (await data(d.og));
  if (d.book) { for (const s of d.sections) s.data = await data(s.img); d.endData = await data(d.endImg); }
  // cover background = the hero image's own background colour (average of three pixels along the top edge), so the image blends in
  let coverBg = '#071D46';
  if (hero) { try { coverBg = await p.evaluate(async u => { const i = new Image(); i.src = u; await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext('2d'); x.drawImage(i, 0, 0); let r = 0, g = 0, bl = 0; [[5, 5], [i.naturalWidth - 6, 5], [Math.round(i.naturalWidth / 2), 3]].forEach(([a, bb]) => { const px = x.getImageData(a, bb, 1, 1).data; r += px[0]; g += px[1]; bl += px[2]; }); r /= 3; g /= 3; bl /= 3; const lum = (0.2126 * r + 0.7152 * g + 0.0722 * bl) / 255; return lum > 0.3 ? '' : 'rgb(' + Math.round(r) + ',' + Math.round(g) + ',' + Math.round(bl) + ')'; }, hero) || '#071D46'; } catch (e) {} }
  // (a light image background, e.g. a white studio photo, keeps the site blue so the white title stays readable)
  // WHO WE ARE: the homepage's own description (Yoast), read live
  let who = '';
  try { const q2 = await b.newPage(); await q2.goto(d.origin + '/', { waitUntil: 'domcontentloaded', timeout: 45000 }); who = await q2.evaluate(() => { const g = s => { const e = document.querySelector(s); return e ? (e.getAttribute('content') || '').trim() : ''; }; return g('meta[name="description"]') || g('meta[property="og:description"]'); }); await q2.close(); } catch (e) {}

  // real book title from "ABOUT THE BOOK": "<Title: Subtitle> was written by ..."
  // Executive Conversation cover shows the guest's name ("A Conversation with Walter D. Woods" -> "Walter D. Woods")
  let coverTitle = d.title.replace(/^\s*a\s+conversation\s+with\s+/i, '').trim();
  // Dec 10 2026: same as the Downloads cover: guest name (not the headline) with the guest title and company under it
  const useGuest = !d.book && !!d.guestName;
  if (useGuest) coverTitle = d.guestName;
  if (d.book) {
    const ab = (d.cols || []).find(c => /about the book/i.test(c.h));
    const txt = ab ? ab.body.join(' ').replace(/<[^>]+>/g, '') : '';
    const m = txt.match(/^(.+?)\s+was\s+(?:co-)?(?:written|published|authored)\b/i);
    coverTitle = (m ? m[1].trim() : (d.part || d.title)).split(':')[0].trim();
  }

  // Dec 10 2026: fonts are embedded as data URLs; loaded from the site the cross-origin request can fail and the PDF fell back to Times/Arial
  {
    const keep = (d.fonts || '').split('\n').filter(r => /font-family:\s*"?(Tiempos Headline|Tiempos Text|Helvetica Now|CSF Now Light)/i.test(r));
    let css = keep.join('\n');
    const urls = [...new Set([...css.matchAll(/url\("([^"]+)"\)/g)].map(m => m[1]).filter(u => !u.startsWith('data:')))];
    for (const u of urls) {
      try {
        const r = await p.request.get(u, { timeout: 60000 });
        if (!r.ok()) continue;
        const ct = /woff2/i.test(u) ? 'font/woff2' : /woff/i.test(u) ? 'font/woff' : /otf/i.test(u) ? 'font/otf' : 'font/ttf';
        css = css.split('"' + u + '"').join('"data:' + ct + ';base64,' + (await r.body()).toString('base64') + '"');
      } catch (e) {}
    }
    d.fonts = css;
  }
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const BLUE = '#071D46';
  const base = d.fonts + `
*{box-sizing:border-box;margin:0;padding:0}
html,body{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font-family:"Helvetica Now","Helvetica Neue",Helvetica,Arial,sans-serif;color:#fff}
.serif{font-family:"Tiempos Headline",Georgia,serif;font-weight:600}
`;
  // ---------- cover ----------
  // Design approved Nov 13 2026 (same design as the cover in the page's Downloads block):
  // no gradient; background = the image's own background colour; image anchored at the bottom, centred
  // (Executive Conversation 110% of the page width, Book 126%); "City Shift Finance" centred at the top (small, muted);
  // title in Tiempos Headline below it; Executive Conversations add "Executive Conversation" in site blue under the title,
  // Books show no label. Sizes are the approved 230x300 thumbnail scaled to US Letter (x3.548).
  const K = 816 / 230;
  const px = v => (v * K).toFixed(1) + 'px';
  const coverHtml = `<!doctype html><html><head><meta charset="utf-8"><style>${base}
@page{size:8.5in 11in;margin:0}
html,body{background:${coverBg};overflow:hidden}
.pg{width:8.5in;height:11in;background:${coverBg};position:relative;overflow:hidden}
.img{position:absolute;left:50%;bottom:${d.book ? px(-4) : '0'};width:${d.book ? '126%' : (useGuest || coverTitle.length <= 48 ? '110%' : '100%')};max-width:none;height:auto;transform:translateX(-50%);display:block}
.txt{position:absolute;left:${px(18)};right:${px(18)};top:${px(16)}}
.brand{font-family:"Helvetica Now","Helvetica Neue",Helvetica,Arial,sans-serif;font-weight:500;font-size:${px(8.5)};letter-spacing:.02em;color:rgba(255,255,255,.72);text-align:center}
.t{font-family:"Tiempos Headline",Georgia,serif;font-weight:600;font-size:${px(useGuest ? 24 : coverTitle.length > 48 ? 17 : coverTitle.length > 40 ? 20 : 24)};line-height:1.04;color:#fff;margin-top:${px(16)}}
.role{font-family:"CSF Now Light","Helvetica Now","Helvetica Neue",Arial,sans-serif;font-weight:300;font-size:${px(9)};line-height:1.4;color:rgba(255,255,255,.82);margin-top:${px(8)}}
.kind{font-family:"Helvetica Now","Helvetica Neue",Helvetica,Arial,sans-serif;font-weight:700;font-size:${px(9.5)};color:#5FB4FF;margin-top:${px(11)}}
</style></head><body><div class="pg">${hero ? `<img class="img" src="${hero}">` : ''}<div class="txt"><div class="brand">City Shift Finance</div><div class="t">${esc(coverTitle)}</div>${useGuest && d.guestRole ? `<div class="role">${esc(d.guestRole)}</div>` : ''}${d.book ? '' : '<div class="kind">Executive Conversation</div>'}</div></div><script>(function(){var t=document.querySelector('.t'),f=parseFloat(getComputedStyle(t).fontSize);t.style.whiteSpace='nowrap';var w=t.parentNode.clientWidth;if(t.scrollWidth>w&&t.textContent.split(' ').length<4){while(t.scrollWidth>w&&f>40){f-=2;t.style.fontSize=f+'px';}}t.style.whiteSpace='';})();</script></body></html>`;

  // ---------- body ----------
  const btn = `<a class="btn" href="${esc(d.contact)}"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.6"><rect x="3" y="5.5" width="18" height="13"/><path d="M3 6l9 7 9-7"/></svg>Connect with us</a>`;
  const whoBlk = `<div class="whoblk"><h4>WHO WE ARE</h4>${who ? `<p>${esc(who)}</p>` : ''}${btn}</div>`;
  let inner = '';
  if (d.book) {
    d.sections.forEach((s, i) => {
      inner += `<div class="${i ? 'sec' : ''}"><div class="bigq serif">${esc(s.q)}</div>${s.data ? `<div class="qimg" style="aspect-ratio:2/1;background-image:url('${s.data}')"></div>` : ''}<div class="cols">${s.a.map(h => `<p>${h}</p>`).join('')}</div></div>`;
    });
    inner += `<div class="sec">${d.endData ? `<div class="qimg" style="aspect-ratio:1864/844;background-image:url('${d.endData}')"></div>` : ''}<div class="end3">${(d.cols || []).map(c => `<div><h4>${esc(c.h)}</h4>${c.body.map(h => `<p>${h}</p>`).join('')}</div>`).join('')}</div>${whoBlk}</div>`;
  } else {
    inner += `<div class="h serif">${esc(d.title)}</div><div class="cols">`;
    d.qa.forEach(x => { if (x.q) inner += `<div class="q serif">${esc(x.q)}</div>`; else inner += x.a.map(h => `<p>${h}</p>`).join(''); });
    inner += `</div>${whoBlk}`;
  }
  const bodyHtml = `<!doctype html><html><head><meta charset="utf-8"><style>${base}
html,body{background:${BLUE}} /* margins are painted in assemble */
.h{font-size:34px;line-height:1.15;margin:0 0 .35in 0;max-width:6in}
.cols{column-count:2;column-gap:.32in;font-size:9.6px;line-height:1.62;color:#e9efff}
.cols p{margin:0 0 9px}
.q{font-size:14px;line-height:1.4;color:#fff;font-weight:700;margin:16px 0 9px;break-inside:avoid;break-after:avoid}
.cols>.q:first-child{margin-top:0}
.sec{break-before:page}
.qimg{width:100%;background-size:cover;background-position:center;margin:2px 0 14px;break-inside:avoid}
.bigq{font-size:19px;line-height:1.25;margin:0 0 .25in}
.end3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:.25in;font-size:9.2px;line-height:1.6;color:#e9efff;margin-top:.25in}
.end3 h4{font-size:9px;letter-spacing:.12em;color:#fff;margin-bottom:7px}
.end3 p{margin:0 0 7px}
a{color:inherit;text-decoration:none}
.cols a,.end3 a{background-image:linear-gradient(#1794DE,#1794DE);background-repeat:no-repeat;background-size:100% 1px;background-position:0 100%}
.whoblk{break-inside:avoid;margin-top:.35in;border-top:1px solid rgba(255,255,255,.25);padding-top:.25in}
.whoblk h4{font-size:9px;letter-spacing:.12em;color:#fff;margin-bottom:8px;text-align:center}
.whoblk p{font-size:11px;line-height:1.6;color:#e9efff;max-width:5.6in}
.btn{display:flex;width:fit-content;align-items:center;gap:8px;background:#2251FF;color:#fff;font-size:11px;padding:10px 18px;margin:14px auto 0;background-image:none}
.btn svg{width:14px;height:14px}
</style></head><body>${inner}</body></html>`;

  const pg = await b.newPage();
  await pg.setContent(coverHtml, { waitUntil: 'load' }); await pg.evaluate(async () => { await Promise.all(['600 40px "Tiempos Headline"', '500 20px "Helvetica Now"', '700 20px "Helvetica Now"', '300 20px "CSF Now Light"'].map(f => document.fonts.load(f).catch(() => {}))); await document.fonts.ready; });
  // Dec 10 2026: the text never sits on the photo: if the photo's top is above the label (plus a gap), the photo is scaled down
  // (still anchored at the bottom, centred) until it clears it. The background is the photo's own edge colour, so it blends.
  await pg.evaluate(async () => {
    const img = document.querySelector('.img'), tx = document.querySelector('.txt');
    if (!img || !tx) return;
    try { await img.decode(); } catch (e) {}
    const gap = 0.35 * 96;
    let w = parseFloat(img.style.width || getComputedStyle(img).width) / document.querySelector('.pg').clientWidth * 100;
    while (img.getBoundingClientRect().top < tx.getBoundingClientRect().bottom + gap && w > 50) { w -= 1; img.style.width = w + '%'; }
  });
  const coverPdf = await pg.pdf({ width: '8.5in', height: '11in', printBackground: true, margin: { top: 0, bottom: 0, left: 0, right: 0 } });
  await pg.setContent(bodyHtml, { waitUntil: 'load' }); await pg.evaluate(() => document.fonts.ready);
  const tag = d.practice ? `<div style="width:100%;height:100%;position:relative;-webkit-print-color-adjust:exact"><div style="position:absolute;top:0;right:.55in;font-family:Helvetica,Arial,sans-serif;font-size:8px;font-weight:700;letter-spacing:.14em;color:#3AADFA;border:1px solid #3AADFA;border-top:none;padding:7px 10px;text-transform:uppercase">${esc(d.practice)}</div></div>` : '<div></div>';
  const bodyPdf = await pg.pdf({
    width: '8.5in', height: '11in', printBackground: true,
    margin: { top: '1.05in', bottom: '0.8in', left: '1.3in', right: '0.9in' },
    displayHeaderFooter: true, headerTemplate: tag,
    footerTemplate: '<div style="width:100%;font-family:Helvetica,Arial,sans-serif;font-size:8px;color:#9fb6ff;padding:0 .9in;text-align:right"><span class="pageNumber"></span></div>'
  });
  // measure the tag (for its clickable area)
  let tagBox = null;
  if (d.practice) {
    await pg.setContent(`<html><body style="margin:0;width:816px">${tag}</body></html>`);
    tagBox = await pg.evaluate(() => { const e = document.body.querySelector('div > div'); const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; });
  }
  await pg.close();

  // ---------- assemble: cover + body, tag links, metadata ----------
  const outDoc = await PDFDocument.create();
  for (const src of [coverPdf, bodyPdf]) { const s = await PDFDocument.load(src); (await outDoc.copyPages(s, s.getPageIndices())).forEach(x => outDoc.addPage(x)); }
  // Chromium leaves the page margins unpainted, so each body page gets a full-page site-blue
  // rectangle drawn underneath its content (content, links and button stay on top).
  { const pages = outDoc.getPages();
    for (let i = 1; i < pages.length; i++) {
      const pgx = pages[i];
      const bgRef = outDoc.context.register(outDoc.context.flateStream(`q 0.0275 0.1137 0.2745 rg 0 0 ${pgx.getWidth()} ${pgx.getHeight()} re f Q\n`));
      const c = pgx.node.get(PDFName.of('Contents'));
      if (c instanceof PDFArray) c.insert(0, bgRef); else pgx.node.set(PDFName.of('Contents'), outDoc.context.obj(c ? [bgRef, c] : [bgRef]));
    } }
  if (tagBox && d.practiceUrl) {
    const k = 0.75, pages = outDoc.getPages();
    for (let i = 1; i < pages.length; i++) {
      const pgx = pages[i], H = pgx.getHeight();
      const link = outDoc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [tagBox[0] * k, H - tagBox[3] * k - 2, tagBox[2] * k, H - tagBox[1] * k], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of(d.practiceUrl) } });
      const ref = outDoc.context.register(link);
      const annots = pgx.node.lookup(PDFName.of('Annots'));
      if (annots) annots.push(ref); else pgx.node.set(PDFName.of('Annots'), outDoc.context.obj([ref]));
    }
  }
  outDoc.setTitle('City Shift Finance - ' + d.title);
  outDoc.setAuthor('City Shift Finance'); outDoc.setCreator('City Shift Finance'); outDoc.setProducer('City Shift Finance');
  require('fs').writeFileSync(OUT, await outDoc.save());
};
