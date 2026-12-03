'use strict';

window.BalconyOutfit = (() => {
  const get = id => document.getElementById(id);
  const form = get('outfit-form');
  const avatar = get('outfit-avatar');
  let conditions;
  let profile;

  const palettes = {
    female: {top:'#ead4ad', outer:'#b96e58', pants:'#3a5156', hair:'#302b28', cut:'女款版型'},
    male: {top:'#e8dcc5', outer:'#3f7169', pants:'#3c4b62', hair:'#312b27', cut:'男款版型'},
    neutral: {top:'#ebdcad', outer:'#647889', pants:'#3e5654', hair:'#3c302a', cut:'中性版型'},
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
    return {...hairstyles[style], tip};
  }

  function drawCallouts(clothes, hair, bodyWidth, height) {
    const anchors = {
      hair: {label:'发型', side:'right', x:188, y:51, offset:-3},
      top: {label:'内搭', side:'left', x:159, y:164, offset:1},
      coat: {label:'外套', side:'right', x:196, y:155, offset:-12},
      bottom: {label:'下装', side:'left', x:140, y:clothes.shorts ? 240 : 263, offset:0},
      shoes: {label:'鞋子', side:'right', x:186, y:323, offset:0},
      umbrella: {label:'配件', side:'right', x:229, y:237, offset:0},
      scarf: {label:'配件', side:'left', x:145, y:120, offset:-22},
    };
    const pieces = [{part:'hair', name:hair.name}, ...clothes.pieces];
    return pieces.map(({part, name}) => {
      const anchor = anchors[part];
      const targetX = 160 + (anchor.x - 160) * bodyWidth;
      const targetY = 334 + (anchor.y - 334) * height;
      const left = anchor.side === 'left';
      const boxX = left ? -86 : 278;
      const boxWidth = 128;
      const centerY = targetY + anchor.offset;
      const lines = name.length > 8 ? ['轻薄防风', '防泼水外套'] : [name];
      const boxHeight = 25 + lines.length * 16;
      const boxY = centerY - boxHeight / 2;
      const startX = left ? boxX + boxWidth : boxX;
      const bendX = targetX + (left ? -24 : 24);
      const textX = boxX + 10;
      const text = lines.map((line, index) =>
        `<tspan x="${textX}" y="${boxY + 30 + index * 16}">${line}</tspan>`).join('');
      return `<g class="outfit-callout">
        <path class="outfit-callout-line" d="M${startX} ${centerY} H${bendX} L${targetX} ${targetY}"
          marker-end="url(#outfit-arrow)"/>
        <rect x="${boxX}" y="${boxY}" width="${boxWidth}" height="${boxHeight}" rx="9"/>
        <text class="outfit-callout-kind" x="${textX}" y="${boxY + 14}">${anchor.label}</text>
        <text class="outfit-callout-name">${text}</text>
      </g>`;
    }).join('');
  }

  function drawPerson(person, clothes, hair) {
    const palette = palettes[person.gender];
    const height = Math.max(.68, Math.min(1.03, person.height / 168));
    const bodyWidth = Math.max(.78, Math.min(1.22, (person.weight / person.height) / .36));
    const pantsHem = clothes.shorts ? 252 : 316;
    const sleeveEnd = clothes.shortSleeves ? 163 : 214;
    const hasCoat = clothes.layer !== 'none';
    const heavy = clothes.layer === 'heavy';
    const coatHem = heavy ? 237 : 224;
    const coatDetails = heavy
      ? '<path d="M118 165Q132 173 149 169M117 187Q132 195 150 191M117 209Q134 215 151 212 M171 169Q188 173 202 165M170 191Q188 195 203 187M169 212Q186 215 203 209" fill="none" stroke="#d5e3da" opacity=".45"/>'
      : '<path d="M121 195L141 187M199 195L179 187M120 199L140 191M200 199L180 191" fill="none" stroke="#dae5d7" opacity=".58"/>';
    const coat = hasCoat ? `
      <path d="M137 121C126 125 111 131 104 143C98 155 95 181 91 207Q98 215 111 214L125 169
        L120 ${coatHem}Q138 ${coatHem+4} 153 ${coatHem-1}L150 148Z"
        fill="url(#outfit-coat)" stroke="#3c5552" stroke-width="1.2"/>
      <path d="M183 121C194 125 209 131 216 143C222 155 225 181 229 207Q222 215 209 214L195 169
        L200 ${coatHem}Q182 ${coatHem+4} 167 ${coatHem-1}L170 148Z"
        fill="url(#outfit-coat)" stroke="#3c5552" stroke-width="1.2"/>
      <path d="M137 121Q141 133 150 149L128 139L126 127Z M183 121Q179 133 170 149L192 139L194 127Z"
        fill="${palette.outer}" stroke="#526861" stroke-width="1.1"/>
      <path d="M151 149L154 ${coatHem-2} M169 149L166 ${coatHem-2}" stroke="#edf2db" opacity=".72" stroke-width="1.1"/>
      <path d="M92 203Q102 211 112 209 M208 209Q218 211 228 203" fill="none" stroke="#e6eee2" opacity=".65" stroke-width="2.3"/>
      ${coatDetails}
    ` : '';
    const umbrella = clothes.rain ? `
      <g transform="translate(225 232) rotate(13)">
        <path d="M0 -15V59Q0 69 8 68Q13 67 12 62" fill="none" stroke="#50605b" stroke-width="2.4" stroke-linecap="round"/>
        <path d="M0 -17L12 27Q6 24 0 28Q-7 24 -12 27Z" fill="url(#outfit-umbrella)" stroke="#905940" stroke-width="1.2"/>
        <path d="M0 -17L5 26M-8 19L8 19" stroke="#f3b383" stroke-width="1" opacity=".75"/>
      </g>` : '';
    const scarf = clothes.scarf ? `
      <path d="M139 112Q158 122 182 110L185 124Q169 134 139 127Z" fill="#ce835e" stroke="#a85b45" stroke-width="1"/>
      <path d="M169 126L176 156L162 159L156 129Z" fill="#ce835e"/>
      <path d="M160 146L175 143M162 154L176 151" stroke="#f4c19d" stroke-width="2"/>
    ` : '';
    const hairCrown = hair.front || 'M122 72Q116 49 138 37Q164 21 189 42Q204 55 198 78L191 73Q188 56 170 52Q157 48 153 44Q146 60 129 66L127 78Z';

    avatar.innerHTML = `
      <svg viewBox="-96 0 512 368" role="img"
        aria-label="人物穿搭示意，发型为${hair.name}，箭头标出${clothes.pieces.map(piece => piece.name).join('、')}"
        xmlns="http://www.w3.org/2000/svg">
        <defs>
          <marker id="outfit-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0 0 L8 4 L0 8 Z" fill="#3b6959"/>
          </marker>
          <radialGradient id="outfit-halo"><stop stop-color="#fff9e9"/><stop offset="1" stop-color="#d8e8dc"/></radialGradient>
          <linearGradient id="outfit-skin" x1="0%" x2="100%" y1="0%" y2="100%">
            <stop stop-color="#ffe2bd"/><stop offset=".55" stop-color="#efbd94"/><stop offset="1" stop-color="#d99471"/>
          </linearGradient>
          <linearGradient id="outfit-hair" x1="0%" x2="80%" y1="0%" y2="100%">
            <stop stop-color="#655045"/><stop offset="1" stop-color="${palette.hair}"/>
          </linearGradient>
          <linearGradient id="outfit-knit" x1="0%" x2="100%" y1="0%" y2="100%">
            <stop stop-color="#fff5db"/><stop offset=".62" stop-color="${palette.top}"/><stop offset="1" stop-color="#c9b18e"/>
          </linearGradient>
          <linearGradient id="outfit-coat" x1="0%" x2="100%" y1="0%" y2="100%">
            <stop stop-color="${palette.outer}"/><stop offset=".47" stop-color="${palette.outer}"/><stop offset="1" stop-color="#41575a"/>
          </linearGradient>
          <linearGradient id="outfit-trousers" x1="0%" x2="100%" y1="0%" y2="100%">
            <stop stop-color="#64827a"/><stop offset=".42" stop-color="${palette.pants}"/><stop offset="1" stop-color="#283c3e"/>
          </linearGradient>
          <linearGradient id="outfit-umbrella" x1="0%" x2="100%">
            <stop stop-color="#e9a276"/><stop offset="1" stop-color="#ad624c"/>
          </linearGradient>
        </defs>
        <circle cx="160" cy="164" r="125" fill="url(#outfit-halo)"/>
        <circle cx="160" cy="164" r="114" fill="none" stroke="#fbfcf4" stroke-width="1.4"/>
        <path d="M69 105v14m-7-7h14M245 95v12m-6-6h12M82 273v10m-5-5h10" stroke="#fffdf3" stroke-width="2" stroke-linecap="round"/>
        <ellipse cx="160" cy="337" rx="88" ry="10" fill="#6e8d79" opacity=".22"/>
        <g transform="translate(160 334) scale(${bodyWidth} ${height}) translate(-160 -334)">
          <path d="M130 ${pantsHem-10} L130 319 L148 319 L151 ${pantsHem-10}Z M170 ${pantsHem-10} L172 319 L190 319 L189 ${pantsHem-10}Z"
            fill="url(#outfit-skin)"/>
          <path d="M125 204Q161 214 195 204L193 ${pantsHem}Q181 ${pantsHem+3} 169 ${pantsHem}
            L160 235L151 ${pantsHem}Q138 ${pantsHem+3} 126 ${pantsHem}Z"
            fill="url(#outfit-trousers)" stroke="#304947" stroke-width="1.3"/>
          <path d="M133 218Q133 228 144 231 M187 218Q187 228 176 231 M159 217V233
            M135 245L134 ${pantsHem-4} M185 245L186 ${pantsHem-4}" fill="none" stroke="#b8cec0" opacity=".45" stroke-width="1"/>
          <path d="M131 310L146 310Q149 317 153 322L153 331H110Q106 323 116 321L126 317Z
            M174 310L189 310L195 317L204 321Q213 324 210 331H167V322Z"
            fill="#f6efe0" stroke="#455e59" stroke-width="1.4"/>
          <path d="M111 329H151M169 329H209M124 320l11 3M196 320l-11 3" fill="none" stroke="#6e8b7b" stroke-width="2.4" stroke-linecap="round"/>
          <path d="M105 ${clothes.shortSleeves && !hasCoat ? 156 : 205} Q101 185 97 216Q96 231 104 234Q112 235 113 218L122 156Z
            M198 156L207 218Q208 235 216 234Q224 231 223 216L215 ${clothes.shortSleeves && !hasCoat ? 156 : 205}Z" fill="url(#outfit-skin)"/>
          <path d="M145 101H175L178 127Q160 142 142 127Z" fill="url(#outfit-skin)"/>
          <path d="M135 123Q160 141 185 123Q204 131 210 139L220 ${sleeveEnd}
            Q208 ${sleeveEnd+7} 197 ${sleeveEnd+2}L190 167L193 214Q160 223 127 214L130 167
            L123 ${sleeveEnd+2}Q112 ${sleeveEnd+7} 100 ${sleeveEnd}L110 139Q116 130 135 123Z"
            fill="url(#outfit-knit)" stroke="#a99374" stroke-width="1.1"/>
          <path d="M139 126Q160 145 181 126M130 209Q160 216 190 209M138 178q12 6 18 3m9-13q12 5 19-1"
            fill="none" stroke="#aa9274" opacity=".57" stroke-width="1.6" stroke-linecap="round"/>
          ${coat}${scarf}
          ${hair.back ? `<path d="${hair.back}" fill="url(#outfit-hair)"/>` : ''}
          ${hair.accent || ''}
          <path d="M122 81C113 55 130 31 158 31C186 27 204 47 199 77L190 91L131 92Z" fill="url(#outfit-hair)"/>
          <ellipse cx="127" cy="80" rx="7" ry="10" fill="#ecb38d"/>
          <ellipse cx="193" cy="80" rx="7" ry="10" fill="#ecb38d"/>
          <path d="M129 67Q130 52 143 45Q154 39 166 43Q188 47 192 66V83
            Q189 104 175 114Q160 122 145 114Q131 104 128 84Z" fill="url(#outfit-skin)"/>
          <path d="${hairCrown}" fill="url(#outfit-hair)"/>
          <path d="M128 56Q139 43 151 40M166 37Q184 39 191 56" fill="none" stroke="#a4856e" stroke-width="1.6" opacity=".55" stroke-linecap="round"/>
          <path d="M138 72q5-3 10-1M172 71q5-2 10 1" fill="none" stroke="#755649" stroke-width="1.6" stroke-linecap="round"/>
          <path d="M138 79q5-4 11 0M171 79q6-4 11 0" fill="none" stroke="#3a3029" stroke-width="1.6" stroke-linecap="round"/>
          <circle cx="144" cy="79.5" r="1.9" fill="#3a3029"/><circle cx="176" cy="79.5" r="1.9" fill="#3a3029"/>
          <path d="M160 80l-2 10q2 2 5 0M153 98q7 5 14-1" fill="none" stroke="#a36856" stroke-width="1.4" stroke-linecap="round"/>
          <ellipse cx="138" cy="91" rx="5.5" ry="2.8" fill="#d98777" opacity=".3"/>
          <ellipse cx="182" cy="91" rx="5.5" ry="2.8" fill="#d98777" opacity=".3"/>
          ${umbrella}
        </g>
        ${drawCallouts(clothes, hair, bodyWidth, height)}
      </svg>`;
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
  drawPerson(previewPerson, chooseClothes(previewWeather, previewPerson.age), chooseHair(previewWeather, previewPerson));
  return {
    updateWeather(data) {
      conditions = weatherForToday(data);
      render();
    },
  };
})();
