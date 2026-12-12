'use strict';
const $=id=>document.getElementById(id);
const hosted = window.BalconyGithubCamera?.enabled === true;
let items=[],predictions=[],presets={},imageBase64=null,liveWeather=null,selected=null,busy=false,calculation=0;
window.formatMinutes=value=>value===null||value===undefined?'暂无法估时':value<60?`${value}分钟`:`${Math.floor(value/60)}小时${value%60?value%60+'分':''}`;
const seasons={spring:{name:'春季',text:'晴暖干燥时，分批清洗可水洗的换季外套、卫衣和厚睡衣。阴雨潮湿时先洗内衣袜子与薄打底，厚衣等天气转好。'},summer:{name:'夏季',text:'优先及时清洗汗湿T恤、短裤和运动服。闷热或雷阵雨时少量洗，准备避雨空间；深色印花衣物避免久晒。'},autumn:{name:'秋季',text:'干燥晴天适合牛仔裤、卫衣、可水洗夹克与夏衣收纳前清洗。连阴雨时先洗薄长袖、内衣和轻薄睡衣。'},winter:{name:'冬季',text:'干燥晴天尽早洗保暖内衣与抓绒。湿冷雨雪天先洗必需小件，厚衣和大件需要更长窗口或按洗标烘干。'}};
const month=Number(new Intl.DateTimeFormat('en',{timeZone:'Asia/Shanghai',month:'numeric'}).format(new Date()));
const currentSeason=month>=3&&month<=5?'spring':month>=6&&month<=8?'summer':month>=9&&month<=11?'autumn':'winter';
function setSeason(key){document.querySelectorAll('[data-season]').forEach(b=>b.classList.toggle('active',b.dataset.season===key));$('season-text').textContent=seasons[key].text;}
document.querySelectorAll('[data-season]').forEach(b=>b.onclick=()=>setSeason(b.dataset.season));setSeason(currentSeason);$('season-current').textContent=seasons[currentSeason].name;
async function api(path,body){if(hosted)return window.BalconyPagesEngine.api(path,body);const response=await fetch(path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});const data=await response.json();if(!response.ok)throw new Error(data.error||'服务响应异常');return data;}
const colorMap={'黑':'#273331','深蓝':'#344958','蓝':'#426784','灰':'#999f9c','白':'#f1eee1','米':'#d4c7a9','粉':'#c5988d','红':'#a85b4c','绿':'#6e9379','黄':'#c3a260','紫':'#928198','棕':'#a18d73','深色':'#343d39'};
function colorFor(text,index){const words=text.split(/[、，,和]/).map(x=>x.trim()).filter(Boolean);const chosen=words[index%Math.max(1,words.length)]||text;const primary = Object.keys(colorMap).filter(key => chosen.includes(key))
  .sort((a, b) => chosen.indexOf(a) - chosen.indexOf(b) || b.length - a.length)[0];
return colorMap[primary] || '#8caa95';}
function kindFor(category, description) {
  const kinds = {
    袜子: ['sock','socks'], 内衣: ['underwear','underwear'], 内裤: ['underwear','underwear'],
    毛巾: ['towel','towel'], 床单: ['sheet','sheet'], 被套: ['sheet','duvet'],
    长裤: ['pants','pants'], 牛仔裤: ['pants','jeans'], 短裤: ['shorts','shorts'],
    连衣裙: ['dress','skirt'], 裙子: ['skirt','skirt'], T恤: ['shirt','cotton_tshirt'],
    衬衫: ['long_top','shirt'], 外套: ['long_top','light_jacket'],
    长袖上衣: ['long_top','long_top'], 卫衣: ['long_top','hoodie'],
  };
  if (category === '裤子') {
    if (description.includes('短裤')) return kinds.短裤;
    return description.includes('牛仔') ? kinds.牛仔裤 : kinds.长裤;
  }
  if (category === '上衣') {
    if (description.includes('短袖')) return kinds.T恤;
    if (description.includes('卫衣')) return kinds.卫衣;
    return kinds.长袖上衣;
  }
  return Object.hasOwn(kinds, category) ? kinds[category] : ['unknown','unknown'];
}

function fromRecognition(result) {
  let id = 1;
  items = [];
  for (const record of result.items || []) {
    const count = Math.min(30, Math.max(1, Number(record.count) || 1));
    const description = record.description || '';
    const [kind, preset] = kindFor(record.category, description);
    const unit = record.unit || (kind === 'sock' && /一双|一对/.test(description) ? '双' : '只');
    const category = record.category === '裤子'
      ? ({shorts: '短裤', jeans: '牛仔裤', pants: '长裤'}[preset] || record.category)
      : record.category;
    for (let i = 0; i < count && items.length < 40; i++) {
      items.push({
        id: id++, category, description, unit,
        uncertain: record.uncertain || category === '无法判断',
        color: record.color || '', hex: colorFor(record.color || '', i),
        kind, preset, size: 'M',
      });
    }
  }
  selected = items[0]?.id ?? null;
  predictions = [];
  $('total-note').textContent='模型识别清单 · 可人工修正';
  $('result-source').textContent=(result.saved_result?'已保存的真实识别结果':'本次实时识别')+' · '+(result.model||'视觉 AI');
  $('capture-status').textContent=(result.saved_result?'已载入上次 API 结果，未重复调用。':'识别成功，已自动生成数字孪生。')+(result.uncertain?'存在遮挡或不确定内容，请核对。':'')+(result.note||'');
  BalconyScene.update(items);renderItems();window.selectGarment(selected);BalconyDrying.load(result.batch_id, items);calculate();}
window.selectGarment=id=>{selected=id;BalconyScene.select(id);document.querySelectorAll('.item').forEach(el=>el.classList.toggle('selected',Number(el.dataset.id)===id));};
function renderItems() {
  const socks = items.filter(item => item.kind === 'sock');
  const pairs = socks.filter(item => item.unit === '双').length;
  const countParts = [ (items.length - socks.length) + '件衣物' ];
  if (pairs) countParts.push(pairs + '双袜子');
  if (socks.length > pairs) countParts.push((socks.length - pairs) + '只袜子');
  $('total').textContent = countParts.join(' · ');
  const fragment=document.createDocumentFragment();for(const item of items){const row=document.createElement('div');row.className='item'+(selected===item.id?' selected':'');row.dataset.id=item.id;const icon=document.createElement('span');icon.className='item-icon';icon.style.color=item.hex;const iconShapes={pants:'M5 2H19L21 29H14L12 12L10 29H3Z',shorts:'M4 4H20L22 21H14L12 13L10 21H2Z',sock:'M7 2H16V18L21 23L18 29H8L5 24Z',underwear:'M3 6H21L18 18L14 25H10L6 18Z',shirt:'M8 3L3 6L0 12L5 15L7 12V28H17V12L19 15L24 12L21 6L16 3L14 6H10Z',long_top:'M8 3L3 6L0 24L5 25L7 13V28H17V13L19 25L24 24L21 6L16 3L14 6H10Z',sheet:'M2 2H22V29H2Z',towel:'M5 2H19V29H5Z',dress:'M8 2L3 7L6 12L9 11L3 29H21L15 11L18 12L21 7L16 2Z',skirt:'M7 3H17L23 28H1Z'};icon.innerHTML='<svg viewBox="0 0 24 32" width="22" height="30" aria-hidden="true"><path d="'+(iconShapes[item.kind]||iconShapes.towel)+'" fill="currentColor" stroke="#658471" stroke-width=".5"/></svg>';
const title=document.createElement('div');title.className='item-title';const name=document.createElement('strong');name.textContent=`${String(item.id).padStart(2,'0')} ${item.category}`;const sub=document.createElement('small');sub.textContent = [item.color, item.kind === 'sock' ? '按' + item.unit + '计' : '',
  item.uncertain ? '待核对' : ''].filter(Boolean).join(' · ');
sub.title = item.description;
if (item.uncertain) row.classList.add('uncertain');title.append(name,sub);title.onclick=()=>window.selectGarment(item.id);
const preset=document.createElement('select');preset.setAttribute('aria-label',`衣物${item.id}类别参数`);for(const [key,[label,hours]]of Object.entries(presets)){const option=new Option(`${label} · ${hours}h`,key);preset.add(option);}preset.value=item.preset;preset.onchange=()=>{item.preset=preset.value;const map={cotton_tshirt:'shirt',shirt:'long_top',long_top:'long_top',sports_top:'shirt',pants:'pants',jeans:'pants',shorts:'shorts',hoodie:'long_top',light_jacket:'long_top',socks:'sock',underwear:'underwear',towel:'towel',skirt:'skirt',sheet:'sheet',duvet:'sheet',unknown:'unknown'};item.kind=map[item.preset];item.uncertain=false;if(item.kind==='sock'&&!['双','只'].includes(item.unit))item.unit='只';item.category=presets[item.preset][0].replace('（默认）','');refreshGarments();};
const size=document.createElement('select');size.setAttribute('aria-label',`衣物${item.id}尺码`);['S','M','L','XL'].forEach(s=>size.add(new Option(s,s)));size.value=item.size;size.onchange=()=>{item.size=size.value;BalconyDrying.syncItems(items);calculate();};
const estimate=document.createElement('div');estimate.className='estimate';estimate.id='estimate-'+item.id;estimate.textContent='计算中…';const remove = document.createElement('button');
remove.className = 'remove-item subtle';
remove.textContent = '×';
remove.setAttribute('aria-label', '移除衣物 ' + item.id);
remove.onclick = () => {
  items = items.filter(garment => garment.id !== item.id);
  if (selected === item.id) selected = items[0]?.id ?? null;
  refreshGarments();
};
row.append(icon,title,preset,size,estimate,remove);fragment.append(row);}$('items').replaceChildren(fragment);}
function refreshGarments() {
  BalconyScene.update(items);
  renderItems();
  window.selectGarment(selected);
  BalconyDrying.syncItems(items);
  calculate();
}

$('add-garment').onclick = () => {
  if (items.length >= 40) return;
  const id = Math.max(0, ...items.map(item => item.id)) + 1;
  items.push({id, category:'待分类衣物', unit:'件', description:'手动补录',
    uncertain:true, color:'', hex:'#8caa95', kind:'unknown', preset:'unknown', size:'M'});
  selected = id;
  refreshGarments();
  $('items').querySelector('[data-id="' + id + '"]').scrollIntoView({block:'nearest'});
};

function settings(){return {wind_m_s:Number($('local-wind').value),solar_access:Number($('solar').value),spin:$('spin').value,hanging:$('hanging').value,sheltered:$('sheltered').value==='true'};}
function applyPredictions(data){predictions=data.results.filter(i=>i.id>0);for(const p of predictions){const el=$('estimate-'+p.id);if(!el)continue;el.textContent=p.status==='predicted_complete'?'预计进度已满':formatMinutes(p.display_minutes);const sub=document.createElement('small');sub.textContent=p.status==='rain_exposure'?'可能淋雨，请先收衣':p.status==='outside_model_range'||p.status==='freezing_surface'?'环境超出模型范围':p.status==='not_complete_within_available_horizon'?'预报窗口内预计未干':p.estimated_finish?'预计 '+new Date(p.estimated_finish).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})+' 可检查':'待校准估算';el.append(sub);}BalconyScene.estimates(predictions);BalconyDrying.updateRates(predictions);$('prediction-mode').textContent=data.weather_mode;recommend(data.results.filter(i=>i.id<0));}
async function calculate(){const version=++calculation;if(!items.length){$('items').textContent='清单为空，可重新识别或补录衣物。';if(!hosted){$('calculate').disabled=false;$('prediction-mode').textContent='待计算';return}}$('calculate').disabled=true;$('prediction-mode').textContent='计算中…';try{const reference=[{id:-1,preset:'cotton_tshirt',size:'M'},{id:-2,preset:'jeans',size:'M'},{id:-3,preset:'underwear',size:'M'},{id:-4,preset:'sheet',size:'M'}];const progress = BalconyDrying.levels();const trackedItems = items.map(item => ({...item, progress:progress[item.id]}));const data=await api('/api/predict',{items:[...trackedItems,...reference],mode:$('mode').value,settings:settings(),current:{temperature_c:Number($('temperature').value),humidity_pct:Number($('humidity').value),weather:$('condition').value}});if(version!==calculation)return;applyPredictions(data);}catch(error){if(version!==calculation)return;$('prediction-mode').textContent='预测未完成';BalconyDrying.pause();for(const item of items){const el=$('estimate-'+item.id);if(el)el.textContent='暂无法估时'}BalconyScene.estimates(items.map(i=>({id:i.id,display_minutes:null})));$('weather-warning').textContent=error.message;$('recommend-title').textContent='等待有效天气';$('recommend-text').textContent='请重试天气或选择手动环境。';$('recommend-tags').replaceChildren();$('risk').textContent='';}finally{if(version===calculation)$('calculate').disabled=false;}}
function recommend(reference){const light=reference.find(r=>r.id===-1),thick=reference.find(r=>r.id===-2),small=reference.find(r=>r.id===-3);const t=Number($('temperature').value),rh=Number($('humidity').value);const rain=$('condition').value==='rain';let title,text,tags;
if(small?.hours===null){title='先改善晾晒条件';text='当前可能淋雨、温度超出模型范围，或预报窗口不足以完成干燥。必洗小件应安排避雨与通风空间。';tags=['少量必洗小件'];}
else if(thick?.hours!==null&&thick?.hours<=10&&rh<75&&!rain){title='有条件安排较厚衣物';text=`同条件牛仔裤模型约${formatMinutes(thick.display_minutes)}。可分批洗长裤、卫衣或可水洗外套，并给每件衣物留出通风空间。`;tags=['牛仔裤','换季衣物','可水洗外套'];}
else if(light?.hours!==null&&light?.hours<=8){title='优先洗轻薄、常穿的衣物';text=`同条件棉T恤模型约${formatMinutes(light.display_minutes)}。薄上衣、衬衫与小件更容易安排；厚衣与大件建议另留充足时间。`;tags=['T恤 / 薄长袖','衬衫','内衣袜子'];}
else{title='小批量洗，优先必需小件';text='偏冷、偏湿或通风不足时干燥可能较慢。先洗内衣袜子和轻薄衣物，厚重衣物等待更好的窗口。';tags=['内衣袜子','薄打底','少量分批'];}
$('recommend-title').textContent=title;$('recommend-text').textContent=text;$('recommend-tags').replaceChildren(...tags.map(t=>{const el=document.createElement('span');el.textContent=t;return el}));const warnings=[];if(rain)warnings.push('有降水：露天晾晒需避雨。');if(rh>=80)warnings.push('湿度偏高，留意通风与返潮。');if(t<=10)warnings.push('气温较低，厚接缝和口袋应单独检查。');if($('mode').value==='live'&&liveWeather){const h=liveWeather.hourly,now=liveWeather.current.time;const next=h.time.map((v,i)=>({v,i})).filter(o=>o.v>=now).slice(0,6);if(next.some(o=>(h.precipitation_probability[o.i]||0)>=50))warnings.push('未来6小时有较高降水概率，请留意收衣。');}warnings.push('清洗与晾晒方式以洗护标签为准。');$('risk').textContent=warnings.join(' ');}
function describe(code,precip=0,isDay=true){if(precip>0||code>=51)return ['有降水','rain'];if(!isDay)return ['夜间','night'];if(code<=1)return ['晴','sunny'];if(code===2)return ['多云','cloudy'];return [code===45||code===48?'雾':'阴','overcast'];}
function updateOutfitWeather() {
  window.BalconyOutfit?.updateWeather({
    mode: $('mode').value,
    live: liveWeather,
    temperature: $('temperature').valueAsNumber,
    humidity: $('humidity').valueAsNumber,
    condition: $('condition').value,
  });
}

function modeChanged(){const live=$('mode').value==='live';for(const id of ['temperature','humidity','condition'])$(id).disabled=live;if(live&&liveWeather)applyWeather(liveWeather);else if(!live)$('weather-source').textContent='手动场景 · 假设环境持续不变';updateOutfitWeather();calculate();}
function applyWeather(data){const c=data.current,[label,kind]=describe(c.weather_code,c.precipitation,c.is_day===1);$('temperature').value=c.temperature_2m;$('humidity').value=c.relative_humidity_2m;$('condition').value=kind;$('weather-source').textContent=(data.stale?'上次天气 · ':'')+'莲花路附近 · '+label;$('weather-time').textContent=c.time.replace('T',' ')+'（上海） · 每15分钟更新';$('weather-warning').textContent=`区域预报风速 ${c.wind_speed_10m} km/h（10米高度）；未用于代替衣物附近风速。局地风速默认0.3 m/s。`;$('weather-refresh').disabled=false;}
async function loadWeather(force = false){ $('weather-refresh').disabled=true;try{const data=await api('/api/weather', hosted && force === true ? {force:true} : undefined);liveWeather=data;if($('mode').value==='live')applyWeather(data);updateOutfitWeather();calculate();}catch(error){$('weather-source').textContent='区域天气连接失败';$('weather-warning').textContent=error.message;if(liveWeather)liveWeather={...liveWeather,stale:true};updateOutfitWeather();if(!predictions.length){$('mode').value='manual';$('weather-time').textContent='当前为演示默认值，不是实况';modeChanged();}}finally{$('weather-refresh').disabled=false;}}
function setImage(dataUrl, source) {
  imageBase64 = dataUrl.split(',')[1];
  $('photo').src = dataUrl;
  $('photo').hidden = false;
  $('photo-origin').textContent = source;
}
function blobToData(blob){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob)});}
async function jpegFromFile(file){if(file.size>10*1024*1024)throw new Error('请选择10 MB以内的照片');const data=await blobToData(file);return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>{const ratio=Math.min(1,2400/Math.max(image.width,image.height));const canvas=document.createElement('canvas');canvas.width=Math.round(image.width*ratio);canvas.height=Math.round(image.height*ratio);canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);let jpeg = canvas.toDataURL('image/jpeg', .92);
for (const quality of [.83, .73, .62]) {
  if (jpeg.length < 4 * 1024 * 1024 - 512) break;
  jpeg = canvas.toDataURL('image/jpeg', quality);
}
if (jpeg.length >= 4 * 1024 * 1024 - 512) reject(new Error('照片仍超过上传大小，请选用较小的照片'));
else resolve(jpeg);};image.onerror=()=>reject(new Error('照片无法读取'));image.src=data;});}
function setBusy(value) {
  busy = value;
  for (const id of ['recognize', 'capture', 'capture-twin', 'file', 'camera-source']) $(id).disabled = value;
}

$('file').onchange = async event => {
  const file = event.target.files[0];
  if (!file || busy) return;
  setBusy(true);
  try {
    setImage(await jpegFromFile(file), '本机上传');
    $('capture-status').textContent = '新照片已载入，点击识别后更新孪生画面。';
  } catch (error) {
    $('capture-status').textContent = error.message;
  } finally {
    event.target.value = '';
    setBusy(false);
  }
};

async function captureCamera() {
  const preferred = $('camera-source').value;
  $('capture-status').textContent = preferred === 'wifi' ? '正在通过摄像头 Wi-Fi 抓拍…' : '正在从 ESP 摄像头抓拍…';
  const response = await fetch('/api/camera.jpg?source=' + encodeURIComponent(preferred), {cache:'no-store'});
  if (!response.ok) throw new Error((await response.json()).error || '摄像头抓拍失败');
  if (!response.headers.get('Content-Type')?.startsWith('image/jpeg')) throw new Error('摄像头没有返回 JPEG 照片');
  const source = response.headers.get('X-Capture-Source') === 'usb' ? 'USB' : 'Wi-Fi 热点';
  const capturedAt = response.headers.get('X-Captured-At');
  const stamp = capturedAt ? new Date(capturedAt).toLocaleString('zh-CN', {timeZone:'Asia/Shanghai', hour12:false}) : '';
  setImage(await blobToData(await response.blob()), ['ESP 抓拍', source, stamp].filter(Boolean).join(' · '));
  $('capture-status').textContent = '新照片已就绪，可以识别并更新孪生画面。';
}

async function recognizePhoto() {
  const status = await api('/api/status');
  showEngineStatus(status);
  if (!status.configured) {
    $('capture-status').textContent = '照片已就绪。请在「DeepSeek API 密钥」中载入密钥，再点「识别当前照片」。';
    return;
  }
  $('capture-status').textContent = '正在识别这张照片，完成后更新衣架…';
  const result = await api('/api/analyze', {source:'upload', image_base64:imageBase64});
  fromRecognition(result);
  $('capture-status').textContent += ' 本次 ' + (result.usage?.total_tokens || '—') + ' tokens。';
}

async function runPhotoAction(action) {
  if (busy) return;
  setBusy(true);
  try {
    await action();
  } catch (error) {
    $('capture-status').textContent = error.message;
  } finally {
    setBusy(false);
  }
}

$('capture').onclick = () => runPhotoAction(captureCamera);
$('capture-twin').onclick = () => runPhotoAction(async () => {
  await captureCamera();
  await recognizePhoto();
});
$('recognize').onclick = () => {
  if (imageBase64) runPhotoAction(recognizePhoto);
};
$('key-save').onclick=async()=>{try{const status=await api('/api/key',{key:$('key').value.trim()});$('key').value='';showEngineStatus(status);$('capture-status').textContent='密钥已存入识别引擎内存，可以开始识别。'}catch(error){$('capture-status').textContent=error.message}};
$('calculate').onclick=calculate;$('mode').onchange=modeChanged;$('weather-refresh').onclick=()=>loadWeather(true);
for (const id of ['temperature', 'humidity']) $(id).addEventListener('input', updateOutfitWeather);
for(const id of ['temperature','humidity','condition','local-wind','solar','spin','hanging','sheltered'])$(id).onchange=()=>{
  if (['temperature','humidity','condition'].includes(id)) updateOutfitWeather();
  calculate();
};
function showEngineStatus(status) {
  const names = {'deepseek-flash': 'DeepSeek Flash', 'qwen': 'Qwen3.8-27B', 'qwen3.8-27b': 'Qwen3.8-27B', 'gpt-6.1-sol': 'GPT-6.1 Sol'};
  const model = names[status.model?.toLowerCase()] || status.model || 'AI';
  $('recognition-model').textContent = model;
  $('engine-state').textContent = model + (status.configured ? ' · 已配置' : ' · 等待密钥');
}
function clearHostedRecognition(message) {
  items = [];
  predictions = [];
  $('total-note').textContent = '等待当前照片识别';
  $('result-source').textContent = '—';
  BalconyScene.update(items);
  window.selectGarment(null);
  renderItems();
  BalconyDrying.load(null, items);
  if (Object.keys(presets).length) calculate();
  $('scene-status').textContent = message;
}

async function initHosted() {
  $('local-camera-controls').hidden = true;
  $('github-camera-form').hidden = false;
  $('github-remote-controls').hidden = false;
  $('github-photo-empty').hidden = false;
  $('engine-state').textContent = 'GitHub Actions · 自动识别';
  $('recognition-model').textContent = '云端识别';
  clearHostedRecognition('等待摄像头照片');
  try {
    presets = await api('/api/presets');
  } catch (error) {
    $('capture-status').textContent = error.message;
    return;
  }
  modeChanged();
  loadWeather();
  window.BalconyGithubCamera.start({
    setPhoto(url) {
      const photo = $('photo');
      if (url) photo.src = url;
      else photo.removeAttribute('src');
      photo.classList.toggle('github-photo-rotated', !!url);
      photo.hidden = !url;
      $('github-photo-empty').hidden = !!url;
      $('photo-origin').textContent = url ? 'ESP 摄像头 · GitHub 私有照片仓库' : '';
    },
    setStatus(message) {
      const status = $('capture-status');
      if (status.textContent !== message) status.textContent = message;
    },
    clearRecognition: clearHostedRecognition,
    applyRecognition(result) {
      fromRecognition(result);
      $('result-source').textContent = 'GitHub Actions · ' + (result.model || '视觉识别');
      $('recognition-model').textContent = result.model || '云端识别';
      return $('capture-status').textContent;
    },
  });
}

async function init() {
  if (hosted) {
    await initHosted();
    return;
  }
  setBusy(true);
  $('photo').src = '/sample.jpg';
  $('photo').hidden = false;
  try {
    presets = await api('/api/presets');
    const result = await api('/api/latest');
    const response = await fetch(result.photo_url || '/sample.jpg');
    setImage(await blobToData(await response.blob()), '上次已识别的照片');
    fromRecognition(result);
  } catch (error) {
    $('capture-status').textContent = error.message;
  }
  modeChanged();
  loadWeather();
  try {
    showEngineStatus(await api('/api/status'));
  } catch {
    $('engine-state').textContent = '识别引擎未连接';
  } finally {
    setBusy(false);
  }
}

init();
setInterval(loadWeather, 900000);
