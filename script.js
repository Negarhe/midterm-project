const GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";

const FORECAST_QUERY =
  "current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day" +
  "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max" +
  "&timezone=auto&forecast_days=7";

const WEATHER_TEXT = {
  0: "آسمان صاف",
  1: "عمدتاً صاف",
  2: "نیمه‌ابری",
  3: "ابری",
  45: "مه",
  48: "مه یخ‌زده",
  51: "نم‌نم باران",
  53: "باران ریز",
  55: "باران ریز شدید",
  56: "باران ریز یخ‌زده",
  57: "باران ریز یخ‌زده شدید",
  61: "باران ملایم",
  63: "باران",
  65: "باران شدید",
  66: "باران یخ‌زده",
  67: "باران یخ‌زده شدید",
  71: "برف ملایم",
  73: "برف",
  75: "برف شدید",
  77: "دانه برف",
  80: "رگبار ملایم",
  81: "رگبار",
  82: "رگبار شدید",
  85: "رگبار برف",
  86: "رگبار برف شدید",
  95: "رعد و برق",
  96: "رعد و برق با تگرگ",
  99: "رعد و برق با تگرگ شدید",
};

const form = document.querySelector("#search-form");
const cityInput = document.querySelector("#city");
const searchButton = document.querySelector("#search-button");
const statusBox = document.querySelector("#status");
const placesBox = document.querySelector("#places");
const weatherBox = document.querySelector("#weather");

let searchController = null;
let forecastController = null;
let places = [];
let activePlaceId = null;

form.addEventListener("submit", (event) => {
  event.preventDefault();
  searchCity(cityInput.value);
});

placesBox.addEventListener("click", (event) => {
  const button = event.target.closest(".place");
  if (!button) return;
  const place = places.find((item) => String(item.id) === button.dataset.id);
  if (place) loadForecast(place);
});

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
      showStatus("شهری با این نام پیدا نشد.", "error");
      showEmpty("شهری با این نام پیدا نشد.");
      return;
    }

    places = data.results;
    renderPlaces(places);
    hideStatus();
    await loadForecast(places[0]);
  } catch (error) {
    if (error.name === "AbortError") return;
    showStatus("ارتباط با سرویس هوا برقرار نشد. دوباره تلاش کنید.", "error");
    showEmpty("دریافت اطلاعات ممکن نشد.");
  } finally {
    if (!searchController.signal.aborted) setBusy(false);
  }
}

async function loadForecast(place) {
  forecastController?.abort();
  forecastController = new AbortController();
  activePlaceId = place.id;
  renderPlaces(places);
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
    document.body.classList.toggle("night", data.current?.is_day === 0);
    weatherBox.innerHTML = renderWeather(place, data);
    hideStatus();
  } catch (error) {
    if (error.name === "AbortError") return;
    showStatus("دریافت وضعیت هوا ناموفق بود.", "error");
    showEmpty("وضعیت هوا دریافت نشد.");
  } finally {
    if (!forecastController.signal.aborted) setBusy(false);
  }
}

function renderPlaces(list) {
  placesBox.hidden = false;
  placesBox.innerHTML = list
    .map((place) => {
      const active = place.id === activePlaceId ? " active" : "";
      const region = [place.admin1, place.country].filter(Boolean).join("، ");
      return `<button class="place${active}" type="button" data-id="${place.id}">
        <span>${escapeHtml(place.name)}</span>
        <small>${escapeHtml(region)}</small>
      </button>`;
    })
    .join("");
}

function renderWeather(place, data) {
  const current = data.current;
  const units = data.current_units;
  const description = weatherText(current.weather_code);
  const when = formatStamp(current.time);
  const region = [place.admin1, place.country].filter(Boolean).join("، ");
  const dayState = current.is_day === 1 ? "روز" : "شب";

  return `
    <article class="current">
      <div class="current-main">
        <div class="glyph" aria-hidden="true">${weatherIcon(current.weather_code, current.is_day)}</div>
        <div class="current-copy">
          <h2 class="place-name">${escapeHtml(place.name)}</h2>
          <p class="place-meta">${escapeHtml(region)}</p>
          <p class="updated">${when} · ${dayState}</p>
          <p class="condition">${description}</p>
        </div>
          <p class="temp">${formatMeasure(current.temperature_2m, units.temperature_2m, 1)}</p>
      </div>
      <dl class="stats">
        <div><dt>دمای احساس‌شده</dt><dd>${formatMeasure(current.apparent_temperature, units.apparent_temperature, 1)}</dd></div>
        <div><dt>رطوبت</dt><dd>${formatMeasure(current.relative_humidity_2m, units.relative_humidity_2m)}</dd></div>
        <div><dt>سرعت باد</dt><dd>${formatMeasure(current.wind_speed_10m, units.wind_speed_10m, 1)}</dd></div>
        <div><dt>وضعیت</dt><dd>${dayState}</dd></div>
      </dl>
    </article>
    <section class="forecast">
      <h2>پیش‌بینی هفت روز</h2>
      <div class="days">${renderDays(data.daily, data.daily_units)}</div>
    </section>
  `;
}

function renderDays(daily, units) {
  // بخش daily آرایه‌ای از روزها نیست؛ هر فیلد یک آرایه است و اندیس مشترک، یک روز را می‌سازد.
  return daily.time
    .map((date, index) => {
      const code = daily.weather_code[index];
      const rain = daily.precipitation_probability_max[index] ?? 0;
      const title = index === 0 ? "امروز" : weekdayName(date);
      return `
        <article class="day${index === 0 ? " is-today" : ""}">
          <p class="day-name">${title}</p>
          <p class="day-date">${formatDayDate(date)}</p>
          <div class="day-icon" aria-hidden="true">${weatherIcon(code, 1)}</div>
          <p class="day-condition">${weatherText(code)}</p>
          <p class="high">${formatMeasure(daily.temperature_2m_max[index], "°", 1)}</p>
          <p class="low">${formatMeasure(daily.temperature_2m_min[index], "°", 1)}</p>
          <div class="rain">
            <div class="rain-label"><span>بارش</span>${formatMeasure(rain, units.precipitation_probability_max)}</div>
            <div class="rain-track"><span style="width: ${clamp(rain, 0, 100)}%"></span></div>
          </div>
        </article>
      `;
    })
    .join("");
}

function weatherText(code) {
  return WEATHER_TEXT[code] || "وضعیت نامشخص";
}

function weatherIcon(code, isDay) {
  const kind = iconKind(code, isDay);
  const icons = {
    sun: iconSun(),
    moon: iconMoon(),
    partly: iconPartly(isDay !== 0),
    cloud: iconCloud(),
    fog: iconFog(),
    rain: iconRain(),
    snow: iconSnow(),
    storm: iconStorm(),
  };
  return icons[kind] || iconCloud();
}

function iconKind(code, isDay) {
  if (code === 0 || code === 1) return isDay === 0 ? "moon" : "sun";
  if (code === 2) return "partly";
  if (code === 3) return "cloud";
  if (code === 45 || code === 48) return "fog";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  return "cloud";
}

function iconSun() {
  return `<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="11" fill="#e39b2b"/><g stroke="#e39b2b" stroke-width="3" stroke-linecap="round"><path d="M32 8v7M32 49v7M8 32h7M49 32h7M14.5 14.5l5 5M44.5 44.5l5 5M49.5 14.5l-5 5M19.5 44.5l-5 5"/></g></svg>`;
}

function iconMoon() {
  return `<svg viewBox="0 0 64 64"><path fill="#d7e2f2" d="M36 10a18 18 0 1 0 16 26 16 16 0 1 1-16-26z"/></svg>`;
}

function iconPartly(day) {
  const orb = day
    ? `<circle cx="24" cy="22" r="9" fill="#e39b2b"/>`
    : `<path fill="#d7e2f2" d="M28 12a12 12 0 1 0 10 18 11 11 0 1 1-10-18z"/>`;
  return `<svg viewBox="0 0 64 64">${orb}<path fill="#8ea0b5" d="M22 40h26a10 10 0 0 0 1-20 14 14 0 0 0-27 4 8 8 0 0 0 0 16z"/></svg>`;
}

function iconCloud() {
  return `<svg viewBox="0 0 64 64"><path fill="#8ea0b5" d="M18 46h30a12 12 0 0 0 1-24 16 16 0 0 0-31 5 10 10 0 0 0 0 19z"/></svg>`;
}

function iconFog() {
  return `<svg viewBox="0 0 64 64"><path fill="#8ea0b5" d="M18 30h28a10 10 0 0 0 1-20 14 14 0 0 0-27 4 8 8 0 0 0-2 16z"/><g stroke="#8ea0b5" stroke-width="3" stroke-linecap="round"><path d="M14 40h36M18 48h28M22 56h20"/></g></svg>`;
}

function iconRain() {
  return `<svg viewBox="0 0 64 64"><path fill="#8ea0b5" d="M16 34h30a11 11 0 0 0 1-22 15 15 0 0 0-29 5 9 9 0 0 0-2 17z"/><g stroke="#3d7ea6" stroke-width="3" stroke-linecap="round"><path d="M24 40l-3 8M34 40l-3 8M44 40l-3 8"/></g></svg>`;
}

function iconSnow() {
  return `<svg viewBox="0 0 64 64"><path fill="#8ea0b5" d="M16 32h30a11 11 0 0 0 1-22 15 15 0 0 0-29 5 9 9 0 0 0-2 17z"/><g fill="#7f97c4"><circle cx="24" cy="44" r="2.2"/><circle cx="34" cy="50" r="2.2"/><circle cx="44" cy="44" r="2.2"/></g></svg>`;
}

function iconStorm() {
  return `<svg viewBox="0 0 64 64"><path fill="#6d7c90" d="M16 32h30a11 11 0 0 0 1-22 15 15 0 0 0-29 5 9 9 0 0 0-2 17z"/><path fill="#e39b2b" d="M34 32l-8 12h7l-3 10 12-14h-7z"/></svg>`;
}

function formatStamp(iso) {
  if (!iso || !iso.includes("T")) return "";
  const [datePart, timePart] = iso.split("T");
  const [hour, minute] = timePart.split(":");
  const clock = `${pad2(hour)}:${pad2(minute)}`;
  return `${formatDayDate(datePart, true)} · ${clock}`;
}

function formatDayDate(isoDate, withMonthLong) {
  const date = new Date(`${isoDate}T12:00:00`);
  return date.toLocaleDateString("fa-IR", {
    day: "numeric",
    month: withMonthLong ? "long" : "short",
  });
}

function weekdayName(isoDate) {
  const date = new Date(`${isoDate}T12:00:00`);
  return date.toLocaleDateString("fa-IR", { weekday: "long" });
}

function formatNumber(value, digits = 0) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "—";
  return Number(value).toLocaleString("fa-IR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function formatMeasure(value, unit, digits = 0) {
  const number = formatNumber(value, digits);
  const safeUnit = escapeHtml(unit ?? "");
  const tight = safeUnit.startsWith("°") || safeUnit === "%" || safeUnit === "٪";
  return `<span class="measure${tight ? " is-tight" : ""}"><span class="measure-value">${number}</span><span class="measure-unit" dir="ltr">${safeUnit}</span></span>`;
}

function pad2(value) {
  return Number(value).toLocaleString("fa-IR", { minimumIntegerDigits: 2 });
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Number(value) || 0));
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function showStatus(message, type) {
  statusBox.hidden = false;
  statusBox.className = `status ${type}`;
  statusBox.textContent = message;
}

function hideStatus() {
  statusBox.hidden = true;
  statusBox.textContent = "";
}

function showEmpty(message) {
  weatherBox.innerHTML = `<div class="empty"><p>${escapeHtml(message)}</p></div>`;
}

function setBusy(busy) {
  searchButton.disabled = busy;
  searchButton.textContent = busy ? "لطفاً صبر کنید" : "جستجو";
}
