(() => {
  'use strict';

  const $ = (selector) => document.querySelector(selector);
  const on = (selector, event, handler) => { const element = $(selector); if (element) element.addEventListener(event, handler); };
  const state = { clients: [], source: '', headers: [], coordInfo: { lat: '', lng: '', coord: '' }, filter: 'all', query: '', sort: 'priority', toastTimer: 0, demo: false, view: 'list', sheetTitle: '' };
  let leafletMap = null;
  let leafletLayer = null;
  let googleToken = '';
  let googleTokenExpires = 0;
  let sheetSaveTimer = 0;
  const GOOGLE_CLIENT_ID = '79463888779-ane9q8pvlob8kj4qtn86linq9kvoq665.apps.googleusercontent.com';
  const GOOGLE_SHEET_ID = '147ULS4OudZNvdMZ4MhIJ4-oJXBYwXNTskMUf5fhNLUI';
  const MAP_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg>';
  const COPY_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>';
  const EDIT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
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

  function googleError(code, detail) {
    const error = new Error(detail || code || 'No se pudo autorizar Google.');
    error.code = String(code || '').toLowerCase();
    return error;
  }

  function googleErrorHelp(raw) {
    const text = String(raw || '').toLowerCase();
    if (/invalid_client|\b401\b/.test(text)) return {
      title: 'Google no reconoce esta app',
      note: 'El Client ID configurado no existe o no es de tipo “Aplicación web”. El error ocurre antes de llegar a tu hoja.',
      detail: `Client ID configurado: ${GOOGLE_CLIENT_ID}`,
      steps: [
        'Abre Google Cloud Console → APIs & Services → OAuth consent screen y configúrala (tipo External, en Testing, agrega tu correo como test user).',
        'Ve a Credentials y revisa que ese Client ID exista y sea de tipo “Aplicación web”.',
        'Si no aparece, crea uno nuevo y en Authorized JavaScript origins agrega exactamente https://keelowk.github.io (sin /Clientesnehu/ y sin barra final).',
        'Copia el Client ID nuevo y pégalo en la sala para que la app lo use.'
      ]
    };
    if (/origin_mismatch|no registered origin|idpiframe_initialization_failed/.test(text)) return {
      title: 'Origen no autorizado',
      note: 'El Client ID existe, pero el dominio de la app no está entre sus orígenes permitidos.',
      steps: [
        'Abre Google Cloud Console → Credentials y edita el OAuth client ID de tipo “Aplicación web”.',
        'En Authorized JavaScript origins agrega https://keelowk.github.io, sin ruta y sin barra final.',
        'Guarda y espera un minuto: Google tarda en aplicar el cambio.',
        'Vuelve a intentar con Reintentar.'
      ]
    };
    if (/permission|\b403\b|forbidden|does not have/.test(text)) return {
      title: 'Sin permiso sobre la hoja',
      note: 'La cuenta con la que entraste no puede leer o editar esta hoja.',
      steps: [
        'Abre la hoja en Google Sheets e inicia sesión con la misma cuenta.',
        'Comparte la hoja con esa cuenta con permiso de Editor.',
        'Si tienes varias cuentas, elige la correcta en la ventana de Google.',
        'Vuelve a intentar con Reintentar.'
      ]
    };
    return null;
  }

  function showGoogleError(error, fallback = 'No se pudo conectar Google', retry = loadGoogleSheet) {
    const code = String(error?.code || '').toLowerCase();
    if (code === 'access_denied') return toast('No diste permiso a la app. Puedes intentarlo de nuevo.');
    if (code === 'popup_closed') return toast('Cerraste la ventana de Google antes de terminar.');
    if (code === 'popup_failed_to_open') return toast('El navegador bloqueó la ventana de Google. Permite ventanas emergentes e intenta de nuevo.');
    const info = code === 'gsi_unavailable' ? null : googleErrorHelp(`${code} ${error?.message || ''}`);
    if (!info) return toast(`${fallback}: ${error?.message || 'error desconocido'}`);
    const steps = info.steps.map((text, index) => `<div class="rule"><span class="rule-num amber">${index + 1}</span><div><p>${escapeHTML(text)}</p></div></div>`).join('');
    const detail = info.detail ? `<p class="sheet-note">${escapeHTML(info.detail)}</p>` : '';
    const actions = retry
      ? `<div class="sheet-actions"><button class="btn-lg primary" id="googleRetry" type="button">Reintentar</button><button class="btn-lg ghost" id="googleClose" type="button">Cerrar</button></div>`
      : `<div class="sheet-actions"><button class="btn-lg primary" id="googleClose" type="button">Entendido</button></div>`;
    openSheet(`<h2>${escapeHTML(info.title)}</h2><p class="sheet-sub">${escapeHTML(info.note)}</p>${detail}${steps}<p class="sheet-note">Esto no cambia ni borra tu hoja: solo impide iniciar sesión desde esta app.</p>${actions}`);
    if (retry) $('#googleRetry').addEventListener('click', () => { closeSheet(); retry(); });
    $('#googleClose').addEventListener('click', closeSheet);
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

  function findHeaderExact(headers, aliases) {
    const normalized = headers.map(slugHeader);
    for (const alias of aliases) {
      const wanted = normalize(alias);
      const exact = normalized.findIndex((header) => header === wanted);
      if (exact >= 0) return exact;
    }
    return -1;
  }

  const COLUMN_ALIASES = {
    name: ['cliente', 'nombre cliente', 'nombre', 'nombrerazonsocial', 'nombre razon social', 'razon social', 'client'],
    dni: ['dni', 'documento', 'dni cliente', 'doc'],
    ruc: ['ruc', 'ruc cliente'],
    zone: ['zona', 'barrio', 'sector', 'ubicacion'],
    address: ['direccion', 'dirección', 'domicilio', 'direccion cliente', 'address'],
    locality: ['localidad', 'distrito', 'ciudad', 'provincia', 'departamento'],
    lastPurchase: ['ultimo mes de compra', 'último mes de compra', 'ultima compra', 'ultimo mes compra', 'última compra'],
    status: ['estado', 'estado cliente', 'estatus', 'situacion', 'situación'],
    packages: ['paquetes', 'volumen', 'cantidad paquetes', 'total paquetes', 'compras paquetes', 'piezas', 'giga'],
    unitPrice: ['p u', 'p.u.', 'precio unitario', 'precio por unidad', 'precio paquete', 'precio por paquete'],
    lat: ['latitud', 'latitude', 'lat', 'coord y', 'coordenada y', 'coordenada lat', 'geo lat'],
    lng: ['longitud', 'longitude', 'lng', 'lon', 'long', 'coord x', 'coordenada x', 'coordenada lng', 'geo lng'],
    sep: ['septiembre', 'setiembre', 'sep', 'sept'],
    oct: ['octubre', 'oct'],
    nov: ['noviembre', 'nov']
  };

  // This workbook keeps the unit price in column N (index 13).
  // "Precio actual de diciembre" is stored in column W (index 22).
  // They are separate fields and must not create extra columns at the end.
  const UNIT_PRICE_INDEX = 13;
  const CURRENT_PRICE_INDEX = 22; // W

  function assertCurrentPriceColumn(headers) {
    const header = String(headers[CURRENT_PRICE_INDEX] ?? '').trim();
    if (!header) return;
    const n = normalize(header).replace(/\s+/g, ' ').trim();
    const allowed = new Set([
      'precio actual diciembre',
      'precio actual de diciembre',
      'precio actual dic',
      'precio diciembre',
      'precio dic',
      'current price',
      'currentprice'
    ]);
    if (!allowed.has(n)) {
      throw new Error(`La columna W (índice 23) ya tiene el encabezado "${header}" y no parece ser "Precio actual diciembre". No se sobrescribió para proteger la hoja.`);
    }
  }

  // The real layout of this sheet is:
  //   P = LONGITUD (index 15) and Q = LATITUD (index 16).
  // If those headers are missing, verify that the columns really contain
  // coordinate-like values before trusting the position.
  function positionalLatLng(headers, rows) {
    if (headers.length < 17 || !rows.length) return null;
    let checked = 0;
    let valid = 0;
    let decimals = 0;
    for (const row of rows.slice(0, 60)) {
      const lngRaw = String(row[15] ?? '').trim();
      const latRaw = String(row[16] ?? '').trim();
      if (!lngRaw && !latRaw) continue;
      checked += 1;
      if (/[.,]\d+/.test(lngRaw) || /[.,]\d+/.test(latRaw)) decimals += 1;
      const lng = repairGeoNumber(lngRaw, 'lng');
      const lat = repairGeoNumber(latRaw, 'lat');
      if (lat === null || lng === null) continue;
      if (Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
      if (lat === 0 && lng === 0) continue;
      valid += 1;
    }
    // Accept oversized integers that repairGeoNumber can fix (no visible decimal required).
    if (checked < 1 || valid < 1) return null;
    if (valid / checked < 0.25) return null;
    if (decimals < 1 && valid < Math.min(5, checked)) return null;
    return { lat: 16, lng: 15 };
  }

  // Last resort when neither names nor P/Q work: pick the two columns whose
  // content looks numeric, assigning the column with larger magnitudes to lng.
  function contentLatLng(headers, rows) {
    if (!rows.length) return null;
    const width = headers.length;
    const stats = [];
    for (let col = 0; col < width; col += 1) {
      let checked = 0; let valid = 0; let sumAbs = 0;
      for (const row of rows.slice(0, 60)) {
        const raw = String(row[col] ?? '').trim();
        if (!raw) continue;
        checked += 1;
        const value = parseNumber(raw);
        if (value === null || value === 0 || Math.abs(value) > 180) continue;
        valid += 1; sumAbs += Math.abs(value);
      }
      if (checked < 2 || valid / checked < 0.7) continue;
      stats.push({ col, mean: sumAbs / valid, valid });
    }
    if (stats.length < 2) return null;
    stats.sort((a, b) => b.mean - a.mean);
    const lng = stats[0];
    const lat = stats.find((item) => item.col !== lng.col && item.mean < lng.mean);
    if (!lat) return null;
    return { lat: lat.col, lng: lng.col };
  }

  function detectColumns(headers, rows = []) {
    const columns = Object.fromEntries(Object.entries(COLUMN_ALIASES).map(([key, names]) => [key, findHeader(headers, names)]));
    // Single-letter X/Y only on exact match (avoid false positives).
    if (columns.lat < 0) { const y = findHeaderExact(headers, ['y']); if (y >= 0) columns.lat = y; }
    if (columns.lng < 0) { const x = findHeaderExact(headers, ['x']); if (x >= 0) columns.lng = x; }
    // Fallback: any header whose name clearly means lat/lng (catches "Lat.", "Long.", "GeoLat", etc.)
    if (columns.lat < 0) columns.lat = headers.findIndex((h) => /\b(latitud|latitude|lat|geolat)\b/.test(normalize(h)));
    if (columns.lng < 0) columns.lng = headers.findIndex((h, i) => i !== columns.lat && /\b(longitud|longitude|lng|lon|long|geolong)\b/.test(normalize(h)));
    // Combined coords column (e.g. "Coordenadas", "GPS", "Maps", a link/ubicacion column).
    const coordHeader = headers.findIndex((header, index) => {
      if (index === columns.lat || index === columns.lng) return false;
      const h = normalize(header);
      if (!h) return false;
      return /\b(coordenadas?|coords?|gps|google maps|maps|mapa|link mapa|liga mapa|url mapa|enlace mapa|ubicacion gps|ubicacion|posicion|localizacion|geolocalizacion|punto|waze)\b/.test(h);
    });
    columns.coord = coordHeader;
    // Positional fallback: P = longitud, Q = latitud.
    if (columns.lat < 0 || columns.lng < 0) {
      const positional = positionalLatLng(headers, rows);
      if (positional) {
        if (columns.lat < 0) columns.lat = positional.lat;
        if (columns.lng < 0) columns.lng = positional.lng;
      }
    }
    // Content fallback when headers are blank or shifted.
    if (columns.lat < 0 || columns.lng < 0) {
      const content = contentLatLng(headers, rows);
      if (content) {
        if (columns.lat < 0) columns.lat = content.lat;
        if (columns.lng < 0) columns.lng = content.lng;
      }
    }
    // Fixed columns for this workbook layout.
    // N = P.U. (unit price). W = Precio actual diciembre (current december price).
    columns.unitPrice = UNIT_PRICE_INDEX;
    assertCurrentPriceColumn(headers);
    columns.currentPrice = CURRENT_PRICE_INDEX;
    return columns;
  }

  function parseNumber(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    let text = String(value ?? '')
      .replace(/[\u2212\u2013\u2014]/g, '-')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, '')
      .replace(/[^\d.,+\-]/g, '');
    if (!text || !/\d/.test(text)) return null;
    const hasComma = text.includes(',');
    const hasDot = text.includes('.');
    const dotCount = (text.match(/\./g) || []).length;
    if (hasComma && hasDot) {
      // The last separator is the decimal one: "1.234,56" / "1,234.56".
      if (text.lastIndexOf(',') > text.lastIndexOf('.')) text = text.slice(0, text.lastIndexOf(',')).replace(/[.,]/g, '') + '.' + text.slice(text.lastIndexOf(',') + 1);
      else text = text.replace(/,/g, '');
    } else if (hasComma) {
      // Decimal comma ("-74,537841") or thousands: keep the last comma as decimal.
      const last = text.lastIndexOf(',');
      text = text.slice(0, last).replace(/,/g, '') + '.' + text.slice(last + 1);
    } else if (hasDot && dotCount > 1) {
      // Spanish/Sheets thousand dots: "-74.537.841" → "-74537841"
      text = text.replace(/\./g, '');
    }
    const number = Number(text);
    return Number.isFinite(number) ? number : null;
  }

  // Send a real number to Sheets. A string like "46.155" with USER_ENTERED
  // is read as 46155 in a Spanish locale, and the card then shows 46.155.
  function sheetNumber(value) {
    if (value === '' || value === null || value === undefined) return '';
    const number = typeof value === 'number' ? value : parseNumber(value);
    return number === null ? '' : number;
  }

  // P.U. (columna N) es independiente del precio actual de diciembre (columna W).
  function unitPriceForSheet(unitPrice) {
    return sheetNumber(unitPrice);
  }

  // Sheets often stores GPS without the decimal (or shows thousand dots), e.g.
  // -74537841 for -74.537841 and -8378469… for -8.378…. Rebuild the decimal.
  function repairGeoNumber(value, axis) {
    const raw = parseNumber(value);
    if (raw === null || raw === 0) return null;
    const maxAbs = axis === 'lat' ? 90 : 180;
    if (Math.abs(raw) <= maxAbs) return raw;

    const neg = raw < 0;
    const digits = String(Math.abs(raw)).replace(/\D/g, '').replace(/^0+/, '') || '0';
    if (digits === '0') return null;

    // Prefer 1 integer digit for lat (Pucallpa ~-8) and 2 for lng (~-74).
    const preferred = axis === 'lat' ? [1, 2] : [2, 3, 1];
    for (const intDigits of preferred) {
      if (digits.length <= intDigits) continue;
      const candidate = Number(`${neg ? '-' : ''}${digits.slice(0, intDigits)}.${digits.slice(intDigits)}`);
      if (!Number.isFinite(candidate)) continue;
      if (Math.abs(candidate) > maxAbs || Math.abs(candidate) < 0.1) continue;
      return candidate;
    }

    let scaled = raw;
    for (let i = 0; i < 18 && Math.abs(scaled) > maxAbs; i += 1) scaled /= 10;
    if (Math.abs(scaled) > maxAbs || Math.abs(scaled) < 0.1) return null;
    return scaled;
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

  // Convierte un monto del mes en paquetes por unidad:
  // ≥ 270 → monto / 13.50 ; < 270 → monto / 15.
  function monthPackages(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = parseNumber(value);
    if (number === null) return null; // "sí/no" u otro texto: no hay monto que dividir
    return number >= 270 ? number / 13.5 : number / 15;
  }

  // P.U. automático según el último mes con monto (noviembre → octubre → septiembre):
  // monto ≥ 270 → 13.50 ; monto < 270 → 15 ; sin monto en ningún mes → conserva el P.U. de N.
  function computedUnitPrice(client) {
    for (const value of [client.nov, client.oct, client.sep]) {
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        return value >= 270 ? 13.5 : 15;
      }
    }
    return client.unitPrice;
  }

  function displayMonth(value) {
    if (value === null || value === undefined) return '—';
    return typeof value === 'boolean' ? (value ? 'Sí' : 'No') : displayValue(value);
  }

  function isCentral(zone) {
    return /\b(centro|centrica|centrico|zona central|casco urbano|downtown)\b/.test(normalize(zone));
  }

  function asLatLng(a, b) {
    let lat = a; let lng = b;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    // Swap if values were entered as lng,lat (common)
    if (Math.abs(lat) > 90 && Math.abs(lng) <= 90) { const t = lat; lat = lng; lng = t; }
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
    return null;
  }

  function parseCoordPair(value) {
    const text = String(value ?? '').trim();
    if (!text) return null;
    // Google Maps URL patterns: @lat,lng  or  ?q=lat,lng  or  /search/lat,lng  or !3d..!4d..
    const at = text.match(/@(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/);
    const q = text.match(/[?&](?:q|query|ll)=(-?\d{1,2}(?:\.\d+)?)\s*[,+%20]\s*(-?\d{1,3}(?:\.\d+)?)/i);
    const path = text.match(/\/search\/(-?\d{1,2}(?:\.\d+)?)\s*[,+]\s*(-?\d{1,3}(?:\.\d+)?)/i);
    const place = text.match(/!3d(-?\d{1,2}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/);
    const match = at || q || path || place;
    if (match) {
      const coords = asLatLng(Number(match[1]), Number(match[2]));
      if (coords) return coords;
    }
    // "lat, lng" / "lat lng" / "lat;lng" (two numbers, dot decimals)
    const pair = text.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
    if (pair) return asLatLng(Number(pair[1]), Number(pair[2]));
    // Decimal-comma pair like "19,4326; -99,1332" or "19,4326 -99,1332"
    const decComma = text.match(/^\s*(-?\d{1,2}),(\d+)\s*[;\s]\s*(-?\d{1,3}),(\d+)\s*$/);
    if (decComma) return asLatLng(Number(`${decComma[1]}.${decComma[2]}`), Number(`${decComma[3]}.${decComma[4]}`));
    return null;
  }

  function coordinates(row, columns) {
    // 1) Separate lat/lng columns
    if (columns.lat >= 0 && columns.lng >= 0) {
      const lat = repairGeoNumber(row[columns.lat], 'lat');
      const lng = repairGeoNumber(row[columns.lng], 'lng');
      const direct = asLatLng(lat, lng);
      if (direct) return direct;
      // Some sheets put the full "lat,lng" pair in one of these columns.
      const merged = parseCoordPair(row[columns.lat]) || parseCoordPair(row[columns.lng]);
      if (merged) return merged;
    }
    // 2) Only one of lat/lng detected (or pair stored in a single column)
    if (columns.lat >= 0) { const p = parseCoordPair(row[columns.lat]); if (p) return p; }
    if (columns.lng >= 0) { const p = parseCoordPair(row[columns.lng]); if (p) return p; }
    // 3) A single combined column (Coordenadas / GPS / link)
    if (columns.coord >= 0) {
      const fromCell = parseCoordPair(row[columns.coord]);
      if (fromCell) return fromCell;
    }
    // 4) Scan any cell that looks like coords or a maps link
    for (const key of Object.keys(row)) {
      if (key === '__sheetRow') continue;
      const text = String(row[key] ?? '').trim();
      if (!text) continue;
      if (/google\.com\/maps|goo\.gl\/maps|maps\.app\.goo\.gl|!3d-?\d|@-?\d|\b-?\d{1,2}[.,]\d{2,}\s*[,;\s]\s*-?\d{1,3}[.,]\d{2,}/.test(text)) {
        const found = parseCoordPair(text);
        if (found) return found;
      }
    }
    // 5) Try parsing any cell as a coordinate pair (catches "19.43 -99.13" etc.)
    for (const key of Object.keys(row)) {
      if (key === '__sheetRow') continue;
      const found = parseCoordPair(row[key]);
      if (found) return found;
    }
    // 6) Final fallback: the known positional layout P (lng) / Q (lat), in case
    // columns could not be detected from the headers.
    const positionalLng = repairGeoNumber(row[15], 'lng');
    const positionalLat = repairGeoNumber(row[16], 'lat');
    if (positionalLat !== null && positionalLng !== null) {
      const coords = asLatLng(positionalLat, positionalLng);
      if (coords) return coords;
    }
    return null;
  }

  function findMapsUrl(row) {
    for (const key of Object.keys(row)) {
      if (key === '__sheetRow') continue;
      const text = String(row[key] ?? '').trim();
      if (!text) continue;
      const match = text.match(/https?:\/\/[^\s]*(?:google\.[a-z.]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps)[^\s]*/i);
      if (match) return match[0];
    }
    return '';
  }

  function makeClient(row, columns, index) {
    const recoveryValue = (column) => column >= 0 ? row[column] : undefined;
    const savedFlag = (column) => /^(si|yes|true|1)$/i.test(normalize(recoveryValue(column)));
    const name = String(row[columns.name] ?? '').trim();
    const dni = columns.dni >= 0 ? String(row[columns.dni] ?? '').trim() : '';
    const ruc = columns.ruc >= 0 ? String(row[columns.ruc] ?? '').trim() : '';
    const zone = columns.zone >= 0 ? String(row[columns.zone] ?? '').trim() : '';
    const address = columns.address >= 0 ? String(row[columns.address] ?? '').trim() : '';
    const locality = columns.locality >= 0 ? String(row[columns.locality] ?? '').trim() : '';
    const lastPurchase = columns.lastPurchase >= 0 ? String(row[columns.lastPurchase] ?? '').trim() : '';
    const status = columns.status >= 0 ? String(row[columns.status] ?? '').trim() : '';
    const packages = columns.packages >= 0 ? parseNumber(row[columns.packages]) : null;
    const sep = columns.sep >= 0 ? monthValue(row[columns.sep]) : null;
    const oct = columns.oct >= 0 ? monthValue(row[columns.oct]) : null;
    const nov = columns.nov >= 0 ? monthValue(row[columns.nov]) : null;
    const sepPackages = columns.sep >= 0 ? monthPackages(row[columns.sep]) : null;
    const octPackages = columns.oct >= 0 ? monthPackages(row[columns.oct]) : null;
    const novPackages = columns.nov >= 0 ? monthPackages(row[columns.nov]) : null;
    const unitPrice = columns.unitPrice >= 0 ? parseNumber(row[columns.unitPrice]) : null;
    return {
      id: `${index}-${name}`,
      name: name || `Cliente ${index + 1}`,
      dni,
      ruc,
      zone,
      address,
      locality,
      lastPurchase,
      status,
      packages,
      unitPrice,
      sep,
      oct,
      nov,
      sepPackages,
      octPackages,
      novPackages,
      central: isCentral(zone),
      coords: coordinates(row, columns),
      mapsUrl: findMapsUrl(row),
      sheetRow: row.__sheetRow || null,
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

  function hasDecemberPlan(client) {
    const hasValue = (value) => {
      if (value === null || value === undefined || value === '') return false;
      const number = parseNumber(value);
      return number !== null ? number > 0 : String(value).trim() !== '';
    };
    return hasValue(client.saleQuantity) || hasValue(client.currentPrice);
  }

  function classify(clients) {
    clients.forEach((client) => {
      client.priority = Boolean(client.priorityPinned) || (client.central && client.sep !== null && client.oct !== null && !hasPurchase(client.sep) && !hasPurchase(client.oct) && (client.packages ?? 0) > 10);
      client.volumeFlag = (client.packages ?? 0) >= 10;
      client.followup = client.nov;
      client.december = hasDecemberPlan(client);
    });
  }

  function displayValue(value) { return value === null || value === undefined ? '—' : Number(value).toLocaleString('es'); }

  function displayPackages(value) {
    if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
    return Number(Number(value).toFixed(2)).toLocaleString('es');
  }

  function displayMonthOrPackages(client, key) {
    const packages = client[`${key}Packages`];
    if (packages !== null && packages !== undefined) return displayPackages(packages);
    return displayMonth(client[key]);
  }

  function saveRecovery() {
    if (!state.source || state.demo) return;
    const saved = Object.fromEntries(state.clients.map((client) => [client.id, {
      visited: Boolean(client.visited), recovered: Boolean(client.recovered), priorityPinned: Boolean(client.priorityPinned), pending: client.pending ?? '', saleQuantity: client.saleQuantity ?? '', currentPrice: client.currentPrice ?? ''
    }]));
    try { localStorage.setItem(`clientes-nehu-recuperacion:${state.source}`, JSON.stringify(saved)); }
    catch { toast('No se pudieron guardar los cambios en este navegador.'); }
    if (googleToken && googleTokenExpires > Date.now()) {
      clearTimeout(sheetSaveTimer);
      sheetSaveTimer = setTimeout(saveSheetFollowups, 500);
    }
  }

  function googleAccessToken(options = {}) {
    return new Promise((resolve, reject) => {
      if (googleToken && googleTokenExpires > Date.now() + 60000) return resolve(googleToken);
      if (!window.google?.accounts?.oauth2) return reject(googleError('gsi_unavailable', 'No cargó la autorización de Google. Revisa tu conexión.'));
      const client = google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: 'https://www.googleapis.com/auth/spreadsheets',
        callback: (response) => {
          if (response.error) return reject(googleError(response.error, response.error_description || response.error));
          googleToken = response.access_token;
          googleTokenExpires = Date.now() + Number(response.expires_in || 3600) * 1000;
          resolve(googleToken);
        },
        error_callback: (error) => reject(googleError(error.type || error.message, error.message || 'No se pudo autorizar Google.'))
      });
      client.requestAccessToken({ prompt: options.interactive ? 'select_account' : '' });
    });
  }

  async function sheetRequest(range, options = {}) {
    if (!googleToken || googleTokenExpires <= Date.now()) throw new Error('La autorización venció. Vuelve a conectar Google Sheets.');
    const endpoint = range === 'values:batchUpdate'
      ? 'values:batchUpdate'
      : options.append
        ? `values/${encodeURIComponent(range)}:append?valueInputOption=${encodeURIComponent(options.valueInputOption || 'USER_ENTERED')}&insertDataOption=${encodeURIComponent(options.insertDataOption || 'INSERT_ROWS')}`
        : `values/${encodeURIComponent(range)}?valueRenderOption=UNFORMATTED_VALUE`;
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${GOOGLE_SHEET_ID}/${endpoint}`;
    const { append, valueInputOption, insertDataOption, ...fetchOptions } = options;
    const response = await fetch(url, { ...fetchOptions, headers: { Authorization: `Bearer ${googleToken}`, 'Content-Type': 'application/json', ...(fetchOptions.headers || {}) } });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error?.message || `Error de Google Sheets (${response.status}).`);
    return result;
  }

  function sheetColumn(index) {
    let value = index + 1;
    let label = '';
    while (value) { const remainder = (value - 1) % 26; label = String.fromCharCode(65 + remainder) + label; value = Math.floor((value - 1) / 26); }
    return label;
  }

  const HEADER_HINTS = [
    /\b(cliente|nombre|nombrerazonsocial|razon social)\b/,
    /\b(zona|localidad|barrio|sector)\b/,
    /\b(giga|paquetes|volumen|piezas)\b/,
    /\b(sep|sept|septiembre|setiembre)\b/,
    /\b(oct|octubre)\b/,
    /\b(nov|noviembre)\b/,
    /\b(latitud|latitude|lat|geolat)\b/,
    /\b(longitud|longitude|lng|lon|long|geolong)\b/,
    /\b(direccion|domicilio|address)\b/
  ];

  function headerRowScore(row) {
    if (!Array.isArray(row)) return 0;
    const cells = row.map((cell) => normalize(cell));
    let hints = 0;
    HEADER_HINTS.forEach((re) => { if (cells.some((cell) => re.test(cell))) hints += 1; });
    const filled = cells.filter(Boolean).length;
    return hints * 100 + Math.min(filled, 30);
  }

  // Find the real header row even if the sheet has a title or blank rows above it.
  function findHeaderRowIndex(matrix) {
    let best = -1; let bestScore = 0; let bestHints = 0;
    const limit = Math.min(matrix.length, 30);
    for (let i = 0; i < limit; i += 1) {
      const score = headerRowScore(matrix[i]);
      const hints = Math.floor(score / 100);
      if (score > bestScore || (score === bestScore && hints > bestHints)) { bestScore = score; best = i; bestHints = hints; }
    }
    if (best >= 0 && bestHints >= 3) return best;
    return matrix.findIndex((row) => Array.isArray(row) && row.some((cell) => String(cell).trim()));
  }

  function buildSheetTable(matrix) {
    if (!Array.isArray(matrix) || !matrix.length) return null;
    const headerIndex = findHeaderRowIndex(matrix);
    if (headerIndex < 0) return null;
    const headerRow = matrix[headerIndex] || [];
    // Keep every column that has data, even if the header row is shorter
    // (e.g. blank headers over columns P/Q).
    const maxCols = matrix.reduce((max, row) => Math.max(max, Array.isArray(row) ? row.length : 0), headerRow.length);
    const headers = Array.from({ length: maxCols }, (_, index) => String(headerRow[index] ?? '').trim());
    const rows = matrix.slice(headerIndex + 1)
      .map((row, index) => Object.assign(Object.fromEntries(headers.map((_, col) => [col, row[col] ?? ''])), { __sheetRow: headerIndex + index + 2 }))
      .filter((row) => Object.keys(row).some((key) => key !== '__sheetRow' && String(row[key]).trim() !== ''));
    if (!rows.length) return null;
    const columns = detectColumns(headers, rows);
    const located = rows.reduce((total, row) => total + (coordinates(row, columns) ? 1 : 0), 0);
    return { headerIndex, headers, rows, columns, located, count: rows.length };
  }

  function scoreTable(table) {
    if (!table) return -1;
    const columns = table.columns || {};
    const headerAt = (index) => (index >= 0 ? normalize(table.headers[index] || '') : '');
    const hasName = columns.name >= 0;
    const namedLat = /\b(latitud|latitude|lat|geolat)\b/.test(headerAt(columns.lat));
    const namedLng = /\b(longitud|longitude|lng|lon|long|geolong)\b/.test(headerAt(columns.lng));
    return (hasName ? 100000 : 0)
      + (namedLat && namedLng ? 60000 : 0)
      + (columns.lat >= 0 && columns.lng >= 0 ? 30000 : 0)
      + Math.min(table.located, 400) * 50
      + Math.min(table.count, 400);
  }

  async function spreadsheetTabs() {
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${GOOGLE_SHEET_ID}?fields=sheets.properties(title,index)`;
    const response = await fetch(url, { headers: { Authorization: `Bearer ${googleToken}` } });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || 'No se pudo leer la lista de pestañas.');
    const tabs = (data.sheets || []).map((sheet) => sheet.properties || {}).filter((props) => props.title);
    tabs.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    return tabs;
  }

  function sheetRange(title, range) {
    return title ? `'${String(title).replace(/'/g, "''")}'!${range}` : range;
  }

  async function loadGoogleSheet() {
    try {
      await googleAccessToken({ interactive: true });
      let tabs = [];
      try { tabs = await spreadsheetTabs(); } catch { tabs = []; }
      const candidates = tabs.length ? tabs : [{ title: '' }];
      let best = null; let bestScore = -1;
      for (const tab of candidates) {
        let matrix;
        try {
          const result = await sheetRequest(sheetRange(tab.title, 'A1:AZ'));
          matrix = result.values || [];
        } catch (error) {
          if (candidates.length === 1) throw error;
          continue;
        }
        const table = buildSheetTable(matrix);
        if (!table) continue;
        table.title = tab.title || '';
        const score = scoreTable(table);
        if (score > bestScore) { best = table; bestScore = score; }
      }
      if (!best) throw new Error('La hoja no tiene encabezados y filas de clientes.');
      applySheetData(best.headers, best.rows, 'Google Sheets', best);
      closeSheet();
      toast('Hoja cargada desde Google Sheets');
    } catch (error) { showGoogleError(error, 'No se pudo cargar la hoja'); }
  }

  async function saveSheetFollowups() {
    if (!state.clients.length || state.demo || state.source !== 'Google Sheets' || !googleToken || googleTokenExpires <= Date.now()) return;
    try {
      const result = await sheetRequest(sheetRange(state.sheetTitle, 'A1:AZ'));
      const values = result.values || [];
      const headerIndex = findHeaderRowIndex(values);
      if (headerIndex < 0) throw new Error('No se encontró la fila de encabezados.');
      const headerRow = values[headerIndex] || [];
      const width = values.reduce((max, row) => Math.max(max, Array.isArray(row) ? row.length : 0), headerRow.length);
      const headers = Array.from({ length: Math.max(width, UNIT_PRICE_INDEX + 1, CURRENT_PRICE_INDEX + 1) }, (_, index) => String(headerRow[index] ?? '').trim());
      assertCurrentPriceColumn(headers);
      const reserved = new Set([UNIT_PRICE_INDEX, CURRENT_PRICE_INDEX, 15, 16]); // N, W, P, Q
      const fields = [['Visitado', (client) => client.visited ? 'Sí' : 'No'], ['Recuperado', (client) => client.recovered ? 'Sí' : 'No'], ['Prioridad manual', (client) => client.priorityPinned ? 'Sí' : 'No'], ['Pendientes', (client) => client.pending ?? ''], ['Cantidad a vender diciembre', (client) => client.saleQuantity ?? '']];
      const updates = [];
      fields.forEach(([title, getValue]) => {
        let column = headers.findIndex((header) => normalize(header) === normalize(title));
        if (column < 0) {
          column = headers.length;
          while (reserved.has(column)) column += 1;
          while (headers.length <= column) headers.push('');
          headers[column] = title;
        }
        updates.push({ range: sheetRange(state.sheetTitle, `${sheetColumn(column)}${headerIndex + 1}`), values: [[title]] });
        state.clients.forEach((client) => { if (client.sheetRow) updates.push({ range: sheetRange(state.sheetTitle, `${sheetColumn(column)}${client.sheetRow}`), values: [[getValue(client)]] }); });
      });
      // Precio actual de diciembre → columna W (separado del P.U. en N).
      if (!headers[CURRENT_PRICE_INDEX]) {
        headers[CURRENT_PRICE_INDEX] = 'Precio actual diciembre';
        updates.push({ range: sheetRange(state.sheetTitle, `${sheetColumn(CURRENT_PRICE_INDEX)}${headerIndex + 1}`), values: [['Precio actual diciembre']] });
      }
      const priced = state.clients.filter((client) => client.sheetRow && client.currentPriceDirty);
      priced.forEach((client) => {
        const number = sheetNumber(client.currentPrice);
        updates.push({ range: sheetRange(state.sheetTitle, `${sheetColumn(CURRENT_PRICE_INDEX)}${client.sheetRow}`), values: [[number]] });
      });
      await sheetRequest('values:batchUpdate', { method: 'POST', body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data: updates }) });
      priced.forEach((client) => { client.currentPriceDirty = false; });
      toast('Seguimiento guardado en Google Sheets');
    } catch (error) { showGoogleError(error, 'No se guardó en la hoja', false); }
  }

  function showCloudSettings() {
    const canAdd = state.source === 'Google Sheets' && !state.demo;
    openSheet(`<h2>Google Sheets</h2><p class="sheet-sub">Elige tu cuenta en la ventana segura de Google y acepta el permiso para cargar y guardar el seguimiento. La app nunca recibe ni guarda tu contraseña.</p><p class="sheet-note">Hoja configurada: <a href="https://docs.google.com/spreadsheets/d/${GOOGLE_SHEET_ID}/edit" target="_blank" rel="noopener noreferrer">Abrir Google Sheet</a>. Compártela solo con tu cuenta: si otra cuenta intenta entrar, Google le negará el acceso.</p><div class="sheet-actions"><button class="btn-lg primary" id="googleLoad" type="button">Continuar con Google y cargar hoja</button><button class="btn-lg ghost" id="googleSave" type="button">Guardar seguimiento ahora</button></div>${canAdd ? '<div class="sheet-actions"><button class="btn-lg ghost" id="googleAdd" type="button">+ Agregar cliente</button></div>' : ''}`);
    $('#googleLoad').addEventListener('click', loadGoogleSheet);
    $('#googleSave').addEventListener('click', async () => {
      try { await googleAccessToken({ interactive: true }); await saveSheetFollowups(); }
      catch (error) { showGoogleError(error, 'No se pudo conectar Google'); }
    });
    if (canAdd) $('#googleAdd').addEventListener('click', showAddClientForm);
  }

  function openInputNumberValue(value) {
    const number = parseNumber(value);
    return number === null ? '' : String(number);
  }

  function resolveColumn(headers, preferred, aliases) {
    const exact = headers.findIndex((header) => normalize(header) === normalize(preferred));
    if (exact >= 0) return exact;
    return findHeader(headers, aliases);
  }

  function clientRowValue(client, key) {
    const map = {
      name: client.name,
      dni: sheetText(client.dni ?? ''),
      ruc: sheetText(client.ruc ?? ''),
      address: client.address ?? '',
      lastPurchase: client.lastPurchase ?? '',
      locality: client.locality ?? '',
      zone: client.zone,
      status: client.status ?? '',
      packages: client.packages ?? '',
      unitPrice: sheetNumber(client.unitPrice),
      sep: client.sep ?? '',
      oct: client.oct ?? '',
      nov: client.nov ?? '',
      lat: client.coords?.lat ?? '',
      lng: client.coords?.lng ?? '',
      visited: client.visited ? 'Sí' : 'No',
      recovered: client.recovered ? 'Sí' : 'No',
      priorityPinned: client.priorityPinned ? 'Sí' : 'No',
      pending: client.pending ?? '',
      saleQuantity: client.saleQuantity ?? '',
      currentPrice: client.currentPrice ?? ''
    };
    return map[key] ?? '';
  }

  async function addClientToSheet(form) {
    if (state.source !== 'Google Sheets' || state.demo) throw new Error('Conecta la hoja de Google antes de agregar clientes.');
    const read = (name) => String(form.elements[name]?.value ?? '').trim();
    const name = read('name');
    if (!name) throw new Error('Escribe el nombre del cliente.');
    const existing = state.clients.find((client) => normalize(client.name) === normalize(name));
    if (existing && !window.confirm(`Ya existe "${existing.name}" en la lista. ¿Quieres agregarlo de todos modos?`)) return;
    const parseOptional = (name) => { const value = read(name); return value === '' ? '' : parseNumber(value); };
    const lat = parseOptional('lat');
    const lng = parseOptional('lng');
    if ((lat === '' ) !== (lng === '')) throw new Error('Si agregas coordenadas, indica latitud y longitud.');
    if (lat !== '' && (lat < -90 || lat > 90)) throw new Error('La latitud debe estar entre -90 y 90.');
    if (lng !== '' && (lng < -180 || lng > 180)) throw new Error('La longitud debe estar entre -180 y 180.');

    await googleAccessToken({ interactive: true });
    const result = await sheetRequest(sheetRange(state.sheetTitle, 'A1:AZ'));
    const values = result.values || [];
    const headerIndex = findHeaderRowIndex(values);
    if (headerIndex < 0) throw new Error('No se encontró la fila de encabezados en la hoja.');
    const maxCols = values.reduce((max, row) => Math.max(max, row.length), values[headerIndex].length);
    const headerRow = values[headerIndex];
    const headers = Array.from({ length: maxCols }, (_, index) => String(headerRow[index] || '').trim());
    const sampleRows = values.slice(headerIndex + 1);
    const columns = detectColumns(headers, sampleRows);
    const recoveryAliases = { visited: ['Visitado'], recovered: ['Recuperado'], priorityPinned: ['Prioridad manual'], pending: ['Pendientes'], saleQuantity: ['Cantidad a vender diciembre'], currentPrice: ['Precio actual diciembre'] };
    Object.entries(recoveryAliases).forEach(([key, aliases]) => { columns[key] = resolveColumn(headers, aliases[0], aliases); });

    const preferred = { name: 'Cliente', dni: 'DNI', ruc: 'RUC', address: 'Dirección', lastPurchase: 'Último mes de compra', locality: 'Localidad', zone: 'Zona', status: 'Estado', packages: 'Paquetes', unitPrice: 'P.U.', sep: 'Septiembre', oct: 'Octubre', nov: 'Noviembre', lat: 'Latitud', lng: 'Longitud', visited: 'Visitado', recovered: 'Recuperado', priorityPinned: 'Prioridad manual', pending: 'Pendientes', saleQuantity: 'Cantidad a vender diciembre', currentPrice: 'Precio actual diciembre' };
    const updates = [];
    const ensureColumn = (key, aliases) => {
      if (key === 'unitPrice') { columns.unitPrice = UNIT_PRICE_INDEX; return UNIT_PRICE_INDEX; }
      if (key === 'currentPrice') {
        assertCurrentPriceColumn(headers);
        columns.currentPrice = CURRENT_PRICE_INDEX;
        if (!String(headers[CURRENT_PRICE_INDEX] ?? '').trim()) {
          while (headers.length <= CURRENT_PRICE_INDEX) headers.push('');
          headers[CURRENT_PRICE_INDEX] = preferred.currentPrice;
          updates.push({ range: sheetRange(state.sheetTitle, `${sheetColumn(CURRENT_PRICE_INDEX)}${headerIndex + 1}`), values: [[preferred.currentPrice]] });
        }
        return CURRENT_PRICE_INDEX;
      }
      let index = columns[key];
      if (index === undefined || index < 0) index = resolveColumn(headers, preferred[key], aliases || [preferred[key]]);
      if (index < 0) {
        index = headers.length;
        while (index === UNIT_PRICE_INDEX || index === CURRENT_PRICE_INDEX || index === 15 || index === 16) index += 1;
        while (headers.length < index) headers.push('');
        headers.push(preferred[key]);
        updates.push({ range: sheetRange(state.sheetTitle, `${sheetColumn(index)}${headerIndex + 1}`), values: [[preferred[key]]] });
      }
      columns[key] = index;
      return index;
    };
    // Ensure core columns exist (keep existing mapping where found).
    ensureColumn('name', ['cliente', 'nombre cliente', 'nombre']);
    ensureColumn('dni', ['dni', 'documento']);
    ensureColumn('ruc', ['ruc']);
    ensureColumn('address', ['direccion', 'domicilio']);
    ensureColumn('lastPurchase', ['ultimo mes de compra', 'ultima compra']);
    ensureColumn('locality', ['localidad', 'distrito']);
    ensureColumn('zone', ['zona', 'barrio', 'sector', 'ubicacion']);
    ensureColumn('status', ['estado', 'estatus']);
    ensureColumn('packages', ['paquetes', 'cantidad paquetes', 'total paquetes']);
    ensureColumn('unitPrice', ['p u', 'precio unitario']);
    ensureColumn('sep', ['septiembre', 'sep']);
    ensureColumn('oct', ['octubre', 'oct']);
    ensureColumn('nov', ['noviembre', 'nov']);
    // optional / followup columns
    ensureColumn('visited', ['visitado']);
    ensureColumn('recovered', ['recuperado']);
    ensureColumn('priorityPinned', ['prioridad manual']);
    ensureColumn('pending', ['pendientes']);
    ensureColumn('saleQuantity', ['cantidad a vender diciembre']);
    ensureColumn('currentPrice', ['precio actual diciembre', 'precio actual de diciembre']);
    if (read('lat') !== '' || read('lng') !== '') { ensureColumn('lat', ['latitud', 'lat']); ensureColumn('lng', ['longitud', 'lng', 'lon']); }

    const newClient = {
      name,
      dni: read('dni'),
      ruc: read('ruc'),
      address: read('address'),
      lastPurchase: read('lastPurchase'),
      locality: read('locality'),
      zone: read('zone'),
      status: read('status'),
      packages: parseOptional('packages'),
      unitPrice: parseOptional('unitPrice'),
      sep: parseOptional('sep'),
      oct: parseOptional('oct'),
      nov: parseOptional('nov'),
      coords: (lat !== '' && lng !== '') ? { lat, lng } : null,
      visited: form.elements.visited?.checked || false,
      recovered: form.elements.recovered?.checked || false,
      priorityPinned: form.elements.priorityPinned?.checked || false,
      pending: read('pending'),
      saleQuantity: parseOptional('saleQuantity'),
      currentPrice: parseOptional('currentPrice')
    };
    newClient.unitPrice = unitPriceForSheet(newClient.unitPrice);

    const row = Array(Math.max(headers.length, UNIT_PRICE_INDEX + 1, CURRENT_PRICE_INDEX + 1)).fill('');
    Object.keys(preferred).forEach((key) => {
      const index = columns[key];
      if (index >= 0 && index < row.length) row[index] = clientRowValue(newClient, key);
    });

    // Persist any newly created header cells first.
    if (updates.length) await sheetRequest('values:batchUpdate', { method: 'POST', body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data: updates }) });
    await sheetRequest(sheetRange(state.sheetTitle, 'A1:AZ'), { method: 'POST', append: true, valueInputOption: 'USER_ENTERED', insertDataOption: 'INSERT_ROWS', body: JSON.stringify({ values: [row] }) });
    toast('Cliente agregado a la hoja');
    await loadGoogleSheet();
  }

  function selectOptions(values, current) {
    const list = values.slice();
    if (current && !list.some((option) => normalize(option) === normalize(current))) list.push(current);
    return ['<option value="">—</option>']
      .concat(list.map((option) => `<option value="${escapeHTML(option)}"${normalize(option) === normalize(current) ? ' selected' : ''}>${escapeHTML(option)}</option>`))
      .join('');
  }

  const LOCALITY_BASE = [
    'Callería', 'Yarinacocha', 'Manantay', 'Campoverde',
    'Yuyapichis', 'Puerto Inca', 'Neshuya', 'Curimaná',
    'San Alejandro', 'Codo del Pozuzo', 'Pillco Marca', 'Contamana',
    'Varios'
  ];

  function localityOptions(current) {
    const fromSheet = (state.clients || [])
      .map((client) => String(client.locality || '').trim())
      .filter(Boolean);
    const seen = new Set();
    const list = [];
    LOCALITY_BASE.concat(fromSheet).forEach((value) => {
      const key = normalize(value);
      if (!key || seen.has(key)) return;
      seen.add(key);
      list.push(value);
    });
    list.sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
    return selectOptions(list, current);
  }
  function statusOptions(current) { return selectOptions(['Activo', 'Inactivo'], current); }
  function formValue(value) { return value === true ? 'Sí' : value === false ? 'No' : (value ?? ''); }
  function sheetText(value) { return /^0\d+$/.test(String(value ?? '')) ? `'${value}` : value; }

  async function updateClientInSheet(client, form) {
    if (state.source !== 'Google Sheets' || state.demo) throw new Error('Conecta la hoja de Google antes de editar clientes.');
    if (!client.sheetRow) throw new Error('No se pudo ubicar la fila de este cliente. Vuelve a cargar la hoja.');
    const read = (name) => String(form.elements[name]?.value ?? '').trim();
    const name = read('name');
    if (!name) throw new Error('Escribe el nombre del cliente.');
    const duplicate = state.clients.find((item) => item.id !== client.id && normalize(item.name) === normalize(name));
    if (duplicate && !window.confirm(`Ya existe "${duplicate.name}" en la lista. ¿Quieres guardar de todos modos?`)) return;
    const latText = read('lat');
    const lngText = read('lng');
    const lat = latText === '' ? '' : parseNumber(latText);
    const lng = lngText === '' ? '' : parseNumber(lngText);
    if ((latText === '') !== (lngText === '')) throw new Error('Si agregas coordenadas, indica latitud y longitud.');
    if (lat !== '' && (lat === null || lat < -90 || lat > 90)) throw new Error('La latitud debe estar entre -90 y 90.');
    if (lng !== '' && (lng === null || lng < -180 || lng > 180)) throw new Error('La longitud debe estar entre -180 y 180.');

    await googleAccessToken({ interactive: true });
    const result = await sheetRequest(sheetRange(state.sheetTitle, 'A1:AZ'));
    const values = result.values || [];
    const headerIndex = findHeaderRowIndex(values);
    if (headerIndex < 0) throw new Error('No se encontró la fila de encabezados en la hoja.');
    const maxCols = values.reduce((max, row) => Math.max(max, row.length), values[headerIndex].length);
    const headerRow = values[headerIndex];
    const headers = Array.from({ length: maxCols }, (_, index) => String(headerRow[index] || '').trim());
    const columns = detectColumns(headers, values.slice(headerIndex + 1));
    const preferred = { name: 'Cliente', dni: 'DNI', ruc: 'RUC', address: 'Dirección', lastPurchase: 'Último mes de compra', locality: 'Localidad', zone: 'Zona', status: 'Estado', packages: 'Paquetes', unitPrice: 'P.U.', sep: 'Septiembre', oct: 'Octubre', nov: 'Noviembre', lat: 'Latitud', lng: 'Longitud', visited: 'Visitado', recovered: 'Recuperado', priorityPinned: 'Prioridad manual', pending: 'Pendientes', saleQuantity: 'Cantidad a vender diciembre', currentPrice: 'Precio actual diciembre' };
    const updates = [];
    const rowIndex = client.sheetRow - 1;
    const currentRow = Array.isArray(values[rowIndex]) ? values[rowIndex] : [];
    const rowName = columns.name >= 0 ? String(currentRow[columns.name] ?? '').trim() : '';
    if (rowName && normalize(rowName) !== normalize(client.name)) throw new Error('La fila de este cliente cambió en la hoja. Vuelve a cargarla antes de editar.');
    const ensureColumn = (key, aliases) => {
      if (key === 'unitPrice') { columns.unitPrice = UNIT_PRICE_INDEX; return UNIT_PRICE_INDEX; }
      if (key === 'currentPrice') {
        assertCurrentPriceColumn(headers);
        columns.currentPrice = CURRENT_PRICE_INDEX;
        if (!String(headers[CURRENT_PRICE_INDEX] ?? '').trim()) {
          while (headers.length <= CURRENT_PRICE_INDEX) headers.push('');
          headers[CURRENT_PRICE_INDEX] = preferred.currentPrice;
          updates.push({ range: sheetRange(state.sheetTitle, `${sheetColumn(CURRENT_PRICE_INDEX)}${headerIndex + 1}`), values: [[preferred.currentPrice]] });
        }
        return CURRENT_PRICE_INDEX;
      }
      let index = columns[key];
      if (index === undefined || index < 0) index = resolveColumn(headers, preferred[key], aliases || [preferred[key]]);
      if (index < 0) {
        index = headers.length;
        while (index === UNIT_PRICE_INDEX || index === CURRENT_PRICE_INDEX || index === 15 || index === 16) index += 1;
        while (headers.length < index) headers.push('');
        headers.push(preferred[key]);
        updates.push({ range: sheetRange(state.sheetTitle, `${sheetColumn(index)}${headerIndex + 1}`), values: [[preferred[key]]] });
      }
      columns[key] = index;
      return index;
    };
    const cellValues = {
      name,
      dni: read('dni'),
      ruc: read('ruc'),
      address: read('address'),
      lastPurchase: read('lastPurchase'),
      locality: read('locality'),
      zone: read('zone'),
      status: read('status'),
      packages: read('packages'),
      unitPrice: read('unitPrice'),
      sep: read('sep'),
      oct: read('oct'),
      nov: read('nov'),
      lat: lat === '' ? '' : lat,
      lng: lng === '' ? '' : lng,
      visited: form.elements.visited?.checked ? 'Sí' : 'No',
      recovered: form.elements.recovered?.checked ? 'Sí' : 'No',
      priorityPinned: form.elements.priorityPinned?.checked ? 'Sí' : 'No',
      pending: read('pending'),
      saleQuantity: read('saleQuantity'),
      currentPrice: read('currentPrice')
    };
    // P.U. always goes to N. Precio actual diciembre always goes to W.
    cellValues.unitPrice = unitPriceForSheet(cellValues.unitPrice);
    Object.keys(preferred).forEach((key) => {
      const index = ensureColumn(key, [preferred[key]]);
      const nextValue = cellValues[key] ?? '';
      const currentValue = currentRow[index] ?? '';
      if (String(currentValue).trim() !== String(nextValue).trim()) {
        updates.push({ range: sheetRange(state.sheetTitle, `${sheetColumn(index)}${client.sheetRow}`), values: [[nextValue]] });
      }
    });
    if (updates.length) await sheetRequest('values:batchUpdate', { method: 'POST', body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data: updates }) });

    client.name = name;
    client.dni = cellValues.dni;
    client.ruc = cellValues.ruc;
    client.address = cellValues.address;
    client.lastPurchase = cellValues.lastPurchase;
    client.locality = cellValues.locality;
    client.zone = cellValues.zone;
    client.status = cellValues.status;
    client.packages = parseNumber(cellValues.packages);
    client.unitPrice = parseNumber(cellValues.unitPrice);
    client.sep = monthValue(cellValues.sep);
    client.oct = monthValue(cellValues.oct);
    client.nov = monthValue(cellValues.nov);
    client.coords = (lat !== '' && lng !== '') ? { lat, lng } : null;
    client.visited = Boolean(form.elements.visited?.checked);
    client.recovered = Boolean(form.elements.recovered?.checked);
    client.priorityPinned = Boolean(form.elements.priorityPinned?.checked);
    client.pending = cellValues.pending;
    client.saleQuantity = cellValues.saleQuantity === '' ? '' : parseNumber(cellValues.saleQuantity);
    client.currentPrice = cellValues.currentPrice === '' ? '' : parseNumber(cellValues.currentPrice);
    client.central = isCentral(client.zone);
    client.missing = !client.name || !client.zone || client.packages === null;
    classify(state.clients);
    closeSheet();
    render();
    toast('Cliente actualizado en la hoja');
  }

  function showEditClientForm(id) {
    const client = state.clients.find((item) => item.id === id);
    if (!client) return;
    if (state.source !== 'Google Sheets' || state.demo || !client.sheetRow) {
      openSheet(`<h2>Editar cliente</h2><p class="sheet-sub">Para editar un cliente, primero conecta y carga tu hoja de Google. Los cambios se guardan en la fila de ese cliente.</p><div class="sheet-actions"><button class="btn-lg primary" id="editNeedLoad" type="button">Conectar y cargar hoja</button><button class="btn-lg ghost" id="editClose" type="button">Cerrar</button></div>`);
      $('#editNeedLoad').addEventListener('click', loadGoogleSheet);
      $('#editClose').addEventListener('click', closeSheet);
      return;
    }
    openSheet(`<h2>Editar cliente</h2><p class="sheet-sub">Corrige los datos de este cliente. Se actualizará su fila en la hoja; el nombre es obligatorio.</p>
      <form id="editClientForm" class="add-form">
        <div class="field"><label for="editName">Nombre <span class="req">*</span></label><input id="editName" name="name" required maxlength="120" value="${escapeHTML(client.name)}"></div>
        <div class="form-grid">
          <div class="field"><label for="editDni">DNI</label><input id="editDni" name="dni" maxlength="20" inputmode="numeric" value="${escapeHTML(client.dni)}"></div>
          <div class="field"><label for="editRuc">RUC</label><input id="editRuc" name="ruc" maxlength="20" inputmode="numeric" value="${escapeHTML(client.ruc)}"></div>
        </div>
        <div class="field"><label for="editAddress">Dirección</label><input id="editAddress" name="address" maxlength="200" value="${escapeHTML(client.address)}"></div>
        <div class="form-grid">
          <div class="field"><label for="editLastPurchase">Último mes de compra</label><input id="editLastPurchase" name="lastPurchase" maxlength="60" value="${escapeHTML(client.lastPurchase)}"></div>
          <div class="field"><label for="editLocality">Localidad</label><select id="editLocality" name="locality">${localityOptions(client.locality)}</select></div>
          <div class="field"><label for="editZone">Zona / barrio</label><input id="editZone" name="zone" maxlength="120" value="${escapeHTML(client.zone)}"></div>
          <div class="field"><label for="editStatus">Estado</label><select id="editStatus" name="status">${statusOptions(client.status)}</select></div>
        </div>
        <div class="form-grid">
          <div class="field"><label for="editPackages">Paquetes</label><input id="editPackages" name="packages" type="number" min="0" step="any" value="${escapeHTML(client.packages ?? '')}"></div>
          <div class="field"><label for="editUnitPrice">P.U. manual (si no hay montos)</label><input id="editUnitPrice" name="unitPrice" type="number" min="0" step="any" value="${escapeHTML(client.unitPrice ?? '')}"></div>
          <div class="field"><label for="editSep">Monto de septiembre</label><input id="editSep" name="sep" inputmode="decimal" value="${escapeHTML(formValue(client.sep))}"></div>
          <div class="field"><label for="editOct">Monto de octubre</label><input id="editOct" name="oct" inputmode="decimal" value="${escapeHTML(formValue(client.oct))}"></div>
          <div class="field"><label for="editNov">Monto de noviembre</label><input id="editNov" name="nov" inputmode="decimal" value="${escapeHTML(formValue(client.nov))}"></div>
          <div class="field"><label for="editSaleQty">Cantidad a vender dic.</label><input id="editSaleQty" name="saleQuantity" type="number" min="0" step="any" value="${escapeHTML(client.saleQuantity ?? '')}"></div>
          <div class="field"><label for="editCurrentPrice">Precio actual dic. (col. W)</label><input id="editCurrentPrice" name="currentPrice" type="number" min="0" step="any" value="${escapeHTML(client.currentPrice ?? '')}"></div>
          <div class="field"><label for="editLat">Latitud</label><input id="editLat" name="lat" type="number" step="any" value="${escapeHTML(client.coords?.lat ?? '')}"></div>
          <div class="field"><label for="editLng">Longitud</label><input id="editLng" name="lng" type="number" step="any" value="${escapeHTML(client.coords?.lng ?? '')}"></div>
        </div>
        <div class="field"><label for="editPending">Pendientes</label><textarea id="editPending" name="pending" rows="2">${escapeHTML(client.pending ?? '')}</textarea></div>
        <div class="add-checks">
          <label class="visit-check"><input type="checkbox" name="visited" ${client.visited ? 'checked' : ''}> Visitado</label>
          <label class="recovered-check"><input type="checkbox" name="recovered" ${client.recovered ? 'checked' : ''}> Recuperado</label>
          <label class="visit-check"><input type="checkbox" name="priorityPinned" ${client.priorityPinned ? 'checked' : ''}> Mantener en prioridad</label>
        </div>
        <p class="sheet-note">Se actualizará la fila ${client.sheetRow} de la hoja. El P.U. que se muestra se calcula solo del último mes con monto (≥270 → 13.50, <270 → 15); el campo de arriba solo se usa cuando no hay montos. El precio de diciembre se guarda en la columna W. Si falta otra columna, la app la crea al final.</p>
        <div class="sheet-actions"><button class="btn-lg primary" id="editClientSubmit" type="submit">Guardar cambios</button><button class="btn-lg ghost" id="editClientCancel" type="button">Cancelar</button></div>
      </form>`);
    $('#editClientCancel').addEventListener('click', closeSheet);
    $('#editClientForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const submit = $('#editClientSubmit');
      submit.disabled = true;
      submit.textContent = 'Guardando…';
      try {
        await updateClientInSheet(client, event.target);
        if (!$('#sheetBackdrop').hidden) { submit.disabled = false; submit.textContent = 'Guardar cambios'; }
      } catch (error) {
        submit.disabled = false;
        submit.textContent = 'Guardar cambios';
        showGoogleError(error, 'No se pudo guardar el cliente');
      }
    });
  }

  function showAddClientForm() {
    if (state.source !== 'Google Sheets' || state.demo) {
      openSheet(`<h2>Agregar cliente</h2><p class="sheet-sub">Primero conecta y carga tu hoja de Google. Así el cliente nuevo se guarda directamente ahí.</p><div class="sheet-actions"><button class="btn-lg primary" id="addNeedLoad" type="button">Conectar y cargar hoja</button><button class="btn-lg ghost" id="googleClose" type="button">Cerrar</button></div>`);
      $('#addNeedLoad').addEventListener('click', loadGoogleSheet);
      $('#googleClose').addEventListener('click', closeSheet);
      return;
    }
    openSheet(`<h2>Agregar cliente</h2><p class="sheet-sub">Se agregará una fila nueva al final de tu Google Sheet. Solo el nombre es obligatorio; lo demás puedes dejarlo vacío.</p>
      <form id="addClientForm" class="add-form">
        <div class="field"><label for="addName">Nombre <span class="req">*</span></label><input id="addName" name="name" required maxlength="120" placeholder="Ej. Abarrotes Lupita"></div>
        <div class="form-grid">
          <div class="field"><label for="addDni">DNI</label><input id="addDni" name="dni" maxlength="20" inputmode="numeric" placeholder="Ej. 12345678"></div>
          <div class="field"><label for="addRuc">RUC</label><input id="addRuc" name="ruc" maxlength="20" inputmode="numeric" placeholder="Ej. 20123456789"></div>
        </div>
        <div class="field"><label for="addAddress">Dirección</label><input id="addAddress" name="address" maxlength="200" placeholder="Ej. Av. Principal 123"></div>
        <div class="form-grid">
          <div class="field"><label for="addLastPurchase">Último mes de compra</label><input id="addLastPurchase" name="lastPurchase" maxlength="60" placeholder="Ej. Noviembre"></div>
          <div class="field"><label for="addLocality">Localidad</label><select id="addLocality" name="locality">${localityOptions('')}</select></div>
          <div class="field"><label for="addZone">Zona / barrio</label><input id="addZone" name="zone" maxlength="120" placeholder="Ej. Centro"></div>
          <div class="field"><label for="addStatus">Estado</label><select id="addStatus" name="status">${statusOptions('')}</select></div>
        </div>
        <div class="form-grid">
          <div class="field"><label for="addPackages">Paquetes</label><input id="addPackages" name="packages" type="number" min="0" step="any" placeholder="0"></div>
          <div class="field"><label for="addUnitPrice">P.U. manual (si no hay montos)</label><input id="addUnitPrice" name="unitPrice" type="number" min="0" step="any" placeholder="0"></div>
          <div class="field"><label for="addSep">Monto de septiembre</label><input id="addSep" name="sep" type="number" min="0" step="any" placeholder="0"></div>
          <div class="field"><label for="addOct">Monto de octubre</label><input id="addOct" name="oct" type="number" min="0" step="any" placeholder="0"></div>
          <div class="field"><label for="addNov">Monto de noviembre</label><input id="addNov" name="nov" type="number" min="0" step="any" placeholder="0"></div>
          <div class="field"><label for="addSaleQty">Cantidad a vender dic.</label><input id="addSaleQty" name="saleQuantity" type="number" min="0" step="any" placeholder="0"></div>
          <div class="field"><label for="addCurrentPrice">Precio actual dic. (col. W)</label><input id="addCurrentPrice" name="currentPrice" type="number" min="0" step="any" placeholder="0"></div>
          <div class="field"><label for="addLat">Latitud (opcional)</label><input id="addLat" name="lat" type="number" step="any" placeholder="19.4326"></div>
          <div class="field"><label for="addLng">Longitud (opcional)</label><input id="addLng" name="lng" type="number" step="any" placeholder="-99.1332"></div>
        </div>
        <div class="geo-row"><button class="btn-lg ghost geo-btn" id="addUseLocation" type="button">Usar mi ubicación actual</button><p class="geo-hint" id="addGeoHint">Toma la ubicación del teléfono y llena latitud/longitud. Solo se guarda cuando pulses “Guardar cliente en la hoja”.</p></div>
        <div class="field"><label for="addPending">Pendientes</label><textarea id="addPending" name="pending" rows="2" placeholder="Anota qué falta o cuándo volver"></textarea></div>
        <div class="add-checks">
          <label class="visit-check"><input type="checkbox" name="visited"> Visitado</label>
          <label class="recovered-check"><input type="checkbox" name="recovered"> Recuperado</label>
          <label class="visit-check"><input type="checkbox" name="priorityPinned"> Mantener en prioridad</label>
        </div>
        <p class="sheet-note">La fila se guardará en la hoja con los encabezados que ya existen. El P.U. que se muestra se calcula solo del último mes con monto (≥270 → 13.50, <270 → 15); el campo de arriba solo se usa cuando no hay montos. El precio de diciembre se guarda en la columna W. Si falta otra columna (por ejemplo, Estado), la app la crea al final.</p>
        <div class="sheet-actions"><button class="btn-lg primary" id="addClientSubmit" type="submit">Guardar cliente en la hoja</button><button class="btn-lg ghost" id="addClientCancel" type="button">Cancelar</button></div>
      </form>`);
    $('#addClientCancel').addEventListener('click', closeSheet);
    $('#addUseLocation').addEventListener('click', () => {
      const hint = $('#addGeoHint');
      const button = $('#addUseLocation');
      if (!navigator.geolocation) { hint.textContent = 'Este navegador no puede dar la ubicación. Escribe latitud y longitud a mano.'; return; }
      button.disabled = true;
      hint.textContent = 'Pidiendo permiso de ubicación…';
      navigator.geolocation.getCurrentPosition((position) => {
        $('#addLat').value = Number(position.coords.latitude.toFixed(6));
        $('#addLng').value = Number(position.coords.longitude.toFixed(6));
        hint.textContent = `Ubicación lista (precisión aprox. ${Math.round(position.coords.accuracy)} m). Revisa y guarda el cliente.`;
        button.disabled = false;
      }, (error) => {
        const reason = error.code === 1 ? 'No diste permiso de ubicación.' : error.code === 2 ? 'No se pudo obtener la ubicación.' : 'Tardó demasiado en obtener la ubicación.';
        hint.textContent = `${reason} Puedes escribir latitud y longitud a mano.`;
        button.disabled = false;
      }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
    });
    $('#addClientForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const submit = $('#addClientSubmit');
      submit.disabled = true;
      submit.textContent = 'Guardando…';
      try {
        await addClientToSheet(event.target);
        if (!$('#sheetBackdrop').hidden) { submit.disabled = false; submit.textContent = 'Guardar cliente en la hoja'; }
      } catch (error) {
        submit.disabled = false;
        submit.textContent = 'Guardar cliente en la hoja';
        showGoogleError(error, 'No se pudo agregar el cliente');
      }
    });
  }

  function describeColumn(headers, index) {
    if (index === undefined || index < 0) return '';
    const header = String(headers[index] ?? '').trim();
    const letter = sheetColumn(index);
    return header && !/^Columna \d+$/.test(header) ? `${header} (${letter})` : `${letter} · Columna ${index + 1}`;
  }

  function applySheetData(headers, rows, source, table = null) {
    const columns = table && table.columns ? table.columns : detectColumns(headers, rows);
    const recoveryAliases = { visited: ['Visitado'], recovered: ['Recuperado'], priorityPinned: ['Prioridad manual'], pending: ['Pendientes'], saleQuantity: ['Cantidad a vender diciembre'] };
    Object.entries(recoveryAliases).forEach(([key, aliases]) => { columns[key] = findHeader(headers, aliases); });
    // currentPrice ya queda fijado a W por detectColumns().
    if (columns.name < 0) columns.name = 0;
    state.clients = rows.map((row, index) => makeClient(row, columns, index)).filter((client) => client.name && !/^Cliente \d+$/.test(client.name));
    state.source = source;
    state.sheetTitle = table?.title || '';
    state.headers = headers;
    const sampleRow = rows.find((row) => Object.keys(row).some((k) => k !== '__sheetRow' && String(row[k] ?? '').trim())) || {};
    const sampleVal = (idx, axis) => {
      if (idx < 0) return '';
      const raw = String(sampleRow[idx] ?? '').trim();
      if (!raw) return '';
      if (!axis) return raw.slice(0, 30);
      const fixed = repairGeoNumber(sampleRow[idx], axis);
      return fixed !== null ? String(fixed).slice(0, 30) : raw.slice(0, 30);
    };
    state.coordInfo = {
      lat: describeColumn(headers, columns.lat),
      lng: describeColumn(headers, columns.lng),
      coord: describeColumn(headers, columns.coord),
      latSample: sampleVal(columns.lat, 'lat'),
      lngSample: sampleVal(columns.lng, 'lng'),
      coordSample: sampleVal(columns.coord),
      detected: state.clients.filter((c) => c.coords).length,
      total: state.clients.length,
      sheetTitle: state.sheetTitle
    };
    state.demo = false;
    state.filter = 'all';
    if (!state.clients.length) { setView('empty'); toast('No se encontraron filas de clientes en la hoja.'); return; }
    classify(state.clients);
    $('#eyebrow').textContent = `Base · ${source}${state.sheetTitle ? ` · ${state.sheetTitle}` : ''}`;
    render();
  }

  function renderStats() {
    const count = {
      priority: state.clients.filter((client) => client.priority).length,
      volume: state.clients.filter((client) => client.volumeFlag).length,
      nov: state.clients.filter((client) => client.followup).length,
      december: state.clients.filter((client) => client.december).length,
      visited: state.clients.filter((client) => client.visited).length,
      recovered: state.clients.filter((client) => client.recovered).length,
      pending: state.clients.filter((client) => client.pending?.trim()).length
    };
    $('#stats').innerHTML = [
      ['priority', count.priority, 'Prioridad', 'Céntricos · >10'],
      ['volume', count.volume, 'Volumen alto', '10 paquetes o más'],
      ['december', count.december, 'Nuevos/Dic.', 'Con plan de diciembre']
    ].map(([key, amount, title, subtitle]) => `<button class="stat ${key} ${state.filter === key ? 'active' : ''}" type="button" data-filter="${key}"><strong>${amount}</strong><span>${title}</span><span>${subtitle}</span></button>`).join('');
  }

  function renderChips() {
    const counts = {
      all: state.clients.length,
      priority: state.clients.filter((client) => client.priority).length,
      volume: state.clients.filter((client) => client.volumeFlag).length,
      nov: state.clients.filter((client) => client.followup).length,
      december: state.clients.filter((client) => client.december).length,
      visited: state.clients.filter((client) => client.visited).length,
      recovered: state.clients.filter((client) => client.recovered).length,
      pending: state.clients.filter((client) => client.pending?.trim()).length
    };
    const labels = [['all', 'Todos'], ['priority', 'Prioridad'], ['volume', '10+ paquetes'], ['nov', 'Noviembre'], ['december', 'Nuevos/Diciembre'], ['visited', 'Visitados'], ['recovered', 'Recuperados'], ['pending', 'Pendientes']];
    $('#chips').innerHTML = labels.map(([key, label]) => `<button class="chip ${state.filter === key ? 'active' : ''}" type="button" role="tab" aria-selected="${state.filter === key}" data-filter="${key}">${label}<span class="count">${counts[key]}</span></button>`).join('');
  }

  function clientCard(client) {
    const initials = client.name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
    const unitPrice = computedUnitPrice(client);
    const unitPriceNote = unitPrice === client.unitPrice ? '' : ' (automático)';
    const tags = [];
    if (client.central) tags.push('<span class="tag blue">Zona céntrica</span>');
    else if (client.zone) tags.push(`<span class="tag gray">${escapeHTML(client.zone)}</span>`);
    if (client.status) tags.push(`<span class="tag ${normalize(client.status).startsWith('inactivo') ? 'gray' : 'green'}">${escapeHTML(client.status)}</span>`);
    if (client.priority) tags.push('<span class="tag coral">Prioridad</span>');
    if (hasPurchase(client.sep) || hasPurchase(client.oct)) tags.push(`<span class="tag gray">Compró en ${[hasPurchase(client.sep) ? 'sep.' : '', hasPurchase(client.oct) ? 'oct.' : ''].filter(Boolean).join(' y ')}</span>`);
    else tags.push('<span class="tag coral">Sin compra sep–oct</span>');
    if (client.nov) tags.push('<span class="tag teal">Seguimiento · noviembre</span>');
    if (client.december) tags.push('<span class="tag green">Nuevo/Diciembre</span>');
    if (client.missing) tags.push('<span class="tag amber">Revisar datos</span>');
    const addressQuery = [client.address, client.zone, client.locality].filter(Boolean).join(', ');
    const mapHref = client.coords
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${client.coords.lat},${client.coords.lng}`)}`
      : (client.mapsUrl || (addressQuery ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addressQuery)}` : ''));
    const mapLabel = client.coords || client.mapsUrl ? 'Abrir en Maps' : (addressQuery ? 'Buscar en Maps' : 'Sin dirección');
    const searchable = normalize(`${client.name} ${client.zone} ${client.address} ${client.locality} ${client.dni} ${client.ruc}`);
    return `<article class="client-card ${client.priority ? 'is-priority' : ''} ${client.nov ? 'is-nov' : ''} ${client.december ? 'is-december' : ''}" data-search="${escapeHTML(searchable)}">
      <div class="card-head"><div class="avatar" aria-hidden="true">${escapeHTML(initials || '?')}</div><div class="card-title"><h3>${escapeHTML(client.name)}</h3><p>${escapeHTML([client.zone, client.locality].filter(Boolean).join(' · ') || 'Zona no indicada')}</p></div><div class="pkg"><strong>${displayValue(client.packages)}</strong><span>paquetes</span></div></div>
      <div class="tags">${tags.join('')}</div>
      <div class="monthly-values"><div><span>Septiembre</span><strong>${displayMonthOrPackages(client, 'sep')}</strong></div><div><span>Octubre</span><strong>${displayMonthOrPackages(client, 'oct')}</strong></div><div><span>Noviembre</span><strong>${displayMonthOrPackages(client, 'nov')}</strong></div><div><span>P.U.${unitPriceNote}</span><strong>${displayValue(unitPrice)}</strong></div></div>
      <div class="recovery-panel">
        <label class="visit-check"><input type="checkbox" data-visited="${escapeHTML(client.id)}" ${client.visited ? 'checked' : ''}> Visitado</label>
        <label class="recovered-check"><input type="checkbox" data-recovered="${escapeHTML(client.id)}" ${client.recovered ? 'checked' : ''}> Recuperado</label>
        <label class="visit-check"><input type="checkbox" data-priority="${escapeHTML(client.id)}" ${client.priorityPinned ? 'checked' : ''}> Mantener en prioridad</label>
        <label class="pending-field">Pendientes<textarea data-pending="${escapeHTML(client.id)}" rows="2" placeholder="Anota qué falta o cuándo volver">${escapeHTML(client.pending ?? '')}</textarea></label>
        <label>Cantidad a vender en diciembre<input type="number" min="0" step="any" data-sale-quantity="${escapeHTML(client.id)}" value="${escapeHTML(client.saleQuantity ?? '')}" placeholder="Cantidad"></label>
        <label>Precio actual de diciembre (W)<input type="number" min="0" step="any" data-current-price="${escapeHTML(client.id)}" value="${escapeHTML(client.currentPrice ?? '')}" placeholder="Precio"></label>
      </div>
      <div class="card-actions"><a class="btn primary ${mapHref ? '' : 'disabled'}" ${mapHref ? `href="${mapHref}" target="_blank" rel="noopener noreferrer"` : 'aria-disabled="true" tabindex="-1"'}>${MAP_ICON}<span>${mapLabel}</span></a><button class="btn edit" type="button" data-edit="${escapeHTML(client.id)}">${EDIT_ICON}<span>Editar</span></button><button class="btn copy" type="button" data-copy="${escapeHTML(mapHref)}" ${mapHref ? '' : 'disabled'} aria-label="Copiar enlace de Google Maps" title="Copiar enlace">${COPY_ICON}</button></div>
    </article>`;
  }

  function render() {
    renderStats();
    renderChips();
    const query = normalize(state.query);
    let list = state.clients.filter((client) => {
      const matchesFilter = state.filter === 'all'
        || (state.filter === 'priority' ? client.priority
        : state.filter === 'volume' ? client.volumeFlag
        : state.filter === 'nov' ? client.followup
        : state.filter === 'december' ? client.december
        : state.filter === 'visited' ? client.visited
        : state.filter === 'recovered' ? client.recovered
        : Boolean(client.pending?.trim()));
      return matchesFilter && (!query || normalize(`${client.name} ${client.zone} ${client.address} ${client.locality} ${client.dni} ${client.ruc}`).includes(query));
    });
    list.sort((a, b) => {
      if (state.sort === 'packages') return (b.packages ?? -1) - (a.packages ?? -1);
      if (state.sort === 'name') return a.name.localeCompare(b.name, 'es');
      return Number(b.priority) - Number(a.priority) || Number(b.december) - Number(a.december) || Number(b.followup) - Number(a.followup) || (b.packages ?? -1) - (a.packages ?? -1);
    });
    $('#resultCount').textContent = `${list.length} ${list.length === 1 ? 'cliente' : 'clientes'}`;
    const showMap = state.view === 'map';
    $('#clientList').hidden = showMap;
    $('#clientMap').hidden = !showMap;
    $('#viewToggle').textContent = showMap ? 'Lista' : 'Mapa';
    $('#viewToggle').setAttribute('aria-pressed', String(showMap));
    $('#clientList').innerHTML = list.map(clientCard).join('');
    const mapMissing = $('#mapMissing');
    if (mapMissing && !showMap) { mapMissing.hidden = true; mapMissing.innerHTML = ''; }
    if (showMap) renderMap(list);
    $('#filterEmpty').hidden = list.length > 0;
    $('#notice').innerHTML = state.clients.some((client) => client.missing) ? '<div class="notice"><span aria-hidden="true">ⓘ</span><p>Algunas filas tienen datos incompletos o columnas de meses sin asignar. Revisa las etiquetas “Revisar datos”.</p></div>' : '';
    setView('data');
  }

  function renderMap(clients) {
    const mapElement = $('#clientMap');
    const canvas = $('#mapCanvas');
    const message = $('#mapMessage');
    const located = clients.filter((client) => client.coords);
    const missing = clients.filter((client) => !client.coords);
    if (!window.L) {
      canvas.hidden = true;
      message.hidden = false;
      message.textContent = 'No se pudo cargar el mapa. Revisa tu conexión.';
      return;
    }
    canvas.hidden = false;
    message.hidden = located.length > 0;
    if (!located.length) {
      const total = clients.length;
      const info = state.coordInfo || {};
      const detected = [
        info.lat ? `Latitud = “${info.lat}”${info.latSample ? ` (ej. ${info.latSample})` : ''}` : 'Latitud = (no encontrada)',
        info.lng ? `Longitud = “${info.lng}”${info.lngSample ? ` (ej. ${info.lngSample})` : ''}` : 'Longitud = (no encontrada)',
        info.coord ? `Coordenadas/link = “${info.coord}”${info.coordSample ? ` (ej. ${info.coordSample})` : ''}` : ''
      ].filter(Boolean).join(' · ');
      const global = (info.total && info.detected !== undefined) ? ` En toda la base: ${info.detected} de ${info.total} con coordenadas.` : '';
      message.textContent = total
        ? `Ninguno de los ${total} clientes de esta selección tiene coordenadas válidas.${global} ${detected ? `Columnas detectadas: ${detected}. ` : ''}Revisa que existan columnas "Latitud" y "Longitud" (o una "Coordenadas"/link de Google Maps) con valores como 19.4326, -99.1332.`
        : 'Esta selección no tiene clientes.';
    }
    // Clients without coordinates: offer a direct Google Maps search by address.
    const missingBox = $('#mapMissing');
    if (missingBox) {
      if (missing.length) {
        missingBox.hidden = false;
        missingBox.innerHTML = `<p class="map-missing-title">${missing.length} ${missing.length === 1 ? 'cliente' : 'clientes'} sin coordenadas · toca uno para abrirlo en Google Maps</p><div class="map-missing-list">${missing.map((client) => {
          const query = [client.address, client.zone, client.locality].filter(Boolean).join(', ');
          const href = client.mapsUrl || (query ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}` : '');
          const detail = client.address || client.zone || 'Sin dirección';
          return `<a class="map-missing-item" ${href ? `href="${href}" target="_blank" rel="noopener noreferrer"` : 'aria-disabled="true"'}>${escapeHTML(client.name)}<span>${escapeHTML(detail)}</span></a>`;
        }).join('')}</div>`;
      } else { missingBox.hidden = true; missingBox.innerHTML = ''; }
    }
    if (!leafletMap) {
      leafletMap = L.map(canvas, { zoomControl: false, scrollWheelZoom: false }).setView([20, -99], 5);
      L.control.zoom({ position: 'bottomright' }).addTo(leafletMap);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(leafletMap);
      leafletLayer = L.layerGroup().addTo(leafletMap);
    }
    leafletLayer.clearLayers();
    if (!located.length) return;
    const bounds = [];
    located.forEach((client) => {
      const point = [client.coords.lat, client.coords.lng];
      bounds.push(point);
      const href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${client.coords.lat},${client.coords.lng}`)}`;
      L.marker(point).bindPopup(`<strong>${escapeHTML(client.name)}</strong><br>${escapeHTML(client.zone || 'Zona no indicada')}<br><a href="${href}" target="_blank" rel="noopener noreferrer">Abrir en Google Maps</a>`).addTo(leafletLayer);
    });
    mapElement.dataset.count = String(located.length);
    if (bounds.length === 1) leafletMap.setView(bounds[0], 14);
    else leafletMap.fitBounds(bounds, { padding: [24, 24], maxZoom: 15 });
    requestAnimationFrame(() => leafletMap.invalidateSize());
  }

  function selectFilter(filter) {
    state.filter = filter;
    render();
  }

  function showMenu() {
    const canAdd = state.source === 'Google Sheets' && !state.demo;
    openSheet(`<h2>Opciones</h2><p class="sheet-sub">Base: ${escapeHTML(state.source || 'sin cargar')}</p><div class="menu-list"><button class="menu-item" type="button" id="menuCloud"><span class="mi-icon">☁</span><span class="mi-text">Conectar Google Sheets<small>Cargar y guardar el seguimiento en la hoja</small></span><span class="mi-arrow">›</span></button><button class="menu-item" type="button" id="menuAdd" ${canAdd ? '' : 'disabled'}><span class="mi-icon">+</span><span class="mi-text">Agregar cliente<small>${canAdd ? 'Guardar una fila nueva en la hoja' : 'Conecta y carga la hoja primero'}</small></span><span class="mi-arrow">›</span></button><button class="menu-item" type="button" id="menuMethod"><span class="mi-icon">◎</span><span class="mi-text">Cómo se clasifica<small>Consulta las reglas de prioridad y seguimiento</small></span><span class="mi-arrow">›</span></button><button class="menu-item" type="button" id="menuClear"><span class="mi-icon">↺</span><span class="mi-text">Limpiar base<small>Volver a la pantalla de conexión</small></span><span class="mi-arrow">›</span></button></div>`);
    $('#menuCloud').addEventListener('click', showCloudSettings);
    $('#menuAdd').addEventListener('click', () => { if (canAdd) showAddClientForm(); });
    $('#menuMethod').addEventListener('click', showMethod);
    $('#menuClear').addEventListener('click', () => { state.clients = []; state.source = ''; state.sheetTitle = ''; state.filter = 'all'; $('#eyebrow').textContent = 'Cartera · Giga'; closeSheet(); setView('empty'); });
  }

  function showMethod() {
    openSheet(`<h2>Reglas de clasificación</h2><p class="sheet-sub">La prioridad y el seguimiento se muestran con colores distintos para facilitar la revisión.</p><div class="rule"><span class="rule-num">1</span><div><h3>Prioridad · coral</h3><p>Zona identificada como céntrica, más de 10 paquetes y sin compra registrada en septiembre ni octubre. También puedes fijar a un cliente con el check.</p></div></div><div class="rule"><span class="rule-num teal">2</span><div><h3>Seguimiento · verde</h3><p>Clientes con compra en noviembre, sin importar si también son prioridad.</p></div></div><div class="rule"><span class="rule-num amber">3</span><div><h3>Nuevos/Diciembre</h3><p>Clientes con “Cantidad a vender en diciembre” o “Precio actual de diciembre” capturado. Sirve para ver el plan de venta de diciembre.</p></div></div><div class="rule"><span class="rule-num amber">4</span><div><h3>Datos incompletos</h3><p>10 paquetes o más. Los meses vacíos no confirman que no hubo compras. Si a tu hoja le falta una columna, agrégala con el encabezado correspondiente.</p></div></div><p class="sheet-note">Los enlaces de Google Maps y los marcadores usan las coordenadas de cada fila. Visitas, recuperaciones, pendientes y ventas se leen y guardan directamente en tu Google Sheet.</p>`);
  }

  function installEvents() {
    on('#connectSheetBtn', 'click', loadGoogleSheet);
    on('#cloudBtn', 'click', showCloudSettings);
    on('#menuBtn', 'click', showMenu);
    on('#addClientBtn', 'click', showAddClientForm);
    on('#saveNowBtn', 'click', async () => {
      try { await googleAccessToken({ interactive: true }); await saveSheetFollowups(); }
      catch (error) { showGoogleError(error, 'No se pudo conectar Google'); }
    });
    on('#searchInput', 'input', (event) => { state.query = event.target.value; $('#clearSearch').hidden = !state.query; render(); });
    on('#clearSearch', 'click', () => { state.query = ''; $('#searchInput').value = ''; $('#clearSearch').hidden = true; render(); $('#searchInput').focus(); });
    on('#sortBtn', 'click', () => { state.sort = state.sort === 'priority' ? 'packages' : state.sort === 'packages' ? 'name' : 'priority'; $('#sortBtn').innerHTML = `${state.sort === 'priority' ? 'Prioridad' : state.sort === 'packages' ? 'Paquetes' : 'Nombre'} <span class="caret" aria-hidden="true">▾</span>`; render(); });
    on('#viewToggle', 'click', () => { state.view = state.view === 'list' ? 'map' : 'list'; render(); });
    on('#showAllBtn', 'click', () => selectFilter('all'));
    on('#sheetBackdrop', 'click', (event) => { if (event.target === $('#sheetBackdrop')) closeSheet(); });
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !$('#sheetBackdrop').hidden) closeSheet(); });
    document.addEventListener('click', async (event) => {
      const filterButton = event.target.closest('[data-filter]');
      if (filterButton) selectFilter(filterButton.dataset.filter);
      const editButton = event.target.closest('[data-edit]');
      if (editButton) showEditClientForm(editButton.dataset.edit);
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
      if (input.dataset.currentPrice) {
        client.currentPrice = input.value === '' ? '' : parseNumber(input.value);
        client.currentPriceDirty = true; // se guarda en columna W (no toca P.U./N)
      }
      saveRecovery();
      if (input.type === 'checkbox' || input.dataset.currentPrice) render();
    });
  }

  installEvents();
  setView('empty');
})();
