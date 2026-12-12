'use strict';

window.BalconyOutfit = (() => {
  const get = id => document.getElementById(id);
  const form = get('outfit-form');
  const avatar = get('outfit-avatar');
  let conditions;
  let profile;

  const fitLabels = {female:'女款版型', male:'男款版型', neutral:'中性版型'};

  function weatherForToday(data) {
    if (data.mode === 'manual') {
      if (!Number.isFinite(data.temperature)) return null;
      return {
        low:data.temperature, high:data.temperature, humidity:data.humidity,
        rain:data.condition === 'rain', windy:false, label:'手动天气演示',
      };
    }
    const current = data.live?.current;
    if (!current || !Number.isFinite(current.temperature_2m)) return null;
    const hourly = data.live.hourly || {};
    const today = current.time.slice(0, 10);
    const remaining = (hourly.time || []).flatMap((time, index) =>
      time.startsWith(today) && time >= current.time ? [index] : []);
    const temperatures = [current.temperature_2m];
    let rain = current.precipitation > 0 || current.weather_code >= 51;
    let wind = Number(current.wind_speed_10m) || 0;
    for (const index of remaining) {
      const temp = hourly.temperature_2m?.[index];
      if (Number.isFinite(temp)) temperatures.push(temp);
      rain ||= (hourly.precipitation_probability?.[index] || 0) >= 50;
      wind = Math.max(wind, Number(hourly.wind_speed_10m?.[index]) || 0);
    }
    return {
      low:Math.min(...temperatures), high:Math.max(...temperatures),
      humidity:current.relative_humidity_2m, rain, windy:wind >= 25,
      label:data.live.stale ? '莲花路 · 上次天气' : '莲花路 · 今日余下时段',
    };
  }

  function chooseClothes(weather, age) {
    const {low, high, rain, windy, humidity} = weather;
    const shortSleeves = high >= 24;
    const shorts = low >= 25 && !rain && !windy;
    let layer = 'none';
    if (low <= 8) layer = 'heavy';
    else if (low < 16) layer = 'medium';
    else if (low < 22 || windy || (rain && low < 25)) layer = 'light';
    const layers = {
      none: '',
      light: rain || windy ? '轻薄防风防泼水外套' : '轻薄外套',
      medium: rain ? '带帽防泼水夹克' : '中厚夹克',
      heavy: '保暖厚外套',
    };
    const top = shortSleeves ? (humidity >= 75 ? '透气速干短袖' : '轻薄短袖') : '长袖内搭';
    const bottom = shorts ? '透气短裤' : low <= 8 ? '保暖长裤' : '舒适长裤';
    const pieces = [{part:'top', name:top}];
    if (layers[layer]) pieces.push({part:'coat', name:layers[layer]});
    pieces.push({part:'bottom', name:bottom}, {part:'shoes', name:rain ? '防滑鞋' : '舒适运动鞋'});
    if (rain) pieces.push({part:'umbrella', name:'折叠伞'});
    if (low <= 5) pieces.push({part:'scarf', name:'围巾'});
    const notes = [];
    if (high - low >= 6 && layer !== 'none') notes.push('温差较大，外套可随气温增减。');
    if (rain) notes.push('有降水可能，出门带伞。');
    if (windy) notes.push('风较大，外出时可拉好衣领和拉链。');
    if ((age <= 12 || age >= 65) && layer !== 'none') notes.push('外层选方便穿脱的款式。');
    const title = layer === 'heavy' ? '保暖分层' : layer === 'medium' ? '长袖叠穿'
      : layer === 'light' ? '轻薄叠穿' : '清爽轻便';
    return {pieces, notes, title};
  }

  const hairstyles = {
    lowPony:'低马尾',
    highPony:'高马尾',
    shoulder:'齐肩披发',
    neatPart:'贴服侧分短发',
    crop:'清爽短碎发',
    natural:'自然侧分短发',
  };

  function chooseHair(weather, person) {
    const humid = weather.humidity >= 78 && weather.high >= 20;
    const warm = weather.high >= 27;
    const needsHold = weather.rain || weather.windy || humid;
    const longStyle = person.gender === 'female';
    let style;
    let tip;
    if (needsHold) {
      style = longStyle ? 'lowPony' : 'neatPart';
      const reason = weather.rain ? '今天可能下雨' : weather.windy ? '今天风较大' : '今天偏闷湿';
      tip = longStyle ? reason + '，低位扎起能减少发丝挡脸。短发可别到耳后。'
        : reason + '，把额前头发梳向一侧更利落。长发也可以扎低马尾。';
    } else if (warm) {
      style = longStyle ? 'highPony' : 'crop';
      tip = longStyle ? '天气偏热，扎起头发能让后颈更清爽。短发可把刘海向侧面梳。'
        : '天气偏热，露出额头和耳侧更清爽。长发可扎起。';
    } else {
      style = longStyle ? 'shoulder' : 'natural';
      tip = longStyle ? '天气温和、风较小，齐肩发可以自然放下。'
        : '天气温和、风较小，顺着自然分缝梳理即可。';
    }
    if (person.age <= 12 && style.endsWith('Pony')) tip += ' 发圈松一点，活动更舒服。';
    return {name:hairstyles[style], tip};
  }

  const portraitUrl = './outfit-art/reference-character.webp';
  const anchors = {
    hair: {label:'发型', side:'right', x:327, y:79},
    top: {label:'内搭', side:'left', x:261, y:181},
    coat: {label:'外套', side:'right', x:327, y:155},
    bottom: {label:'下装', side:'left', x:247, y:264},
    shoes: {label:'鞋子', side:'right', x:313, y:493},
    umbrella: {label:'雨具', side:'right', x:362, y:276},
    scarf: {label:'配件', side:'left', x:275, y:130},
  };

  function drawCallouts(clothes, hair) {
    const pieces = [{part:'hair', name:hair.name}, ...clothes.pieces];
    return ['left', 'right'].map(side => {
      const labels = pieces.filter(({part}) => anchors[part].side === side).map(({part, name}) => {
        const {label, x, y} = anchors[part];
        const lines = name.match(/.{1,7}/gu);
        return {label, lines, targetX:x, targetY:y, boxHeight:32 + lines.length * 17};
      }).sort((a, b) => a.targetY - b.targetY);
      let floor = 12;
      for (const label of labels) {
        label.boxY = Math.max(floor, label.targetY - label.boxHeight / 2);
        floor = label.boxY + label.boxHeight + 8;
      }
      let limit = 516;
      for (const label of labels.slice().reverse()) {
        label.boxY = Math.min(label.boxY, limit - label.boxHeight);
        limit = label.boxY - 8;
      }

      const left = side === 'left';
      const boxX = left ? 11 : 408;
      const boxWidth = 141;
      return labels.map(({label, lines, targetX, targetY, boxY, boxHeight}) => {
        const centerY = boxY + boxHeight / 2;
        const startX = left ? boxX + boxWidth : boxX;
        const bendX = startX + (left ? 16 : -16);
        const textX = boxX + 12;
        const text = lines.map((line, index) =>
          '<tspan x="' + textX + '" y="' + (boxY + 33 + index * 17) + '">' + line + '</tspan>').join('');
        return '<g class="outfit-callout">' +
          '<path class="outfit-callout-line" d="M' + startX + ' ' + centerY + 'H' + bendX + 'L' + targetX + ' ' + targetY + '" marker-end="url(#outfit-arrow)"/>' +
          '<rect x="' + boxX + '" y="' + boxY + '" width="' + boxWidth + '" height="' + boxHeight + '" rx="10"/>' +
          '<text class="outfit-callout-kind" x="' + textX + '" y="' + (boxY + 15) + '">' + label + '</text>' +
          '<text class="outfit-callout-name">' + text + '</text></g>';
      }).join('');
    }).join('');
  }

  function drawPerson(clothes, hair) {
    const recommendation = clothes
      ? '。推荐发型为' + hair.name + '，推荐穿搭为' + clothes.pieces.map(piece => piece.name).join('、')
      : '';
    avatar.innerHTML =
      '<svg class="outfit-illustration" viewBox="0 0 560 530" role="img" aria-label="原图参考人物' + recommendation + '">' +
        '<defs><marker id="outfit-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto">' +
          '<path d="M0 0L10 5L0 10Z" fill="#94725a"/></marker></defs>' +
        '<image href="' + portraitUrl + '" x="184" y="7" width="192" height="519" />' +
        (clothes ? drawCallouts(clothes, hair) : '') +
      '</svg>';
  }

  function render() {
    const badge = get('outfit-weather');
    if (!conditions) {
      badge.textContent = '等待天气';
      if (profile) get('outfit-note').textContent = '请刷新天气，或切换为手动天气。';
      return;
    }
    const low = Math.round(conditions.low), high = Math.round(conditions.high);
    const temperature = low === high ? low + '℃' : low + '–' + high + '℃';
    badge.textContent = conditions.label + ' · ' + temperature;
    if (!profile) return;

    const clothes = chooseClothes(conditions, profile.age);
    const hair = chooseHair(conditions, profile);
    get('outfit-title').textContent = clothes.title + ' · ' + fitLabels[profile.gender];
    get('outfit-pieces').replaceChildren(...clothes.pieces.map(piece => {
      const element = document.createElement('li');
      element.textContent = piece.name;
      return element;
    }));
    const sizing = '选码参考 ' + profile.height + ' cm / ' + profile.weight + ' kg，具体尺码以品牌尺码表为准。';
    get('outfit-note').textContent = [...clothes.notes, sizing].join(' ');
    get('outfit-hair-result').hidden = false;
    get('outfit-hair-name').textContent = hair.name;
    get('outfit-hair-note').textContent = hair.tip;
    get('outfit-caption').textContent = '参考人物 · 箭头标注今日推荐';
    drawPerson(clothes, hair);
  }

  form.onsubmit = event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    profile = {
      gender:get('outfit-gender').value,
      age:get('outfit-age').valueAsNumber,
      height:get('outfit-height').valueAsNumber,
      weight:get('outfit-weight').valueAsNumber,
    };
    render();
  };
  drawPerson();
  return {
    updateWeather(data) {
      conditions = weatherForToday(data);
      render();
    },
  };
})();
