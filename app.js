(() => {
  'use strict';

  const $ = (selector) => document.querySelector(selector);
  const state = { clients: [], source: '', headers: [], filter: 'priority', query: '', sort: 'priority', toastTimer: 0, demo: false };
  const MAP_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg>';
  const COPY_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>';
  const normalize = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  }

  function toast(message) {
    const element = $('#toast');
    element.textContent = message;
    element.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => element.classList.remove('show'), 2400);
  }

  function setView(view) {
    $('#loadingState').hidden = view !== 'loading';
    $('#emptyState').hidden = view !== 'empty';
    $('#dataView').hidden = view !== 'data';
  }

  function openSheet(html) {
    $('#sheetContent').innerHTML = html;
    $('#sheetBackdrop').hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeSheet() {
    $('#sheetBackdrop').hidden = true;
    document.body.style.overflow = '';
  }

  function slugHeader(value) { return normalize(value); }

  function findHeader(headers, aliases) {
    const normalized = headers.map(slugHeader);
    for (const alias of aliases) {
      const wanted = normalize(alias);
      const exact = normalized.findIndex((header) => header === wanted);
      if (exact >= 0) return exact;
    }
    for (const alias of aliases) {
      const wanted = normalize(alias);
      const partial = normalized.findIndex((header) => header.includes(wanted));
      if (partial >= 0) return partial;
    }
    return -1;
  }

  function detectColumns(headers) {
    const aliases = {
      name: ['cliente', 'nombre cliente', 'nombre', 'razon social', 'client'],
      zone: ['zona', 'barrio', 'sector', 'ubicacion', 'direccion', 'dirección'],
      packages: ['paquetes', 'volumen', 'cantidad paquetes', 'total paquetes', 'compras paquetes', 'piezas'],
      unitPrice: ['p u', 'p.u.', 'precio unitario', 'precio por unidad', 'precio paquete', 'precio por paquete'],
      lat: ['latitud', 'latitude', 'lat'],
      lng: ['longitud', 'longitude', 'lon', 'lng'],
      sep: ['septiembre', 'setiembre', 'sep', 'sept'],
      oct: ['octubre', 'oct'],
      nov: ['noviembre', 'nov']
    };
    return Object.fromEntries(Object.entries(aliases).map(([key, names]) => [key, findHeader(headers, names)]));
  }

  function parseNumber(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    const text = String(value ?? '').trim().replace(/,/g, '.').replace(/[^\d.+-]/g, '');
    if (!text) return null;
    const number = Number(text);
    return Number.isFinite(number) ? number : null;
  }

  function hasPurchase(value) {
    if (value === null || value === undefined || value === '') return false;
    if (typeof value === 'number') return value > 0;
    const text = normalize(value);
    if (/^(no|ninguno|ninguna|false|falso|0|-)($|\s)/.test(text)) return false;
    const number = parseNumber(value);
    if (number !== null) return number > 0;
    return /\b(si|true|compr|venta|pedido|factur|x)\b/.test(text);
  }

  function monthValue(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = parseNumber(value);
    return number !== null ? number : hasPurchase(value);
  }

  function displayMonth(value) {
    if (value === null || value === undefined) return '—';
    return typeof value === 'boolean' ? (value ? 'Sí' : 'No') : displayValue(value);
  }

  function isCentral(zone) {
    return /\b(centro|centrica|centrico|zona central|casco urbano|downtown)\b/.test(normalize(zone));
  }

  function coordinates(row, columns) {
    const lat = parseNumber(row[columns.lat]);
    const lng = parseNumber(row[columns.lng]);
    if (lat === null || lng === null || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    return { lat, lng };
  }

  function makeClient(row, columns, index) {
    const recoveryValue = (column) => column >= 0 ? row[column] : undefined;
    const savedFlag = (column) => /^(si|yes|true|1)$/i.test(normalize(recoveryValue(column)));
    const name = String(row[columns.name] ?? '').trim();
    const zone = columns.zone >= 0 ? String(row[columns.zone] ?? '').trim() : '';
    const packages = columns.packages >= 0 ? parseNumber(row[columns.packages]) : null;
    const sep = columns.sep >= 0 ? monthValue(row[columns.sep]) : null;
    const oct = columns.oct >= 0 ? monthValue(row[columns.oct]) : null;
    const nov = columns.nov >= 0 ? monthValue(row[columns.nov]) : null;
    const unitPrice = columns.unitPrice >= 0 ? parseNumber(row[columns.unitPrice]) : null;
    return {
      id: `${index}-${name}`,
      name: name || `Cliente ${index + 1}`,
      zone,
      packages,
      unitPrice,
      sep,
      oct,
      nov,
      central: isCentral(zone),
      coords: columns.lat >= 0 && columns.lng >= 0 ? coordinates(row, columns) : null,
      missing: !name || !zone || packages === null || columns.sep < 0 || columns.oct < 0 || columns.nov < 0,
      raw: row,
      visited: savedFlag(columns.visited),
      recovered: savedFlag(columns.recovered),
      priorityPinned: savedFlag(columns.priorityPinned),
      pending: recoveryValue(columns.pending) ?? '',
      saleQuantity: recoveryValue(columns.saleQuantity) ?? '',
      currentPrice: recoveryValue(columns.currentPrice) ?? ''
    };
  }

  function classify(clients) {
    clients.forEach((client) => {
      client.priority = Boolean(client.priorityPinned) || (client.central && client.sep !== null && client.oct !== null && !hasPurchase(client.sep) && !hasPurchase(client.oct) && (client.packages ?? 0) > 10);
      client.volumeFlag = (client.packages ?? 0) >= 10;
      client.followup = client.nov;
    });
  }

  function displayValue(value) { return value === null || value === undefined ? '—' : Number(value).toLocaleString('es'); }

  function saveRecovery() {
    if (!state.source || state.demo) return;
    const saved = Object.fromEntries(state.clients.map((client) => [client.id, {
      visited: Boolean(client.visited), recovered: Boolean(client.recovered), priorityPinned: Boolean(client.priorityPinned), pending: client.pending ?? '', saleQuantity: client.saleQuantity ?? '', currentPrice: client.currentPrice ?? ''
    }]));
    try { localStorage.setItem(`clientes-nehu-recuperacion:${state.source}`, JSON.stringify(saved)); }
    catch { toast('No se pudieron guardar los cambios en este navegador.'); }
  }

  function restoreRecovery(clients, source) {
    try {
      const saved = JSON.parse(localStorage.getItem(`clientes-nehu-recuperacion:${source}`) || '{}');
      clients.forEach((client) => Object.assign(client, saved[client.id] || {}));
    } catch { /* Si los datos guardados no se pueden leer, se inicia sin cambios. */ }
  }

  function exportWorkbook() {
    if (!state.clients.length || !window.XLSX) return toast('Carga una base de Excel antes de descargar.');
    const headers = [...state.headers, 'Visitado', 'Recuperado', 'Prioridad manual', 'Pendientes', 'Cantidad a vender diciembre', 'Precio actual diciembre'];
    const rows = state.clients.map((client) => [
      ...state.headers.map((_, index) => client.raw[index] ?? ''),
      client.visited ? 'Sí' : 'No', client.recovered ? 'Sí' : 'No', client.priorityPinned ? 'Sí' : 'No', client.pending ?? '', client.saleQuantity ?? '', client.currentPrice ?? ''
    ]);
    const sheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Clientes');
    const filename = (state.source.replace(/\.(xlsx|xls|csv)$/i, '') || 'clientes') + '-actualizado.xlsx';
    XLSX.writeFile(workbook, filename);
    toast('Excel actualizado descargado');
  }

  function renderStats() {
    const count = {
      priority: state.clients.filter((client) => client.priority).length,
      volume: state.clients.filter((client) => client.volumeFlag).length,
      nov: state.clients.filter((client) => client.followup).length,
      visited: state.clients.filter((client) => client.visited).length,
      recovered: state.clients.filter((client) => client.recovered).length,
      pending: state.clients.filter((client) => client.pending?.trim()).length
    };
    $('#stats').innerHTML = [
      ['priority', count.priority, 'Prioridad', 'Céntricos · >10'],
      ['volume', count.volume, 'Volumen alto', '10 paquetes o más'],
      ['nov', count.nov, 'Seguimiento', 'Compraron en nov.']
    ].map(([key, amount, title, subtitle]) => `<button class="stat ${key} ${state.filter === key ? 'active' : ''}" type="button" data-filter="${key}"><strong>${amount}</strong><span>${title}</span><span>${subtitle}</span></button>`).join('');
  }

  function renderChips() {
    const counts = {
      all: state.clients.length,
      priority: state.clients.filter((client) => client.priority).length,
      volume: state.clients.filter((client) => client.volumeFlag).length,
      nov: state.clients.filter((client) => client.followup).length,
      visited: state.clients.filter((client) => client.visited).length,
      recovered: state.clients.filter((client) => client.recovered).length,
      pending: state.clients.filter((client) => client.pending?.trim()).length
    };
    const labels = [['all', 'Todos'], ['priority', 'Prioridad'], ['volume', '10+ paquetes'], ['nov', 'Noviembre'], ['visited', 'Visitados'], ['recovered', 'Recuperados'], ['pending', 'Pendientes']];
    $('#chips').innerHTML = labels.map(([key, label]) => `<button class="chip ${state.filter === key ? 'active' : ''}" type="button" role="tab" aria-selected="${state.filter === key}" data-filter="${key}">${label}<span class="count">${counts[key]}</span></button>`).join('');
  }

  function clientCard(client) {
    const initials = client.name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
    const tags = [];
    if (client.central) tags.push('<span class="tag blue">Zona céntrica</span>');
    else if (client.zone) tags.push(`<span class="tag gray">${escapeHTML(client.zone)}</span>`);
    if (client.priority) tags.push('<span class="tag coral">Prioridad</span>');
    if (hasPurchase(client.sep) || hasPurchase(client.oct)) tags.push(`<span class="tag gray">Compró en ${[hasPurchase(client.sep) ? 'sep.' : '', hasPurchase(client.oct) ? 'oct.' : ''].filter(Boolean).join(' y ')}</span>`);
    else tags.push('<span class="tag coral">Sin compra sep–oct</span>');
    if (client.nov) tags.push('<span class="tag teal">Seguimiento · noviembre</span>');
    if (client.missing) tags.push('<span class="tag amber">Revisar datos</span>');
    const mapHref = client.coords ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${client.coords.lat},${client.coords.lng}`)}` : '';
    const searchable = normalize(`${client.name} ${client.zone}`);
    return `<article class="client-card ${client.priority ? 'is-priority' : ''} ${client.nov ? 'is-nov' : ''}" data-search="${escapeHTML(searchable)}">
      <div class="card-head"><div class="avatar" aria-hidden="true">${escapeHTML(initials || '?')}</div><div class="card-title"><h3>${escapeHTML(client.name)}</h3><p>${escapeHTML(client.zone || 'Zona no indicada')}</p></div><div class="pkg"><strong>${displayValue(client.packages)}</strong><span>paquetes</span></div></div>
      <div class="tags">${tags.join('')}</div>
      <div class="monthly-values"><div><span>Septiembre</span><strong>${displayMonth(client.sep)}</strong></div><div><span>Octubre</span><strong>${displayMonth(client.oct)}</strong></div><div><span>Noviembre</span><strong>${displayMonth(client.nov)}</strong></div><div><span>P.U.</span><strong>${displayValue(client.unitPrice)}</strong></div></div>
      <div class="recovery-panel">
        <label class="visit-check"><input type="checkbox" data-visited="${escapeHTML(client.id)}" ${client.visited ? 'checked' : ''}> Visitado</label>
        <label class="recovered-check"><input type="checkbox" data-recovered="${escapeHTML(client.id)}" ${client.recovered ? 'checked' : ''}> Recuperado</label>
        <label class="visit-check"><input type="checkbox" data-priority="${escapeHTML(client.id)}" ${client.priorityPinned ? 'checked' : ''}> Mantener en prioridad</label>
        <label class="pending-field">Pendientes<textarea data-pending="${escapeHTML(client.id)}" rows="2" placeholder="Anota qué falta o cuándo volver">${escapeHTML(client.pending ?? '')}</textarea></label>
        <label>Cantidad a vender en diciembre<input type="number" min="0" step="any" data-sale-quantity="${escapeHTML(client.id)}" value="${escapeHTML(client.saleQuantity ?? '')}" placeholder="Cantidad"></label>
        <label>Precio actual de diciembre<input type="number" min="0" step="any" data-current-price="${escapeHTML(client.id)}" value="${escapeHTML(client.currentPrice ?? '')}" placeholder="Precio"></label>
      </div>
      <div class="card-actions"><a class="btn primary ${mapHref ? '' : 'disabled'}" ${mapHref ? `href="${mapHref}" target="_blank" rel="noopener noreferrer"` : 'aria-disabled="true" tabindex="-1"'}>${MAP_ICON}<span>${mapHref ? 'Abrir en Maps' : 'Sin coordenadas'}</span></a><button class="btn copy" type="button" data-copy="${escapeHTML(mapHref)}" ${mapHref ? '' : 'disabled'} aria-label="Copiar enlace de Google Maps" title="Copiar enlace">${COPY_ICON}</button></div>
    </article>`;
  }

  function render() {
    renderStats();
    renderChips();
    const query = normalize(state.query);
    let list = state.clients.filter((client) => {
      const matchesFilter = state.filter === 'all' || (state.filter === 'priority' ? client.priority : state.filter === 'volume' ? client.volumeFlag : state.filter === 'nov' ? client.followup : state.filter === 'visited' ? client.visited : state.filter === 'recovered' ? client.recovered : Boolean(client.pending?.trim()));
      return matchesFilter && (!query || normalize(`${client.name} ${client.zone}`).includes(query));
    });
    list.sort((a, b) => {
      if (state.sort === 'packages') return (b.packages ?? -1) - (a.packages ?? -1);
      if (state.sort === 'name') return a.name.localeCompare(b.name, 'es');
      return Number(b.priority) - Number(a.priority) || Number(b.followup) - Number(a.followup) || (b.packages ?? -1) - (a.packages ?? -1);
    });
    $('#resultCount').textContent = `${list.length} ${list.length === 1 ? 'cliente' : 'clientes'}`;
    $('#clientList').innerHTML = list.map(clientCard).join('');
    $('#filterEmpty').hidden = list.length > 0;
    $('#notice').innerHTML = state.clients.some((client) => client.missing) ? '<div class="notice"><span aria-hidden="true">ⓘ</span><p>Algunas filas tienen datos incompletos o columnas de meses sin asignar. Revisa las etiquetas “Revisar datos”.</p></div>' : '';
    setView('data');
  }

  function selectFilter(filter) {
    state.filter = filter;
    render();
  }

  function importRows(headers, rows, filename) {
    const detected = detectColumns(headers);
    const recoveryAliases = { visited: ['Visitado'], recovered: ['Recuperado'], priorityPinned: ['Prioridad manual'], pending: ['Pendientes'], saleQuantity: ['Cantidad a vender diciembre'], currentPrice: ['Precio actual diciembre'] };
    Object.entries(recoveryAliases).forEach(([key, aliases]) => { detected[key] = findHeader(headers, aliases); });
    showMapping(headers, rows, detected, filename);
  }

  function showMapping(headers, rows, detected, filename) {
    const fields = [
      ['name', 'Nombre del cliente', true], ['zone', 'Zona / barrio / sector', false], ['packages', 'Cantidad total de paquetes', false], ['unitPrice', 'Precio P.U.', false],
      ['sep', 'Compras en septiembre', false], ['oct', 'Compras en octubre', false], ['nov', 'Compras en noviembre', false], ['lat', 'Latitud', false], ['lng', 'Longitud', false]
    ];
    const options = headers.map((header, index) => `<option value="${index}">${escapeHTML(header || `Columna ${index + 1}`)}</option>`).join('');
    const selectors = fields.map(([key, label, required]) => `<div class="field"><label for="map-${key}">${label}${required ? ' <span class="req">*</span>' : ''}</label><select id="map-${key}" data-column="${key}"><option value="-1">No asignar</option>${options}</select></div>`).join('');
    setView(state.clients.length ? 'data' : 'empty');
    openSheet(`<h2>Revisa las columnas</h2><p class="sheet-sub">Elegimos algunas automáticamente. Confirma qué columna corresponde a cada dato para clasificar bien.</p><div class="source-line"><span class="source-dot"></span><span>Archivo: <strong>${escapeHTML(filename)}</strong></span></div><div>${selectors}</div><div class="sheet-actions"><button class="btn-lg ghost" type="button" id="cancelMapping">Cancelar</button><button class="btn-lg primary" type="button" id="applyMapping">Mostrar clientes</button></div>`);
    fields.forEach(([key]) => { $(`#map-${key}`).value = String(detected[key]); });
    $('#cancelMapping').addEventListener('click', closeSheet);
    $('#applyMapping').addEventListener('click', () => {
      const columns = Object.fromEntries(fields.map(([key]) => [key, Number($(`#map-${key}`).value)]));
      ['visited', 'recovered', 'priorityPinned', 'pending', 'saleQuantity', 'currentPrice'].forEach((key) => { columns[key] = detected[key]; });
      if (columns.name < 0) return toast('Selecciona la columna del nombre.');
      state.clients = rows.map((row, index) => makeClient(row, columns, index)).filter((client) => client.name && !/^Cliente \d+$/.test(client.name));
      state.source = filename;
      state.headers = headers;
      state.demo = false;
      state.filter = 'priority';
      closeSheet();
      if (!state.clients.length) { setView('empty'); return toast('No se encontraron filas de clientes.'); }
      classify(state.clients);
      restoreRecovery(state.clients, filename);
      classify(state.clients);
      $('#eyebrow').textContent = `Base · ${filename}`;
      render();
      toast(`${state.clients.length} clientes cargados`);
    });
  }

  async function readFile(file) {
    if (!file) return;
    if (!window.XLSX) return toast('No se pudo cargar el lector de Excel. Revisa tu conexión e inténtalo otra vez.');
    setView('loading');
    try {
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data, { type: 'array', cellDates: true });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true, blankrows: false });
      const headerIndex = matrix.findIndex((row) => row.some((cell) => String(cell).trim()));
      if (headerIndex < 0 || matrix.length <= headerIndex + 1) throw new Error('No hay filas de datos en la primera hoja.');
      const headers = matrix[headerIndex].map((value, index) => String(value || `Columna ${index + 1}`).trim());
      const rows = matrix.slice(headerIndex + 1).filter((row) => row.some((value) => value !== '' && value !== null)).map((row) => Object.fromEntries(headers.map((header, index) => [index, row[index] ?? ''])));
      importRows(headers, rows, file.name);
    } catch (error) {
      setView(state.clients.length ? 'data' : 'empty');
      toast(error.message || 'No se pudo leer el archivo.');
    }
  }

  function demoData() {
    const examples = [
      { name: 'Comercial Central', zone: 'Zona céntrica · Centro', packages: 18, unitPrice: 25, sep: 4, oct: 0, nov: 0, central: true, coords: { lat: 19.4326, lng: -99.1332 }, priority: true, volumeFlag: true, followup: false },
      { name: 'Abarrotes La Esquina', zone: 'Centro', packages: 12, unitPrice: 25, sep: 0, oct: 3, nov: 2, central: true, coords: { lat: 19.4351, lng: -99.141 }, priority: true, volumeFlag: true, followup: true },
      { name: 'Mini Súper del Parque', zone: 'Colonia Norte', packages: 24, unitPrice: 25, sep: 5, oct: 0, nov: 6, central: false, coords: { lat: 19.44, lng: -99.13 }, priority: false, volumeFlag: true, followup: true },
      { name: 'Tienda El Roble', zone: 'Barrio San Miguel', packages: 8, unitPrice: 25, sep: 0, oct: 0, nov: 0, central: false, coords: null, priority: false, volumeFlag: false, followup: false },
      { name: 'Mercado Central 2', zone: 'Centro histórico', packages: 15, unitPrice: 25, sep: 0, oct: 0, nov: 0, central: true, coords: { lat: 19.427, lng: -99.127 }, priority: true, volumeFlag: true, followup: false }
    ];
    state.clients = examples;
    state.source = 'Datos de ejemplo';
    state.headers = [];
    state.demo = true;
    state.filter = 'priority';
    $('#eyebrow').textContent = 'Ejemplo · Giga';
    render();
    toast('Estás viendo datos de ejemplo');
  }

  function showMenu() {
    openSheet(`<h2>Opciones</h2><p class="sheet-sub">Base: ${escapeHTML(state.source || 'sin cargar')}</p><div class="menu-list"><button class="menu-item" type="button" id="menuUpload"><span class="mi-icon">↑</span><span class="mi-text">Cargar otra base<small>Excel o CSV guardado en tu dispositivo</small></span><span class="mi-arrow">›</span></button><button class="menu-item" type="button" id="menuMethod"><span class="mi-icon">◎</span><span class="mi-text">Cómo se clasifica<small>Consulta las reglas de prioridad y seguimiento</small></span><span class="mi-arrow">›</span></button><button class="menu-item" type="button" id="menuClear"><span class="mi-icon">↺</span><span class="mi-text">Limpiar base<small>Volver a la pantalla de carga</small></span><span class="mi-arrow">›</span></button></div>`);
    $('#menuUpload').addEventListener('click', () => { closeSheet(); $('#fileInput').click(); });
    $('#menuMethod').addEventListener('click', showMethod);
    $('#menuClear').addEventListener('click', () => { state.clients = []; state.source = ''; state.filter = 'priority'; $('#eyebrow').textContent = 'Cartera · Giga'; closeSheet(); setView('empty'); });
  }

  function showMethod() {
    openSheet(`<h2>Reglas de clasificación</h2><p class="sheet-sub">La prioridad y el seguimiento se muestran con colores distintos para facilitar la revisión.</p><div class="rule"><span class="rule-num">1</span><div><h3>Prioridad · coral</h3><p>Zona identificada como céntrica, más de 10 paquetes y sin compra registrada en septiembre ni octubre. También puedes fijar a un cliente con el check.</p></div></div><div class="rule"><span class="rule-num teal">2</span><div><h3>Seguimiento · verde</h3><p>Clientes con compra en noviembre, sin importar si también son prioridad.</p></div></div><div class="rule"><span class="rule-num amber">3</span><div><h3>Datos incompletos</h3><p>10 paquetes o más. Los meses vacíos o no asignados no confirman que no hubo compras. Si faltan columnas, revisa la asignación al importar.</p></div></div><p class="sheet-note">Los enlaces de Google Maps usan latitud y longitud de la fila. Los archivos se procesan en este dispositivo; la librería de Excel se carga desde una CDN.</p>`);
  }

  function installEvents() {
    const fileInput = $('#fileInput');
    $('#uploadBtn').addEventListener('click', () => fileInput.click());
    $('#emptyUploadBtn').addEventListener('click', () => fileInput.click());
    $('#demoBtn').addEventListener('click', demoData);
    $('#exportBtn').addEventListener('click', exportWorkbook);
    $('#menuBtn').addEventListener('click', showMenu);
    fileInput.addEventListener('change', (event) => { const file = event.target.files[0]; if (file) readFile(file); event.target.value = ''; });
    $('#searchInput').addEventListener('input', (event) => { state.query = event.target.value; $('#clearSearch').hidden = !state.query; render(); });
    $('#clearSearch').addEventListener('click', () => { state.query = ''; $('#searchInput').value = ''; $('#clearSearch').hidden = true; render(); $('#searchInput').focus(); });
    $('#sortBtn').addEventListener('click', () => { state.sort = state.sort === 'priority' ? 'packages' : state.sort === 'packages' ? 'name' : 'priority'; $('#sortBtn').innerHTML = `${state.sort === 'priority' ? 'Prioridad' : state.sort === 'packages' ? 'Paquetes' : 'Nombre'} <span class="caret" aria-hidden="true">▾</span>`; render(); });
    $('#showAllBtn').addEventListener('click', () => selectFilter('all'));
    $('#sheetBackdrop').addEventListener('click', (event) => { if (event.target === $('#sheetBackdrop')) closeSheet(); });
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !$('#sheetBackdrop').hidden) closeSheet(); });
    document.addEventListener('click', async (event) => {
      const filterButton = event.target.closest('[data-filter]');
      if (filterButton) selectFilter(filterButton.dataset.filter);
      const copyButton = event.target.closest('[data-copy]');
      if (copyButton && copyButton.dataset.copy) {
        try { await navigator.clipboard.writeText(copyButton.dataset.copy); toast('Enlace de Maps copiado'); }
        catch { toast('No se pudo copiar el enlace.'); }
      }
    });
    document.addEventListener('change', (event) => {
      const input = event.target;
      const id = input.dataset.visited || input.dataset.recovered || input.dataset.priority || input.dataset.pending || input.dataset.saleQuantity || input.dataset.currentPrice;
      if (!id) return;
      const client = state.clients.find((item) => item.id === id);
      if (!client) return;
      if (input.dataset.visited) client.visited = input.checked;
      if (input.dataset.recovered) client.recovered = input.checked;
      if (input.dataset.priority) { client.priorityPinned = input.checked; classify(state.clients); }
      if (input.dataset.pending) client.pending = input.value;
      if (input.dataset.saleQuantity) client.saleQuantity = input.value === '' ? '' : parseNumber(input.value);
      if (input.dataset.currentPrice) client.currentPrice = input.value === '' ? '' : parseNumber(input.value);
      saveRecovery();
      if (input.type === 'checkbox') render();
    });
    let dragDepth = 0;
    document.addEventListener('dragenter', (event) => { event.preventDefault(); dragDepth += 1; $('#dropOverlay').hidden = false; });
    document.addEventListener('dragover', (event) => event.preventDefault());
    document.addEventListener('dragleave', (event) => { event.preventDefault(); dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('#dropOverlay').hidden = true; });
    document.addEventListener('drop', (event) => { event.preventDefault(); dragDepth = 0; $('#dropOverlay').hidden = true; readFile(event.dataTransfer.files[0]); });
  }

  installEvents();
  setView('empty');
})();
