const GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";

const FORECAST_QUERY =
  "current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day" +
  "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max" +
  "&timezone=auto&forecast_days=7";

const CACHE_MAX_AGE_MS = 30 * 60 * 1000;
const UNIT_KEY = "temperature-unit";
const RECENT_KEY = "recent-cities";

const WEATHER_GROUPS = [
  { codes: [0], label: "صاف", icon: iconClear },
  { codes: [1, 2], label: "کمی ابری", icon: iconPartly },
  { codes: [3], label: "ابری", icon: iconCloud },
  { codes: [45, 48], label: "مه", icon: iconFog },
  { codes: [51, 53, 55, 56, 57], label: "نم نم باران", icon: iconDrizzle },
  { codes: [61, 63, 65, 66, 67], label: "باران", icon: iconRain },
  { codes: [71, 73, 75, 77], label: "برف", icon: iconSnow },
  { codes: [80, 81, 82], label: "رگبار باران", icon: iconShowers },
  { codes: [85, 86], label: "رگبار برف", icon: iconSnowShowers },
  { codes: [95, 96, 99], label: "رعد و برق", icon: iconStorm },
];

const form = document.querySelector("#search-form");
const cityInput = document.querySelector("#city");
const searchButton = document.querySelector("#search-button");
const unitButton = document.querySelector("#unit-button");
const recentBox = document.querySelector("#recent");
const statusBox = document.querySelector("#status");
const placesBox = document.querySelector("#places");
const weatherBox = document.querySelector("#weather");

let searchController = null;
let forecastController = null;
let places = [];
let activePlaceId = null;
let busy = false;
let temperatureUnit = loadUnit();
let shownPlace = null;
let shownData = null;
let shownSavedAt = null;
let shownStale = false;

// ارسال فرم را بدون بارگذاری دوبارهٔ صفحه به جست‌وجوی شهر وصل می‌کند.
form.addEventListener("submit", (event) => {
  event.preventDefault();
  searchCity(cityInput.value);
});

// با کلیک روی یکی از شهرهای هم‌نام، پیش‌بینی همان شهر را می‌گیرد.
placesBox.addEventListener("click", (event) => {
  const button = event.target.closest(".place");
  if (!button || busy) return;
  const place = places.find((item) => String(item.id) === button.dataset.id);
  if (place) loadForecast(place);
});

// یکای دما را عوض می‌کند و همان داده را بدون درخواست تازه دوباره نشان می‌دهد.
unitButton.addEventListener("click", () => {
  temperatureUnit = temperatureUnit === "celsius" ? "fahrenheit" : "celsius";
  saveUnit(temperatureUnit);
  syncUnitButton();
  if (shownData) paintShown();
});

// شهر دیده‌شده را بدون مراجعهٔ دوباره به سرویس مکان‌یابی باز می‌کند.
recentBox.addEventListener("click", (event) => {
  const button = event.target.closest(".recent-city");
  if (!button || busy) return;
  const place = readRecent().find((item) => cacheKey(item) === button.dataset.key);
  if (place) loadForecast(place);
});

syncUnitButton();
renderRecent();

// نام شهر را به سرویس مکان‌یابی می‌فرستد و نتیجه را برای انتخاب یا نمایش هوا آماده می‌کند.
async function searchCity(rawName) {
  const name = rawName.trim();
  if (!name) {
    showStatus("نام شهر را وارد کنید.", "error");
    return;
  }

  searchController?.abort();
  forecastController?.abort();
  searchController = new AbortController();

  setBusy(true);
  showStatus("در حال پیدا کردن شهر…", "info");
  placesBox.hidden = true;
  places = [];

  const url = `${GEOCODING_URL}?name=${encodeURIComponent(name)}&count=5&language=fa`;

  try {
    const response = await fetch(url, { signal: searchController.signal });
    if (!response.ok) {
      throw new Error("جست‌وجوی شهر ناموفق بود.");
    }

    const data = await response.json();

    // سرویس در صورت پیدا نشدن شهر باز هم کد ۲۰۰ می‌دهد، ولی فیلد results را نمی‌فرستد.
    if (!Array.isArray(data.results) || data.results.length === 0) {
      clearPlaceList();
      showStatus("شهری با این نام پیدا نشد", "error");
      showEmpty("شهری با این نام پیدا نشد");
      return;
    }

    places = data.results;
    hideStatus();

    if (places.length === 1) {
      clearPlaceList();
      await loadForecast(places[0]);
      return;
    }

    activePlaceId = null;
    renderPlaces(places);
    weatherBox.innerHTML = "";
  } catch (error) {
    if (error.name === "AbortError") return;
    showStatus("ارتباط با سرویس هوا برقرار نشد. دوباره تلاش کنید.", "error");
    showEmpty("دریافت اطلاعات ممکن نشد.");
  } finally {
    if (!searchController.signal.aborted) setBusy(false);
  }
}

// پیش‌بینی یک شهر را از حافظهٔ تازه می‌خواند و اگر نباشد از سرویس هوا می‌گیرد.
async function loadForecast(place) {
  forecastController?.abort();
  forecastController = new AbortController();
  activePlaceId = place.id;
  if (places.length > 1) renderPlaces(places);

  const cached = readFreshCache(place);
  if (cached) {
    showForecast(place, cached.data, cached.savedAt);
    hideStatus();
    return;
  }

  setBusy(true);
  showStatus(`در حال دریافت هوای ${place.name}…`, "info");

  const url =
    `${FORECAST_URL}?latitude=${place.latitude}&longitude=${place.longitude}&${FORECAST_QUERY}`;

  try {
    const response = await fetch(url, { signal: forecastController.signal });
    if (!response.ok) {
      throw new Error("دریافت پیش‌بینی ناموفق بود.");
    }

    const data = await response.json();
    writeCache(place, data);
    showForecast(place, data);
    hideStatus();
  } catch (error) {
    if (error.name === "AbortError") return;
    const stored = readCache(place);
    if (stored) {
      showForecast(place, stored.data, stored.savedAt, true);
      showStatus("ارتباط با سرویس هوا برقرار نشد.", "error");
      return;
    }
    showStatus("ارتباط با سرویس هوا برقرار نشد.", "error");
    showEmpty("دریافت اطلاعات ممکن نشد.");
  } finally {
    if (!forecastController.signal.aborted) setBusy(false);
  }
}

// دادهٔ نمایش‌داده‌شده را نگه می‌دارد، کارت را می‌کشد و شهر را به فهرست اخیر اضافه می‌کند.
function showForecast(place, data, savedAt, stale = false) {
  shownPlace = place;
  shownData = data;
  shownSavedAt = savedAt || null;
  shownStale = stale;
  paintShown();
  rememberCity(place);
}

// کارت هوا را با یکای انتخاب‌شده روی صفحه می‌نویسد.
function paintShown() {
  if (!shownData) return;
  const view = displayTemperatures(shownData);
  weatherBox.innerHTML = renderWeather(shownPlace, view, shownSavedAt, shownStale);
  // رنگ روز و شب فقط با گذاشتن یا برداشتن همین کلاس روی کارت عوض می‌شود.
  weatherBox.querySelector(".current").classList.toggle("night", shownData.current?.is_day === 0);
}

// کلید حافظه را از مختصات شهر می‌سازد تا نام فارسی و انگلیسی یک شهر مشترک بمانند.
function cacheKey(place) {
  const latitude = Number(place.latitude).toFixed(4);
  const longitude = Number(place.longitude).toFixed(4);
  return `weather:${latitude},${longitude}`;
}

// پیش‌بینی ذخیره‌شدهٔ این شهر را برمی‌گرداند، حتی اگر از سی دقیقه گذشته باشد.
function readCache(place) {
  try {
    const raw = localStorage.getItem(cacheKey(place));
    if (!raw) return null;
    const stored = JSON.parse(raw);
    if (!stored || typeof stored.savedAt !== "number" || !stored.data) return null;
    return stored;
  } catch {
    return null;
  }
}

// فقط پیش‌بینی تازه‌تر از سی دقیقه را برمی‌گرداند.
function readFreshCache(place) {
  const stored = readCache(place);
  if (!stored) return null;
  const age = Date.now() - stored.savedAt;
  if (age < 0 || age >= CACHE_MAX_AGE_MS) return null;
  return stored;
}

// پاسخ پیش‌بینی و زمان ذخیره را در حافظهٔ مرورگر می‌نویسد.
function writeCache(place, data) {
  try {
    localStorage.setItem(cacheKey(place), JSON.stringify({ savedAt: Date.now(), data }));
  } catch {
    // اگر مرورگر ذخیره را نپذیرد، همان دادهٔ تازه نشان داده می‌شود.
  }
}

// جملهٔ آمدن داده از حافظهٔ موقت را همراه با فاصلهٔ زمانی می‌سازد.
function cacheNote(savedAt) {
  const minutes = Math.floor((Date.now() - savedAt) / 60000);
  const when = minutes < 1 ? "کمتر از یک دقیقه پیش" : `${formatNumber(minutes)} دقیقه پیش`;
  return `این داده از حافظهٔ موقت آمده و ${when} گرفته شده است.`;
}

// فهرست شهرهای هم‌نام را برای انتخاب کاربر نشان می‌دهد.
function renderPlaces(list) {
  placesBox.hidden = false;
  const cards = list
    .map((place) => {
      const active = place.id === activePlaceId ? " active" : "";
      return `<button class="place${active}" type="button" data-id="${place.id}">
        <span class="place-city">${escapeHtml(place.name)}</span>
        <small>${escapeHtml(place.admin1 || "—")}</small>
        <small>${escapeHtml(place.country || "—")}</small>
      </button>`;
    })
    .join("");

  placesBox.innerHTML = `
    <p class="places-hint">چند شهر با این نام پیدا شد. یکی را انتخاب کنید.</p>
    <div class="place-list">${cards}</div>
  `;
}

// فهرست انتخاب شهر را پنهان و خالی می‌کند.
function clearPlaceList() {
  placesBox.hidden = true;
  placesBox.innerHTML = "";
}

// متن کارت هوای فعلی و پیش‌بینی هفت روز را می‌سازد.
function renderWeather(place, data, savedAt, stale) {
  const current = data.current;
  const units = data.current_units;
  const weather = weatherFor(current.weather_code);
  const note = stale
    ? `<p class="stale-badge">دادهٔ قدیمی</p>`
    : savedAt
      ? `<p class="cache-note">${cacheNote(savedAt)}</p>`
      : "";

  return `
    ${note}
    <article class="current">
      <div class="current-main">
        <div class="glyph" aria-hidden="true">${weather.icon}</div>
        <div class="current-copy">
          <h2 class="place-name">${escapeHtml(place.name)}</h2>
          <p class="place-meta">${escapeHtml(place.country || "")}</p>
          <p class="condition">${weather.label}</p>
        </div>
        <p class="temp">${formatMeasure(current.temperature_2m, units.temperature_2m, 1)}</p>
      </div>
      <dl class="stats">
        <div><dt>دمای احساس‌شده</dt><dd>${formatMeasure(current.apparent_temperature, units.apparent_temperature, 1)}</dd></div>
        <div><dt>رطوبت</dt><dd>${formatMeasure(current.relative_humidity_2m, units.relative_humidity_2m)}</dd></div>
        <div><dt>سرعت باد</dt><dd>${formatMeasure(current.wind_speed_10m, units.wind_speed_10m, 1)}</dd></div>
      </dl>
    </article>
    <section class="forecast">
      <h2>پیش‌بینی هفت روز</h2>
      <div class="days">${renderDays(data.daily, data.daily_units)}</div>
    </section>
  `;
}

// هفت کارت روز را از آرایه‌های موازی پاسخ سرویس می‌سازد.
function renderDays(daily, units) {
  // بخش daily آرایه‌ای از روزها نیست؛ هر فیلد یک آرایه است و اندیس مشترک، یک روز را می‌سازد.
  return daily.time
    .map((date, index) => {
      const weather = weatherFor(daily.weather_code[index]);
      const title = index === 0 ? "امروز" : weekdayName(date);
      return `
        <article class="day${index === 0 ? " is-today" : ""}">
          <h3 class="day-name">${title}</h3>
          <div class="day-icon" aria-hidden="true">${weather.icon}</div>
          <p class="high"><span>بیشترین</span>${formatMeasure(daily.temperature_2m_max[index], units.temperature_2m_max, 1)}</p>
          <p class="low"><span>کمترین</span>${formatMeasure(daily.temperature_2m_min[index], units.temperature_2m_min, 1)}</p>
          <p class="rain-label"><span>بارش</span>${formatMeasure(daily.precipitation_probability_max[index], units.precipitation_probability_max)}</p>
        </article>
      `;
    })
    .join("");
}

// کد هوا را به برچسب فارسی و آیکون همان گروه تبدیل می‌کند.
function weatherFor(code) {
  const group = WEATHER_GROUPS.find((item) => item.codes.includes(Number(code)));
  if (!group) return { label: "نامشخص", icon: iconUnknown() };
  return { label: group.label, icon: group.icon() };
}

// آیکون هوای صاف را برمی‌گرداند.
function iconClear() {
  return `<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="11" fill="#e39b2b"/><g stroke="#e39b2b" stroke-width="3" stroke-linecap="round"><path d="M32 8v7M32 49v7M8 32h7M49 32h7M14.5 14.5l5 5M44.5 44.5l5 5M49.5 14.5l-5 5M19.5 44.5l-5 5"/></g></svg>`;
}

// آیکون هوای کمی ابری را برمی‌گرداند.
function iconPartly() {
  return `<svg viewBox="0 0 64 64"><circle cx="24" cy="22" r="9" fill="#e39b2b"/><path fill="#8ea0b5" d="M22 40h26a10 10 0 0 0 1-20 14 14 0 0 0-27 4 8 8 0 0 0 0 16z"/></svg>`;
}

// آیکون هوای ابری را برمی‌گرداند.
function iconCloud() {
  return `<svg viewBox="0 0 64 64"><path fill="#8ea0b5" d="M18 46h30a12 12 0 0 0 1-24 16 16 0 0 0-31 5 10 10 0 0 0 0 19z"/></svg>`;
}

// آیکون مه را برمی‌گرداند.
function iconFog() {
  return `<svg viewBox="0 0 64 64"><path fill="#8ea0b5" d="M18 30h28a10 10 0 0 0 1-20 14 14 0 0 0-27 4 8 8 0 0 0-2 16z"/><g stroke="#8ea0b5" stroke-width="3" stroke-linecap="round"><path d="M14 40h36M18 48h28M22 56h20"/></g></svg>`;
}

// آیکون نم‌نم باران را برمی‌گرداند.
function iconDrizzle() {
  return `<svg viewBox="0 0 64 64"><path fill="#8ea0b5" d="M16 34h30a11 11 0 0 0 1-22 15 15 0 0 0-29 5 9 9 0 0 0-2 17z"/><g stroke="#7eafd0" stroke-width="2.5" stroke-linecap="round"><path d="M24 42v5M34 44v5M44 42v5"/></g></svg>`;
}

// آیکون باران را برمی‌گرداند.
function iconRain() {
  return `<svg viewBox="0 0 64 64"><path fill="#8ea0b5" d="M16 34h30a11 11 0 0 0 1-22 15 15 0 0 0-29 5 9 9 0 0 0-2 17z"/><g stroke="#3d7ea6" stroke-width="3" stroke-linecap="round"><path d="M24 40l-3 8M34 40l-3 8M44 40l-3 8"/></g></svg>`;
}

// آیکون رگبار باران را برمی‌گرداند.
function iconShowers() {
  return `<svg viewBox="0 0 64 64"><path fill="#8ea0b5" d="M16 32h30a11 11 0 0 0 1-22 15 15 0 0 0-29 5 9 9 0 0 0-2 17z"/><g stroke="#2f6f98" stroke-width="3.5" stroke-linecap="round"><path d="M20 40l-4 10M32 40l-4 10M44 40l-4 10"/></g></svg>`;
}

// آیکون برف را برمی‌گرداند.
function iconSnow() {
  return `<svg viewBox="0 0 64 64"><path fill="#8ea0b5" d="M16 32h30a11 11 0 0 0 1-22 15 15 0 0 0-29 5 9 9 0 0 0-2 17z"/><g fill="#7f97c4"><circle cx="24" cy="44" r="2.2"/><circle cx="34" cy="50" r="2.2"/><circle cx="44" cy="44" r="2.2"/></g></svg>`;
}

// آیکون رگبار برف را برمی‌گرداند.
function iconSnowShowers() {
  return `<svg viewBox="0 0 64 64"><path fill="#8ea0b5" d="M16 30h30a11 11 0 0 0 1-22 15 15 0 0 0-29 5 9 9 0 0 0-2 17z"/><g stroke="#7f97c4" stroke-width="2" stroke-linecap="round"><path d="M24 42v8M20 46h8M44 48v8M40 52h8"/></g></svg>`;
}

// آیکون رعد و برق را برمی‌گرداند.
function iconStorm() {
  return `<svg viewBox="0 0 64 64"><path fill="#6d7c90" d="M16 32h30a11 11 0 0 0 1-22 15 15 0 0 0-29 5 9 9 0 0 0-2 17z"/><path fill="#e39b2b" d="M34 32l-8 12h7l-3 10 12-14h-7z"/></svg>`;
}

// آیکون وضعیت نامشخص را برمی‌گرداند.
function iconUnknown() {
  return `<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="16" fill="none" stroke="#8ea0b5" stroke-width="3"/><path fill="#8ea0b5" d="M29 42h6v6h-6zM30 18h4c4 0 7 2.5 7 6.5 0 3-2 5-4.5 6.2L34 33h-4v-2.5l2.2-1.2C34.8 28 36 26.8 36 24.8c0-2-1.4-3.3-3.6-3.3-2 0-3.4 1.2-3.6 3.2h-4.2C25 20.2 27.6 18 30 18z"/></svg>`;
}

// تاریخ را به نام روز هفتهٔ فارسی تبدیل می‌کند.
function weekdayName(isoDate) {
  return new Date(isoDate).toLocaleDateString("fa-IR", { weekday: "long" });
}

// عدد را با رقم فارسی نشان می‌دهد.
function formatNumber(value, digits = 0) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "—";
  return Number(value).toLocaleString("fa-IR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

// عدد و یکا را در یک قطعه می‌گذارد تا یکا سمت درست عدد بماند.
function formatMeasure(value, unit, digits = 0) {
  const number = formatNumber(value, digits);
  const safeUnit = escapeHtml(unit ?? "");
  const tight = safeUnit.startsWith("°") || safeUnit === "%" || safeUnit === "٪";
  return `<span class="measure${tight ? " is-tight" : ""}"><span class="measure-value">${number}</span><span class="measure-unit" dir="ltr">${safeUnit}</span></span>`;
}

// نویسه‌های خاص را بی‌اثر می‌کند تا متن شهر داخل صفحه اجرا نشود.
function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

// پیام وضعیت را با نوع خطا یا اطلاع روی صفحه نشان می‌دهد.
function showStatus(message, type) {
  statusBox.hidden = false;
  statusBox.className = `status ${type}`;
  statusBox.textContent = message;
}

// پیام وضعیت را پنهان می‌کند.
function hideStatus() {
  statusBox.hidden = true;
  statusBox.textContent = "";
}

// به‌جای کارت هوا، پیام خالی نشان می‌دهد.
function showEmpty(message) {
  weatherBox.innerHTML = `<div class="empty"><p>${escapeHtml(message)}</p></div>`;
}

// هنگام انتظار، دکمهٔ جستجو را غیرفعال می‌کند و متنش را عوض می‌کند.
function setBusy(isBusy) {
  busy = isBusy;
  searchButton.disabled = isBusy;
  searchButton.textContent = isBusy ? "لطفاً صبر کنید" : "جستجو";
}

// یکای دمای ذخیره‌شده را می‌خواند و اگر نباشد سلسیوس را برمی‌گرداند.
function loadUnit() {
  try {
    return localStorage.getItem(UNIT_KEY) === "fahrenheit" ? "fahrenheit" : "celsius";
  } catch {
    return "celsius";
  }
}

// یکای انتخاب‌شده را برای بازدید بعدی نگه می‌دارد.
function saveUnit(unit) {
  try {
    localStorage.setItem(UNIT_KEY, unit);
  } catch {
    // انتخاب یکا فقط تا بستن صفحه می‌ماند.
  }
}

// متن دکمهٔ یکا را با انتخاب فعلی هماهنگ می‌کند.
function syncUnitButton() {
  unitButton.textContent = temperatureUnit === "fahrenheit" ? "نمایش به سلسیوس" : "نمایش به فارنهایت";
}

// دما را از سلسیوس به فارنهایت تبدیل می‌کند.
function celsiusToFahrenheit(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return value;
  return (Number(value) * 9) / 5 + 32;
}

// اگر یکا فارنهایت باشد، فقط دماها را روی یک نسخهٔ جدا تبدیل می‌کند.
function displayTemperatures(data) {
  if (temperatureUnit !== "fahrenheit") return data;
  const view = structuredClone(data);
  view.current.temperature_2m = celsiusToFahrenheit(view.current.temperature_2m);
  view.current.apparent_temperature = celsiusToFahrenheit(view.current.apparent_temperature);
  view.current_units.temperature_2m = "°F";
  view.current_units.apparent_temperature = "°F";
  view.daily.temperature_2m_max = view.daily.temperature_2m_max.map(celsiusToFahrenheit);
  view.daily.temperature_2m_min = view.daily.temperature_2m_min.map(celsiusToFahrenheit);
  view.daily_units.temperature_2m_max = "°F";
  view.daily_units.temperature_2m_min = "°F";
  return view;
}

// حداکثر پنج شهر دیده‌شده را از حافظه می‌خواند.
function readRecent() {
  try {
    const stored = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(stored) ? stored.slice(0, 5) : [];
  } catch {
    return [];
  }
}

// شهر فعلی را در ابتدای فهرست شهرهای اخیر می‌گذارد و فهرست را به پنج شهر محدود می‌کند.
function rememberCity(place) {
  const entry = {
    id: place.id,
    name: place.name,
    latitude: place.latitude,
    longitude: place.longitude,
    country: place.country || "",
    admin1: place.admin1 || "",
  };
  const key = cacheKey(entry);
  const next = [entry, ...readRecent().filter((item) => cacheKey(item) !== key)].slice(0, 5);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // فهرست شهرها بدون ذخیره هم در همین بازدید دیده می‌شود.
  }
  renderRecent(next);
}

// دکمه‌های شهرهای دیده‌شده را زیر فرم جستجو نشان می‌دهد.
function renderRecent(list = readRecent()) {
  if (!list.length) {
    recentBox.hidden = true;
    recentBox.innerHTML = "";
    return;
  }
  recentBox.hidden = false;
  recentBox.innerHTML = `
    <p class="recent-hint">شهرهای دیده‌شده</p>
    <div class="recent-list">
      ${list
        .map(
          (place) => `<button class="recent-city" type="button" data-key="${escapeHtml(cacheKey(place))}">
        <span>${escapeHtml(place.name)}</span>
        <small>${escapeHtml([place.admin1, place.country].filter(Boolean).join("، "))}</small>
      </button>`
        )
        .join("")}
    </div>
  `;
}
