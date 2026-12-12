'use strict';

window.BalconyOutfit = (() => {
  const get = id => document.getElementById(id);
  const form = get('outfit-form');
  const avatar = get('outfit-avatar');
  let conditions;
  let profile;

  const palettes = {
    female: {top:'#eddbb9', outer:'#bc8370', outerShade:'#976557', pants:'#788674', hair:'#49352d', cut:'女款版型'},
    male: {top:'#efdfc2', outer:'#84957f', outerShade:'#63765f', pants:'#6b7a81', hair:'#47382e', cut:'男款版型'},
    neutral: {top:'#ead7af', outer:'#b58e6a', outerShade:'#8a6d56', pants:'#737f76', hair:'#4e3b31', cut:'中性版型'},
  };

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
    return {pieces, notes, title, layer, shortSleeves, shorts, rain, scarf:low <= 5};
  }

  const hairstyles = {
    lowPony: {
      name:'低马尾',
      back:'M124 76Q111 96 113 117Q116 139 135 149Q126 127 136 109L145 78Z',
      accent:'<path d="M119 102q8 3 15 1" stroke="#b98967" stroke-width="4" stroke-linecap="round"/>',
    },
    highPony: {
      name:'高马尾',
      back:'M145 45Q115 30 99 52Q87 74 105 110Q100 76 116 70Q128 65 142 75Z',
      accent:'<path d="M129 48q-6 5-7 12" stroke="#b98967" stroke-width="4" stroke-linecap="round"/>',
    },
    shoulder: {
      name:'齐肩披发',
      back:'M122 60C115 80 121 101 111 122Q126 133 145 122H175Q192 131 207 121Q197 106 201 81L192 62Z',
      accent:'<path d="M121 96q3 16-4 24m81-24q-3 16 3 24" fill="none" stroke="#a4856e" opacity=".45"/>',
    },
    neatPart: {
      name:'贴服侧分短发',
      front:'M122 77Q117 53 132 41Q152 26 176 34Q197 38 201 61L195 80L188 66Q165 66 149 46Q142 59 129 69L128 81Z',
    },
    crop: {
      name:'清爽短碎发',
      front:'M123 75L119 59L125 52L125 46L137 43L143 34L155 37L163 31L173 36L183 35L192 44L200 53L197 76L190 66L180 60L172 62L164 56L155 60L147 54L137 62L129 66L127 79Z',
    },
    natural: {name:'自然侧分短发'},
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
    return {...hairstyles[style], style, tip};
  }

  const atlasUrl = './outfit-art/storybook-heads.webp';
  const atlasOrder = ['lowPony', 'highPony', 'shoulder', 'neatPart', 'crop', 'natural'];
  let atlasSize;

  function drawCallouts(clothes, hair, width, height) {
    const anchors = {
      hair: {label:'发型', side:'right', x:310, y:64},
      top: {label:'内搭', side:'left', x:267, y:199},
      coat: {label:'外套', side:'right', x:337, y:195},
      bottom: {label:'下装', side:'left', x:246, y:clothes.shorts ? 273 : 326},
      shoes: {label:'鞋子', side:'right', x:316, y:389},
      umbrella: {label:'配件', side:'right', x:378, y:277},
      scarf: {label:'配件', side:'left', x:256, y:153},
    };
    const pieces = [{part:'hair', name:hair.name}, ...clothes.pieces];
    return ['left', 'right'].map(side => {
      const labels = pieces.filter(({part}) => anchors[part].side === side).map(({part, name}) => {
        const {label, x, y} = anchors[part];
        const lines = name.match(/.{1,8}/gu);
        const targetX = 280 + (x - 280) * width;
        const targetY = 404 + (y - 404) * height;
        return {label, lines, targetX, targetY, boxHeight:30 + lines.length * 14};
      }).sort((a, b) => a.targetY - b.targetY);
      let floor = 12;
      for (const label of labels) {
        label.boxY = Math.max(floor, label.targetY - label.boxHeight / 2);
        floor = label.boxY + label.boxHeight + 8;
      }
      let limit = 416;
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
          '<tspan x="' + textX + '" y="' + (boxY + 31 + index * 14) + '">' + line + '</tspan>').join('');
        return '<g class="outfit-callout">' +
          '<path class="outfit-callout-line" d="M' + startX + ' ' + centerY + 'H' + bendX + 'L' + targetX + ' ' + targetY + '" marker-end="url(#outfit-arrow)"/>' +
          '<rect x="' + boxX + '" y="' + boxY + '" width="' + boxWidth + '" height="' + boxHeight + '" rx="10"/>' +
          '<text class="outfit-callout-kind" x="' + textX + '" y="' + (boxY + 15) + '">' + label + '</text>' +
          '<text class="outfit-callout-name">' + text + '</text></g>';
      }).join('');
    }).join('');
  }

  function fallbackHead(hair) {
    const crown = hair.front || 'M121 74Q116 51 139 36Q164 23 188 41Q203 55 199 78L191 74Q188 57 170 51Q157 48 153 44Q146 61 129 66L127 80Z';
    return '<g transform="translate(280 18) scale(1.25) translate(-160 -23)" filter="url(#outfit-grain)">' +
      (hair.back ? '<path d="' + hair.back + '" fill="url(#outfit-hair)"/>' : '') + (hair.accent || '') +
      '<path d="M122 81C114 56 130 31 158 31C186 28 205 47 199 77L190 92L131 92Z" fill="url(#outfit-hair)"/>' +
      '<path d="M126 75q-11-3-8 9q2 9 10 7m63-16q11-3 9 9q-2 9-10 7" fill="#dfad8f"/>' +
      '<path d="M129 65Q130 54 145 45Q160 38 173 46Q189 49 192 66L191 84Q188 104 174 114Q159 122 146 114Q131 104 128 84Z" fill="url(#outfit-skin)" stroke="#a16d53" stroke-width=".8"/>' +
      '<ellipse cx="138" cy="91" rx="13" ry="9" fill="url(#outfit-blush)"/><ellipse cx="183" cy="91" rx="13" ry="9" fill="url(#outfit-blush)"/>' +
      '<path d="' + crown + '" fill="url(#outfit-hair)"/>' +
      '<path d="M128 58Q137 45 151 39m13-2q20 3 28 24m-66 1q8-9 16-12m32-10q12 4 17 14" fill="none" stroke="#b38f6d" stroke-width="1.1" opacity=".65" stroke-linecap="round"/>' +
      '<path d="M137 72q6-4 12-1m22-1q6-2 11 2" fill="none" stroke="#7b5949" stroke-width="1.4" stroke-linecap="round"/>' +
      '<path d="M138 80q5-4 11 0m22 0q6-4 11 0" fill="none" stroke="#49332b" stroke-width="1.5"/>' +
      '<ellipse cx="144.5" cy="80.3" rx="2" ry="2.7" fill="#49332b"/><ellipse cx="176" cy="80.3" rx="2" ry="2.7" fill="#49332b"/>' +
      '<path d="M159 83l-2 9q3 1 6-1m-10 9q7 5 14-1" fill="none" stroke="#a06451" stroke-width="1.35" stroke-linecap="round"/>' +
      '</g>';
  }

  function headIllustration(hair) {
    const cell = atlasOrder.indexOf(hair.style);
    if (!atlasSize || cell < 0) return fallbackHead(hair);
    const width = atlasSize.width / 3;
    const height = atlasSize.height / 2;
    const region = [width * (cell % 3), height * Math.floor(cell / 3), width, height].join(' ');
    return '<svg class="outfit-head-art" x="190" y="6" width="180" height="146" viewBox="' + region + '">' +
      '<image href="' + atlasUrl + '" width="' + atlasSize.width + '" height="' + atlasSize.height + '" />' +
      '</svg>';
  }

  function lowerClothes(clothes) {
    const hem = clothes.shorts ? 303 : 376;
    const trousers = 'M225 247Q278 265 335 247Q339 292 325 ' + hem + 'Q306 ' + (hem + 7) + ' 287 ' + hem + 'L280 289L273 ' + hem + 'Q254 ' + (hem + 7) + ' 235 ' + hem + 'Q222 293 225 247Z';
    return '<path d="M237 290L272 289L263 385L237 385Z M288 289L324 290L323 385L297 385Z" fill="url(#outfit-skin)"/>' +
      '<path d="M236 360L265 361L263 386L236 387Z M295 361L324 360L324 387L297 386Z" fill="#f5e7cb"/>' +
      '<path d="' + trousers + '" fill="url(#outfit-trousers)" stroke="#615c4e" stroke-width="1.25"/>' +
      '<path d="' + trousers + '" fill="url(#outfit-twill)"/>' +
      '<path d="M231 253Q256 261 280 258Q306 262 330 253M237 261Q237 276 253 277M323 261Q322 276 307 277M279 260L280 281' +
        'M244 287q7 5 13 4m54 0q8-2 13-6M241 ' + (hem - 5) + 'q12 5 24 1M293 ' + (hem - 4) + 'q13 4 26-1" fill="none" stroke="#eadaba" opacity=".52" stroke-width="1.25" stroke-linecap="round"/>' +
      '<path d="M235 376Q250 380 264 373Q267 380 273 384L273 399Q240 406 215 399Q210 395 215 389L231 384Z' +
        'M325 376Q309 380 296 373Q293 380 287 384L287 399Q320 406 345 399Q350 395 345 389L329 384Z" fill="#f2e6cd" stroke="#8d7763" stroke-width="1.3"/>' +
      '<path d="M216 395Q247 401 271 394m17 0q25 7 57 1M226 388Q238 386 250 381m60 0q12 5 24 7" fill="none" stroke="#927962" stroke-width="2.3" stroke-linecap="round"/>' +
      '<path d="M243 385l9 2m-5-6 9 2m50 2-9 2m5-6-9 2" stroke="#735c4e" opacity=".75" stroke-width="1.2" stroke-linecap="round"/>';
  }

  function innerTop(shortSleeves) {
    const cuff = shortSleeves ? 206 : 247;
    const outerLeft = shortSleeves ? 194 : 184;
    const outerRight = 560 - outerLeft;
    const top = 'M250 145Q229 150 211 158Q201 164 198 179L' + outerLeft + ' ' + cuff +
      'Q204 ' + (cuff + 9) + ' 216 ' + (cuff + 5) + 'L225 205Q222 231 226 257Q275 270 334 257Q338 232 335 205L344 ' + (cuff + 5) +
      'Q356 ' + (cuff + 9) + ' ' + outerRight + ' ' + cuff + 'L362 179Q359 164 349 158Q329 150 310 145Q298 168 280 170Q261 168 250 145Z';
    return '<path d="M199 189L226 198L207 255Q208 270 197 272Q190 270 188 264L190 255Z M361 189L334 198L353 255Q352 270 363 272Q370 270 372 264L370 255Z" fill="url(#outfit-skin)" stroke="#a6755a" stroke-width=".7"/>' +
      '<path d="M263 118H297L300 143Q291 156 280 156Q269 156 260 143Z" fill="url(#outfit-skin)"/>' +
      '<path d="' + top + '" fill="url(#outfit-knit)" stroke="#988164" stroke-width="1.25"/>' +
      '<path d="' + top + '" fill="url(#outfit-weave)"/>' +
      '<path d="M257 148Q265 166 280 171Q293 168 303 148M231 249Q273 260 329 249M228 237q13 6 25 6m55-1q12 0 21-4' +
        'M' + (outerLeft + 3) + ' ' + (cuff - 3) + 'q9 5 18 4M' + (outerRight - 21) + ' ' + (cuff + 1) + 'q9 1 18-4" fill="none" stroke="#8e7156" opacity=".5" stroke-width="1.3" stroke-linecap="round"/>';
  }

  function coatLayer(layer) {
    if (layer === 'none') return '';
    const heavy = layer === 'heavy';
    const hem = heavy ? 275 : layer === 'medium' ? 254 : 238;
    const cuff = heavy ? 252 : 248;
    const left = heavy ? 174 : 181;
    const panels = 'M253 139Q221 144 204 159Q191 169 187 195L' + left + ' ' + cuff +
      'Q190 ' + (cuff + 13) + ' 211 ' + (cuff + 7) + 'L225 206L219 ' + hem +
      'Q246 ' + (hem + 10) + ' 269 ' + (hem + 3) + 'L268 170Z M307 139Q339 144 356 159Q369 169 373 195L' + (560 - left) + ' ' + cuff +
      'Q370 ' + (cuff + 13) + ' 349 ' + (cuff + 7) + 'L335 206L341 ' + hem +
      'Q314 ' + (hem + 10) + ' 291 ' + (hem + 3) + 'L292 170Z';
    const stitching = heavy
      ? [171, 195, 219, 243, 265].map(y => 'M' + (y < 219 ? 226 : 222) + ' ' + (y - 4) +
        'q19 9 41 7M293 ' + (y + 3) + 'q22 2 42 -7').join(' ')
      : 'M224 164Q239 163 256 168M336 164Q320 163 304 168M225 222q16 7 29-2m52 0q13 9 29 2';
    return '<path d="' + panels + '" fill="url(#outfit-coat)" stroke="#836853" stroke-width="1.4"/>' +
      '<path d="' + panels + '" fill="url(#outfit-weave)"/>' +
      '<path d="' + stitching + '" fill="none" stroke="#f4dfbc" opacity=".57" stroke-width="' + (heavy ? '1.3' : '1.55') + '" stroke-linecap="round"/>' +
      '<path d="M251 140Q257 152 269 170Q251 166 233 164L238 145ZM309 140Q303 152 291 170Q309 166 327 164L322 145Z" fill="#f4ddba" stroke="#9b7960" stroke-width="1.2" opacity=".88"/>' +
      '<path d="M268 173v' + (hem - 176) + 'm24-' + (hem - 176) + 'v' + (hem - 176) +
        'M181 ' + (cuff - 3) + 'q12 8 29 6m140 0q16 2 28-6" fill="none" stroke="#f4dac0" opacity=".62" stroke-width="1.4" stroke-linecap="round"/>' +
      '<path d="M236 208Q248 211 254 204m52 0q6 7 18 4" fill="none" stroke="#765b49" opacity=".68" stroke-width="1.8" stroke-linecap="round"/>' +
      '<circle cx="300" cy="197" r="2" fill="#745742"/><circle cx="300" cy="216" r="2" fill="#745742"/>';
  }

  function weatherAccessories(clothes) {
    const scarf = clothes.scarf
      ? '<path d="M256 136Q280 146 305 135L310 151Q282 163 249 150Z" fill="url(#outfit-scarf)" stroke="#975b4b" stroke-width="1"/>' +
        '<path d="M285 154L303 194Q290 200 280 195L271 158Z" fill="url(#outfit-scarf)"/>' +
        '<path d="M254 143q22 13 51 0M280 179l15-4m-13 11 16-5m-15 12 18-5m-18 6 2 5m3-6 1 5m4-7 2 5m2-6 4 5" fill="none" stroke="#f0bc9d" stroke-width="1.2" opacity=".8"/>'
      : '';
    const umbrella = clothes.rain
      ? '<g transform="translate(369 266) rotate(-13)"><path d="M0 -23V64Q0 76 8 74Q15 72 12 66" fill="none" stroke="#765b4a" stroke-width="2.6" stroke-linecap="round"/>' +
        '<path d="M0-25Q9-1 14 28Q8 23 0 28Q-7 24-13 28Q-8-2 0-25Z" fill="url(#outfit-umbrella)" stroke="#875e4f" stroke-width="1.2"/>' +
        '<path d="M0-24Q1 5 6 25m-14-8q9-3 19 0" fill="none" stroke="#f1d4a9" opacity=".74" stroke-width="1.2"/></g>'
      : '';
    return {scarf, umbrella};
  }

  function drawPerson(person, clothes, hair) {
    const palette = palettes[person.gender];
    const height = Math.max(.68, Math.min(1.03, person.height / 168));
    const width = Math.max(.78, Math.min(1.22, (person.weight / person.height) / .36));
    const pantsLight = clothes.shorts ? '#89a3b9' : palette.pants;
    const pantsDark = clothes.shorts ? '#536e88' : '#4e5650';
    const {scarf, umbrella} = weatherAccessories(clothes);

    avatar.innerHTML =
      '<svg class="outfit-illustration" viewBox="0 0 560 428" role="img" aria-label="人物穿搭示意，发型为' + hair.name +
      '，箭头标出' + clothes.pieces.map(piece => piece.name).join('、') + '" xmlns="http://www.w3.org/2000/svg">' +
        '<defs>' +
          '<marker id="outfit-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5.5" markerHeight="5.5" orient="auto"><path d="M0 0L8 4L0 8Z" fill="#94725a"/></marker>' +
          '<radialGradient id="outfit-wash"><stop stop-color="#f9edcf"/><stop offset=".72" stop-color="#e9cba2" stop-opacity=".48"/><stop offset="1" stop-color="#e9cba2" stop-opacity="0"/></radialGradient>' +
          '<radialGradient id="outfit-blush"><stop stop-color="#d7816c" stop-opacity=".54"/><stop offset="1" stop-color="#d7816c" stop-opacity="0"/></radialGradient>' +
          '<linearGradient id="outfit-skin" x2="88%" y2="100%"><stop stop-color="#f9dfb8"/><stop offset=".60" stop-color="#e9ba95"/><stop offset="1" stop-color="#d59679"/></linearGradient>' +
          '<linearGradient id="outfit-hair" x2="69%" y2="100%"><stop stop-color="#89684f"/><stop offset="1" stop-color="' + palette.hair + '"/></linearGradient>' +
          '<linearGradient id="outfit-knit" x2="100%" y2="100%"><stop stop-color="#f9eed5"/><stop offset=".53" stop-color="' + palette.top + '"/><stop offset="1" stop-color="#cba980"/></linearGradient>' +
          '<linearGradient id="outfit-coat" x2="84%" y2="100%"><stop stop-color="' + palette.outer + '"/><stop offset=".57" stop-color="' + palette.outer + '"/><stop offset="1" stop-color="' + palette.outerShade + '"/></linearGradient>' +
          '<linearGradient id="outfit-trousers" x2="84%" y2="100%"><stop stop-color="' + pantsLight + '"/><stop offset="1" stop-color="' + pantsDark + '"/></linearGradient>' +
          '<linearGradient id="outfit-scarf" x2="88%" y2="100%"><stop stop-color="#cf8e76"/><stop offset="1" stop-color="#a96a56"/></linearGradient>' +
          '<linearGradient id="outfit-umbrella" x2="100%" y2="100%"><stop stop-color="#e2a877"/><stop offset="1" stop-color="#9b654f"/></linearGradient>' +
          '<pattern id="outfit-weave" width="9" height="10" patternUnits="userSpaceOnUse"><path d="M1 0q3 2 0 5m4-1q4 3 0 6M7 0l1 3" fill="none" stroke="#fff4db" opacity=".23" stroke-width=".75"/></pattern>' +
          '<pattern id="outfit-twill" width="7" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(11)"><path d="M0 0v6m4-2v5" stroke="#e5dcc4" opacity=".18" stroke-width=".8"/></pattern>' +
          '<filter id="outfit-grain" x="-5%" y="-5%" width="110%" height="110%" color-interpolation-filters="sRGB">' +
            '<feTurbulence type="fractalNoise" baseFrequency=".55" numOctaves="3" seed="7" result="fibers"/>' +
            '<feColorMatrix in="fibers" type="matrix" values="0 0 0 0 .43 0 0 0 0 .33 0 0 0 0 .25 .21 .20 .19 0 -.22" result="grain"/>' +
            '<feComposite in="grain" in2="SourceAlpha" operator="in" result="paper"/>' +
            '<feBlend in="SourceGraphic" in2="paper" mode="multiply"/>' +
          '</filter>' +
        '</defs>' +
        '<path d="M149 170Q142 85 197 55Q264 16 330 51Q404 76 405 162Q413 255 383 342Q366 406 281 416Q204 411 173 357Q139 296 149 170Z" fill="url(#outfit-wash)" filter="url(#outfit-grain)"/>' +
        '<ellipse cx="280" cy="404" rx="100" ry="9" fill="#957858" opacity=".14"/>' +
        '<g transform="translate(280 404) scale(' + width + ' ' + height + ') translate(-280 -404)">' +
          '<g filter="url(#outfit-grain)">' + lowerClothes(clothes) + innerTop(clothes.shortSleeves) + coatLayer(clothes.layer) + scarf + '</g>' +
          headIllustration(hair) + umbrella +
        '</g>' + drawCallouts(clothes, hair, width, height) +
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
    const palette = palettes[profile.gender];
    get('outfit-title').textContent = clothes.title + ' · ' + palette.cut;
    get('outfit-pieces').replaceChildren(...clothes.pieces.map(piece => {
      const element = document.createElement('li');
      element.textContent = piece.name;
      return element;
    }));
    get('outfit-note').textContent = clothes.notes.join(' ') || '按今天的气温与降水情况搭配。';
    get('outfit-hair-result').hidden = false;
    get('outfit-hair-name').textContent = hair.name;
    get('outfit-hair-note').textContent = hair.tip;
    get('outfit-caption').textContent = clothes.title + ' · 人物穿搭示意';
    drawPerson(profile, clothes, hair);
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
  const previewWeather = {low:19, high:19, humidity:60, rain:false, windy:false};
  const previewPerson = {gender:'neutral', age:25, height:168, weight:60};
  function drawPreview() {
    drawPerson(previewPerson, chooseClothes(previewWeather, previewPerson.age), chooseHair(previewWeather, previewPerson));
  }
  drawPreview();
  const atlasImage = new Image();
  atlasImage.onload = () => {
    atlasSize = {width:atlasImage.naturalWidth, height:atlasImage.naturalHeight};
    if (profile && conditions) render();
    else drawPreview();
  };
  atlasImage.src = atlasUrl;
  return {
    updateWeather(data) {
      conditions = weatherForToday(data);
      render();
    },
  };
})();
