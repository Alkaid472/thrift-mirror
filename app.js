'use strict';

const main = document.querySelector('main');
const base = new URL('./', location.href);
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const dimensions = ['chest', 'waist', 'length'];
const grades = { A: 'Excellent', B: 'Good', C: 'Fair' };
const filters = { category: '', size: '', sort: '' };
let listings = [];
let models = [];
let results = {};
let request;
let previewUrl;
let currentResult;

function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem('thrift-mirror-' + key)) ?? fallback; }
  catch { return fallback; }
}

function write(key, value) {
  try {
    localStorage.setItem('thrift-mirror-' + key, JSON.stringify(value));
    return true;
  } catch { return false; }
}

let measurements = read('measurements', {});
let saved = read('saved', []);
const selected = new Set();

function escape(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function httpUrl(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
  } catch { return ''; }
}

const api = httpUrl(window.THRIFT_MIRROR_API).replace(/\/$/, '');

document.querySelector('#demo-banner').hidden = Boolean(api);

function photo(src, alt, kind = '') {
  return `<div class="photo ${kind}"><img src="${escape(src)}" alt="${escape(alt)}" decoding="async"></div>`;
}

function renderGallery() {
  const looks = Object.entries(results).map(([pair, url]) => {
    const [modelId, listingId] = pair.split('|');
    const model = models.find(entry => entry.id === modelId);
    const item = listings.find(entry => entry.id === listingId);
    if (!model || !item) return '';
    const title = `${model.title} · ${item.title}`;
    return `<figure class="card">
      ${photo(url, title)}
      <figcaption class="card-body"><a href="#item/${item.id}">${escape(title)}</a>
        <p><small>AI-generated try-on (Clothsy AI)</small></p>
      </figcaption>
    </figure>`;
  }).join('');
  return `<details class="collection looks">
    <summary>Show all looks</summary>
    <div class="grid">${looks}</div>
  </details>`;
}

function card(item) {
  return `<article class="card">
    <a href="#item/${item.id}" class="card-link">
      <div class="card-media">${photo(item.garmentImage, item.title, 'garment')}
        <span class="grade">Grade ${item.condition}</span>
      </div>
      <div class="card-body">
        <p class="eyebrow muted">${escape(item.brand)} · Size ${item.size}</p>
        <div class="card-title"><h3>${escape(item.title)}</h3><strong>${money.format(item.price)}</strong></div>
        <p class="card-impact">${number.format(item.co2SavedKg)} kg CO₂e estimated saved</p>
      </div>
    </a>
  </article>`;
}

function paintRack() {
  const visible = listings.filter(item =>
    (!filters.category || item.category === filters.category) &&
    (!filters.size || item.size === filters.size)
  );
  if (filters.sort) visible.sort((a, b) => filters.sort === 'low' ? a.price - b.price : b.price - a.price);
  const grid = document.querySelector('#grid');
  grid.innerHTML = visible.map(card).join('') || '<p>No pieces match these filters.</p>';
  document.querySelector('#piece-count').textContent = `${visible.length} ${visible.length === 1 ? 'piece' : 'pieces'}`;
}

function options(values, value) {
  return values.map(option => `<option${option === value ? ' selected' : ''}>${escape(option)}</option>`).join('');
}

function renderRack() {
  main.innerHTML = `<section class="hero">
    <div class="hero-copy">
      <p class="eyebrow"><span aria-hidden="true">✦</span> THE SECONDHAND EDIT</p>
      <h1>Good clothes.<br><em>Another life.</em></h1>
      <p>Discover one-of-a-kind resale pieces and see how they look on you before you buy.</p>
      <a class="button hero-button" href="#collection">Explore the rack <span aria-hidden="true">↓</span></a>
    </div>
    <div class="hero-art" aria-hidden="true"><div class="mirror"><span>✦</span><span>✧</span></div></div>
  </section>
  <section id="collection" tabindex="-1" aria-labelledby="collection-title" class="collection">
    <div class="section-heading"><div><p class="eyebrow muted">SHOP SECONDHAND</p><h2 id="collection-title">The Rack</h2></div><p id="piece-count" role="status"></p></div>
    <form class="filters" aria-label="Filter and sort the rack">
      <label>Category<select name="category"><option value="">All categories</option>${options([...new Set(listings.map(item => item.category))].sort(), filters.category)}</select></label>
      <label>Size<select name="size"><option value="">All sizes</option>${options(['S', 'M', 'L', 'XL'], filters.size)}</select></label>
      <label>Sort by<select name="sort"><option value="">Featured</option><option value="low"${filters.sort === 'low' ? ' selected' : ''}>Price: low to high</option><option value="high"${filters.sort === 'high' ? ' selected' : ''}>Price: high to low</option></select></label>
    </form>
    <div id="grid" class="grid"></div>
  </section>${renderGallery()}`;
  const form = main.querySelector('.filters');
  form.addEventListener('submit', event => event.preventDefault());
  form.addEventListener('change', event => {
    filters[event.target.name] = event.target.value;
    paintRack();
  });
  paintRack();
}

function renderItem(item) {
  main.innerHTML = `<a class="back" href="#rack">← Back to the rack</a>
  <div class="detail layout">
    ${photo(item.garmentImage, item.title, 'garment')}
    <section>
      <p class="eyebrow muted">${escape(item.brand)} · Size ${item.size}</p>
      <h1>${escape(item.title)}</h1>
      <p class="price">${money.format(item.price)} <span class="grade inline">Grade ${item.condition} · ${grades[item.condition]}</span></p>
      <p>${escape(item.sellerNote)}</p>
        <div class="impact"><h2>Estimated savings vs. buying new</h2>
        <p><strong>${number.format(item.co2SavedKg)} kg</strong> CO₂e <span aria-hidden="true">·</span> <strong>${number.format(item.waterSavedL)} L</strong> water</p>
        <small>Illustrative estimates for this listing.</small>
      </div>
    </section>
  </div>
  <section id="try-on" aria-label="Virtual try-on"></section>
  <section class="panel fit">
    <h2>Fit check</h2>
    <p>Enter your chest and waist circumference, and the garment length you prefer, in centimeters.</p>
    <div class="fit-grid">${dimensions.map(key => `<label>${key[0].toUpperCase() + key.slice(1)}
      <span class="muted">Garment: ${item.measurements[key]} cm</span>
      <input type="number" min="1" max="400" step="any" inputmode="decimal" name="${key}" value="${escape(measurements[key] || '')}">
      <output id="fit-${key}" aria-live="polite"></output>
    </label>`).join('')}</div>
    <p class="muted"><small>For chest and waist, the guide uses 2–8 cm of ease. For length, within 3 cm of your preference is true. Cut and fabric can change how a piece feels.</small></p>
    <p id="fit-status" role="status"></p>
  </section>`;
  renderTry(item, main.querySelector('#try-on'));
  function updateFit(field) {
    const key = field.name;
    let label = 'Enter a measurement';
    if (field.validity.badInput || (field.value && !field.validity.valid)) label = 'Use a value from 1 to 400 cm';
    else if (field.value) {
      const difference = item.measurements[key] - field.valueAsNumber;
      const [low, high] = key === 'length' ? [-3, 3] : [2, 8];
      label = difference < low ? 'Snug' : difference > high ? 'Roomy' : 'True';
      measurements[key] = field.valueAsNumber;
    } else delete measurements[key];
    document.querySelector('#fit-' + key).textContent = label;
  }
  main.querySelectorAll('.fit input').forEach(field => {
    updateFit(field);
    field.addEventListener('input', () => {
      updateFit(field);
      if (!write('measurements', measurements)) document.querySelector('#fit-status').textContent = 'Measurements could not be saved on this device.';
    });
  });
}

function updateCount() {
  document.querySelector('#saved-count').textContent = saved.length;
}

function renderResult(item, form, before, resultUrl, modelId) {
  const entry = { id: crypto.randomUUID?.() || String(Date.now()), listingId: item.id, resultUrl, modelId };
  currentResult = entry;
  const result = main.querySelector('#try-result');
  result.innerHTML = `<figure class="result-figure">
    <div class="comparison" id="comparison">
      ${photo(before, 'Before try-on')}
      ${photo(resultUrl, item.title + ' after try-on')}
      <span class="before-tag">Before</span><span class="after-tag">After</span>
    </div>
    <label class="slider-label">Before / after split<input type="range" min="0" max="100" value="50"></label>
    <figcaption>AI-generated try-on (Clothsy AI)</figcaption>
  </figure>
  <button type="button" class="button" id="save-result">Save to fitting room</button>
  <p id="save-status" role="status"></p>`;
  const image = result.querySelector('.comparison .photo:nth-child(2) img');
  const failed = () => {
    if (currentResult !== entry) return;
    currentResult = null;
    result.querySelector('#save-result').disabled = true;
    form.querySelector('[role="status"]').textContent = 'The result image could not be loaded. Please try again.';
  };
  image.addEventListener('error', failed);
  if (image.complete && !image.naturalWidth) failed();
  result.querySelector('input').addEventListener('input', event => {
    result.querySelector('#comparison').style.setProperty('--split', event.target.value + '%');
  });
  result.querySelector('#save-result').addEventListener('click', event => {
    if (currentResult !== entry) return;
    const next = [entry, ...saved];
    const status = result.querySelector('#save-status');
    if (!write('saved', next)) {
      status.textContent = 'This result could not be saved on this device.';
      return;
    }
    saved = next;
    updateCount();
    event.target.disabled = true;
    status.textContent = 'Saved to your fitting room.';
  });
}

function renderTry(item, container) {
  const ready = model => Boolean(results[model.id + '|' + item.id]);
  const defaultModel = models.find(ready) || (api ? models[0] : undefined);
  container.innerHTML = `<div class="section-heading"><h2>Virtual try-on</h2><span class="mode">${api ? 'Live mode' : 'Demo mode'}</span></div>
  <div class="layout try-layout">
    <form class="panel" id="try-form">
      <fieldset><legend>Choose a photo</legend>
        <div class="model-grid">${models.map(model => `<label class="model-choice">
          <input type="radio" name="source" value="${model.id}" required${model === defaultModel ? ' checked' : ''}${!api && !ready(model) ? ' disabled' : ''}>
          ${photo(model.image, model.title + ', ' + model.disclosure)}
          <strong>${escape(model.title)}</strong><small>${escape(model.description)}</small><small>${escape(model.disclosure)}</small>
          ${ready(model) ? '<span class="ready">Try-on ready</span>' : ''}
        </label>`).join('')}</div>
        <label class="upload-choice"><input type="radio" name="source" value="upload" required${api ? '' : ' disabled'}> Upload my own photo</label>
        ${api ? '' : '<small>Personal photo uploads require live mode.</small>'}
      </fieldset>
      <div id="upload-fields" hidden>
        <label class="field">Your photo (JPEG or PNG, up to 4 MB)<input type="file" name="person" accept="image/jpeg,image/png" disabled></label>
        <label class="check"><input type="checkbox" name="consent" disabled> I am an adult and agree to my photo being processed by Clothsy AI</label>
      </div>
      <button class="button" type="submit">Try it on</button>
      <p role="status"></p>
      <p class="muted"><small>AI previews are illustrative. Use the garment measurements to check fit.</small></p>
    </form>
    <section class="panel result-panel" id="try-result" aria-label="Try-on result">
      <div class="empty"><span aria-hidden="true">✦</span><p>Your try-on will appear here.</p></div>
    </section>
  </div>`;
  const form = document.querySelector('#try-form');
  const file = form.elements.person;
  const consent = form.elements.consent;
  const button = form.querySelector('button');
  const status = form.querySelector('[role="status"]');
  form.addEventListener('change', () => {
    const upload = form.elements.source.value === 'upload';
    document.querySelector('#upload-fields').hidden = !upload;
    file.disabled = consent.disabled = !upload || !api;
    file.required = consent.required = upload && Boolean(api);
    if (!upload) {
      file.value = '';
      consent.checked = false;
    }
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    const model = models.find(entry => entry.id === form.elements.source.value);
    const upload = file.files[0];
    if (!api && !model) {
      status.textContent = 'Personal photo uploads require live mode.';
      return;
    }
    if (api && !model && (!upload || !consent.checked || !['image/jpeg', 'image/png'].includes(upload.type) || !upload.size || upload.size > 4 * 1024 * 1024)) {
      status.textContent = 'Choose a JPEG or PNG up to 4 MB and confirm consent.';
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    currentResult = undefined;
    document.querySelector('#try-result').innerHTML = '<div class="empty"><p>Your try-on will appear here.</p></div>';
    previewUrl = model ? undefined : URL.createObjectURL(upload);
    const before = model ? model.image : previewUrl;
    const controller = new AbortController();
    request = controller;
    button.disabled = true;
    let timer;
    try {
      let resultUrl;
      if (model && ready(model)) {
        status.textContent = 'Generating with Clothsy AI…';
        await new Promise(resolve => setTimeout(resolve, 1500));
        if (controller.signal.aborted) return;
        resultUrl = results[model.id + '|' + item.id];
      } else if (api) {
        const body = new FormData();
        if (model) body.append('modelId', model.id);
        else body.append('person', upload);
        body.append('listingId', item.id);
        body.append('consent', 'true');
        status.textContent = 'Generating with Clothsy AI…';
        timer = setTimeout(() => {
          status.textContent = 'The try-on request timed out. Please try again.';
          controller.abort();
        }, 130000);
        const response = await fetch(api + '/tryon', { method: 'POST', body, signal: controller.signal });
        const data = await response.json();
        if (!response.ok) {
          status.textContent = data.error || 'We couldn’t generate your try-on. Please try again.';
          const retryAfter = response.headers.get('Retry-After');
          if (response.status === 429 && retryAfter) {
            const seconds = /^\d+$/.test(retryAfter) ? Number(retryAfter)
              : Math.ceil((Date.parse(retryAfter) - Date.now()) / 1000);
            if (seconds > 0) status.textContent += ` Try again in about ${seconds} seconds.`;
          }
          return;
        }
        resultUrl = httpUrl(data.resultUrl);
        if (!resultUrl) throw new Error('Missing result URL');
      } else {
        status.textContent = 'Choose a model marked Try-on ready.';
        return;
      }
      if (controller.signal.aborted) return;
      status.textContent = 'Done. Your try-on is ready.';
      renderResult(item, form, before, resultUrl, model?.id);
    } catch {
      if (!controller.signal.aborted) status.textContent = 'We couldn’t generate your try-on. Please try again.';
    } finally {
      clearTimeout(timer);
      button.disabled = false;
      if (request === controller) request = undefined;
    }
  });
}

function renderRoom() {
  const pieces = [...new Set(saved.map(entry => entry.listingId))].map(id => listings.find(item => item.id === id)).filter(Boolean);
  const total = field => number.format(pieces.reduce((sum, item) => sum + item[field], 0));
  main.innerHTML = `<div class="section-heading room-heading"><div><p class="eyebrow muted">YOUR SAVED LOOKS</p><h1>Fitting Room</h1></div></div>
  <section class="impact"><h2>Impact so far</h2><p><strong>${total('co2SavedKg')} kg</strong> CO₂e <span aria-hidden="true">·</span> <strong>${total('waterSavedL')} L</strong> water</p>
  <small>Estimated savings if you buy your saved pieces secondhand instead of new. Each piece counts once.</small></section>
  ${saved.length ? `<section class="saved-section"><h2>Saved try-ons</h2><p>Select two looks to compare.</p>
  <div id="room-grid" class="grid">${saved.map(entry => {
    const item = listings.find(listing => listing.id === entry.listingId);
    return `<article class="card">
      ${photo(entry.resultUrl, (item?.title || 'Saved look') + ' try-on')}
      <div class="card-body"><h3>${escape(item?.title || 'Saved look')}</h3>
      <p class="muted"><small>AI-generated try-on (Clothsy AI)</small></p>
      <label class="check"><input type="checkbox" value="${escape(entry.id)}"${selected.has(entry.id) ? ' checked' : ''}> Compare ${escape(item?.title || 'saved look')}</label>
      <button class="text-button" type="button" data-remove="${escape(entry.id)}" aria-label="Remove ${escape(item?.title || 'saved look')}">Remove</button></div></article>`;
  }).join('')}</div><p id="room-status" role="status"></p><div id="room-compare"></div></section>`
    : '<div class="panel empty"><span aria-hidden="true">✦</span><p>Save a try-on to start your fitting room.</p><a class="button" href="#rack">Explore the rack</a></div>'}`;
  if (!saved.length) return;
  const compare = document.querySelector('#room-compare');
  const status = document.querySelector('#room-status');
  function paintComparison() {
    const entries = saved.filter(entry => selected.has(entry.id));
    compare.innerHTML = entries.length === 2 ? `<h2>Compare looks</h2><div class="room-comparison">${entries.map(entry => {
      const item = listings.find(listing => listing.id === entry.listingId);
      return `<figure>${photo(entry.resultUrl, (item?.title || 'Saved look') + ' try-on')}<figcaption>${escape(item?.title || 'Saved look')} · AI-generated try-on (Clothsy AI)</figcaption></figure>`;
    }).join('')}</div>` : '';
  }
  main.querySelector('#room-grid').addEventListener('change', event => {
    const field = event.target;
    if (field.checked && selected.size === 2) {
      field.checked = false;
      status.textContent = 'Deselect a look before choosing another.';
      return;
    }
    if (field.checked) selected.add(field.value);
    else selected.delete(field.value);
    status.textContent = selected.size === 2 ? 'Two looks selected. Comparison is below.' : `${selected.size} of 2 looks selected.`;
    paintComparison();
  });
  main.querySelectorAll('[data-remove]').forEach(button => button.addEventListener('click', () => {
    const id = button.dataset.remove;
    const next = saved.filter(entry => entry.id !== id);
    if (!write('saved', next)) {
      status.textContent = 'This result could not be removed.';
      return;
    }
    saved = next;
    selected.delete(id);
    updateCount();
    renderRoom();
    (main.querySelector('[data-remove]') || main).focus();
  }));
  paintComparison();
}

function route(moveFocus = true) {
  const [page, id] = location.hash.slice(1).split('/');
  if (page === 'main') return;
  if (page === 'collection' && main.querySelector('#collection')) {
    main.querySelector('#collection').focus();
    main.querySelector('#collection').scrollIntoView();
    return;
  }
  request?.abort();
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = undefined;
  currentResult = undefined;
  const item = listings.find(entry => entry.id === id);
  if (page === 'room') renderRoom();
  else if (['item', 'try'].includes(page) && item) renderItem(item);
  else renderRack();
  updateCount();
  document.querySelector('#nav-rack').toggleAttribute('data-current', page !== 'room');
  document.querySelector('#nav-room').toggleAttribute('data-current', page === 'room');
  document.querySelector('#nav-rack').setAttribute('aria-current', page === 'room' ? 'false' : 'page');
  document.querySelector('#nav-room').setAttribute('aria-current', page === 'room' ? 'page' : 'false');
  document.title = `Thrift Mirror · ${page === 'room' ? 'Fitting Room' : item?.title || 'The Rack'}`;
  if (page === 'collection') {
    main.querySelector('#collection').focus();
    main.querySelector('#collection').scrollIntoView();
  } else if (moveFocus) {
    main.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

async function loadJson(path) {
  const response = await fetch(new URL(path, base));
  if (!response.ok) throw new Error('Could not load ' + path);
  return response.json();
}

async function start() {
  try {
    [listings, models, results] = await Promise.all([
      loadJson('data/listings.json'), loadJson('data/models.json'), loadJson('data/results.json')
    ]);
    route(false);
    window.addEventListener('hashchange', () => route());
  } catch {
    main.innerHTML = '<div class="panel empty"><h1>The rack couldn’t load</h1><p>Open Thrift Mirror through a local or hosted static server and reload the page.</p></div>';
  }
}

start();
