// Static equivalent of twin_server.py and drying_algorithm_v1/drying_predictor.py.
'use strict';

window.BalconyPagesEngine = (() => {
  const VERSION = '0.1.0-uncalibrated';
  const PRESETS = Object.freeze({
    cotton_tshirt: ['棉质T恤（默认）', 4], shirt: ['普通衬衫', 3.5],
    long_top: ['普通长袖上衣（默认）', 5], sports_top: ['速干运动上衣', 1.5],
    pants: ['普通长裤（默认）', 6], jeans: ['牛仔裤', 8],
    shorts: ['普通短裤（默认）', 3], hoodie: ['厚卫衣', 8],
    light_jacket: ['薄外套', 6], socks: ['袜子（默认）', 3],
    underwear: ['内衣裤（默认）', 2.5], towel: ['毛巾', 7],
    skirt: ['裙装（默认）', 4], sheet: ['床单（默认）', 8],
    duvet: ['被套（默认）', 10], unknown: ['未知衣物', 6],
  });
  const SIZE = {S: 0.8, M: 1, L: 1.2, XL: 1.4};
  const SUN = {sunny: 600, cloudy: 300, overcast: 100, rain: 50, night: 0};
  const SPIN = {normal: 1, high: 0.8, low: 1.3, hand: 1.8};
  const HANG = {spread: 1, close: 1.25, folded: 1.5};
  const ONE_HOUR = 3600000;
  const WEATHER_TTL = 15 * 60000;
  const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast';
  const WEATHER_PARAMS = {
    latitude: '31.13285', longitude: '121.39828',
    current: 'temperature_2m,relative_humidity_2m,weather_code,precipitation,wind_speed_10m,is_day',
    hourly: 'temperature_2m,relative_humidity_2m,weather_code,precipitation_probability,precipitation,shortwave_radiation,wind_speed_10m',
    timezone: 'Asia/Shanghai', forecast_days: '3',
  };
  let weatherCache, weatherRequest;

  const own = (target, key) => Object.prototype.hasOwnProperty.call(target, key);
  const asShanghai = time => new Date(time + 8 * ONE_HOUR).toISOString().slice(0, -1) + '+08:00';
  const fromShanghai = time => Date.parse(time + '+08:00');

  function number(value, name, low, high) {
    if (typeof value === 'boolean' || value == null || (typeof value === 'string' && !value.trim())) {
      throw new Error(name + ': expected a number');
    }
    const result = Number(value);
    if (!Number.isFinite(result) || result < low || result > high) {
      throw new Error(name + ': expected ' + low + '..' + high + ', received ' + value);
    }
    return result;
  }

  function vaporDensity(temperature, humidity = 100) {
    const saturation = 610.8 * Math.exp(17.27 * temperature / (temperature + 237.3));
    return saturation * humidity / 100 / (461.5 * (temperature + 273.15));
  }

  function environment(weather, sizeRatio = 1) {
    const temperature = number(weather.temperature_c ?? 25, 'temperature_c', 5, 40);
    const humidity = number(weather.humidity_pct ?? 60, 'humidity_pct', 10, 100);
    const wind = number(weather.wind_m_s ?? 0.3, 'wind_m_s', 0, 10);
    const sunlight = number(weather.solar_access ?? 0, 'solar_access', 0, 1);
    const condition = weather.weather ?? 'overcast';
    if (!own(SUN, condition)) throw new Error('unknown weather: ' + condition);

    const sheltered = own(weather, 'sheltered') ? weather.sheltered : true;
    if (typeof sheltered !== 'boolean') throw new Error('sheltered must be true or false');
    const raining = own(weather, 'raining') ? weather.raining : condition === 'rain';
    if (typeof raining !== 'boolean') throw new Error('raining must be true or false');
    if (raining && !sheltered) return {status: 'rain_exposure', flux: null};

    const radiation = number(weather.irradiance_w_m2 ?? SUN[condition], 'irradiance_w_m2', 0, 1200);
    const length = 0.7 * Math.sqrt(sizeRatio);
    const heatTransfer = 3 + 6 * Math.sqrt(wind) * Math.sqrt(0.7 / length);
    const massTransfer = heatTransfer / (1.2 * 1005);
    const absorbed = 0.5 * radiation * sunlight;
    const ambientVapor = vaporDensity(temperature, humidity);

    function balance(surfaceTemperature) {
      return heatTransfer * (temperature - surfaceTemperature) + absorbed
        - 2.45e6 * massTransfer * (vaporDensity(surfaceTemperature) - ambientVapor);
    }

    if (balance(0) < 0) return {status: 'freezing_surface', flux: null};
    let low = 0;
    let high = temperature + absorbed / heatTransfer;
    for (let step = 0; step < 70; step++) {
      const middle = (low + high) / 2;
      if (balance(middle) > 0) low = middle;
      else high = middle;
    }
    const surfaceTemperature = (low + high) / 2;
    return {
      status: 'ok',
      flux: 3600 * massTransfer * Math.max(0, vaporDensity(surfaceTemperature) - ambientVapor),
    };
  }

  const REFERENCE_FLUX = environment({
    temperature_c: 25, humidity_pct: 60, wind_m_s: 1,
    solar_access: 0, irradiance_w_m2: 0, sheltered: true,
  }).flux;

  function predict(item, settings, current, forecast, baseline) {
    const size = item.size ?? 'M';
    const spin = settings.spin ?? 'normal';
    const hanging = settings.hanging ?? 'spread';
    if (!own(SIZE, size)) throw new Error('size must be S, M, L or XL');
    if (!own(SPIN, spin) || !own(HANG, hanging)) throw new Error('invalid spin or hanging category');

    const ratio = SIZE[size];
    const budget = baseline * SPIN[spin] * HANG[hanging];
    let progress = number(item.progress ?? 0, 'progress', 0, 1);
    const horizon = 48;
    const observed = environment(current, ratio);
    const tracking = {
      tracking_status: observed.status,
      ...(observed.status === 'ok' && {progress_per_hour: observed.flux / REFERENCE_FLUX / budget}),
    };
    if (progress >= 1) return {...tracking, status: 'predicted_complete', hours: 0, display_minutes: 0};

    let elapsed = 0;
    const slots = forecast ?? [{...current, duration_h: horizon}];
    for (const slot of slots) {
      const duration = Math.min(number(slot.duration_h, 'duration_h', 0.001, 168), horizon - elapsed);
      if (duration <= 0) break;
      const env = environment(slot, ratio);
      if (env.status !== 'ok') return {...tracking, status: env.status, hours: null, display_minutes: null};
      const rate = env.flux / REFERENCE_FLUX / budget;
      if (rate > 1e-12) {
        const remaining = (1 - progress) / rate;
        if (remaining <= duration) {
          const hours = elapsed + remaining;
          return {...tracking, status: 'estimated', hours, display_minutes: Math.max(5, 5 * Math.floor(hours * 12 + 0.5))};
        }
      }
      progress += rate * duration;
      elapsed += duration;
    }
    return {...tracking, status: 'not_complete_within_available_horizon', hours: null, display_minutes: null};
  }

  async function requestWeather() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(WEATHER_URL + '?' + new URLSearchParams(WEATHER_PARAMS), {
        signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer',
      });
      if (!response.ok) throw new Error('Open-Meteo: ' + response.status);
      const payload = await response.json();
      if (!payload.current || !Array.isArray(payload.hourly?.time)) throw new Error('天气接口响应不完整');
      const received = Date.now();
      const weather = {
        ...payload,
        fetched_at: asShanghai(received),
        location_note: '上海闵行区莲花路地铁站附近模型网格，非阳台实测',
      };
      weatherCache = {received, weather};
      return weather;
    } catch {
      if (weatherCache) return {...weatherCache.weather, stale: true, error: '天气更新失败，显示上次数据'};
      throw new Error('天气接口暂时不可用，请使用手动天气计算');
    } finally {
      clearTimeout(timeout);
    }
  }

  function weather(force = false) {
    if (weatherRequest) return weatherRequest;
    if (!force && weatherCache && Date.now() - weatherCache.received < WEATHER_TTL) {
      return weatherCache.weather;
    }
    weatherRequest = requestWeather().finally(() => { weatherRequest = null; });
    return weatherRequest;
  }

  function condition(code, rain, radiation) {
    if (rain > 0 || code >= 51) return 'rain';
    if (radiation <= 0) return 'night';
    return code === 0 || code === 1 ? 'sunny' : code === 2 ? 'cloudy' : 'overcast';
  }

  function forecastSlots(payload, common, now) {
    if (payload.stale) throw new Error('天气已过期，请刷新或改用手动天气');
    const {current, hourly} = payload;
    const observedTime = fromShanghai(current.time);
    if (!Number.isFinite(observedTime) || Math.abs(now - observedTime) > 2 * ONE_HOUR) {
      throw new Error('天气数据时间超过两小时，请改用手动天气');
    }
    const slots = [];
    for (const [index, value] of hourly.time.entries()) {
      const start = fromShanghai(value);
      const duration = (start + ONE_HOUR - Math.max(start, now)) / ONE_HOUR;
      if (duration <= 0) continue;
      const radiation = hourly.shortwave_radiation?.[index];
      const temperature = hourly.temperature_2m?.[index];
      const humidity = hourly.relative_humidity_2m?.[index];
      if (![duration, radiation, temperature, humidity].every(Number.isFinite)) {
        throw new Error('逐小时天气数据不完整，请改用手动天气');
      }
      slots.push({
        ...common, temperature_c: temperature, humidity_pct: humidity,
        weather: condition(hourly.weather_code?.[index], hourly.precipitation?.[index], radiation),
        irradiance_w_m2: radiation, duration_h: duration,
      });
    }
    if (!slots.length) throw new Error('没有可用的未来天气');
    return slots;
  }

  async function calculate(body) {
    const settings = body.settings ?? {};
    const common = {
      wind_m_s: settings.wind_m_s ?? 0.3,
      solar_access: settings.solar_access ?? 0,
      sheltered: own(settings, 'sheltered') ? settings.sheltered : true,
    };
    if (typeof common.sheltered !== 'boolean') throw new Error('避雨状态必须是布尔值');
    const live = body.mode === 'live';
    let current = {...body.current, ...common};
    let forecast;
    if (live) {
      const report = await weather();
      forecast = forecastSlots(report, common, Date.now());
      current = {...forecast[0]};
      if (report.current.precipitation > 0 || report.current.weather_code >= 51) current.weather = 'rain';
    }

    const now = Date.now();
    const results = (body.items ?? []).slice(0, 44).map(item => {
      const preset = own(PRESETS, item.preset) ? item.preset : 'unknown';
      const [label, baseline] = PRESETS[preset];
      let result;
      try {
        result = predict(item, settings, current, forecast, baseline);
      } catch (error) {
        result = {status: 'outside_model_range', hours: null, display_minutes: null, error: error.message};
      }
      const minutes = result.display_minutes;
      return {
        ...result,
        id: item.id, preset, preset_label: label, baseline_hours: baseline,
        estimated_finish: minutes == null ? null : asShanghai(now + minutes * 60000),
      };
    });

    return {
      results, model: VERSION,
      weather_mode: live ? '逐小时天气累计' : '手动环境持续不变',
      note: '从普通湿衣初始状态估算；默认基准尚未实测校准，不表示已确认干燥。局地风速由用户设置。',
      formula: 't = t₀ × K脱水 × K晾挂 × J₀ / J；逐小时：ΔP = J / (J₀ × t₀ × K脱水 × K晾挂) × Δt',
    };
  }

  async function api(path, body) {
    switch (path) {
      case '/api/presets': return PRESETS;
      case '/api/weather': return weather(body?.force === true);
      case '/api/predict': return calculate(body);
      default: throw new Error('网页端不提供此接口');
    }
  }

  return Object.freeze({api});
})();
