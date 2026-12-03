'use strict';

(() => {
  const API_ROOT = 'https://api.github.com/repos/returndmutc-ui/balcony-photo-inbox/contents/';
  const POLL_MS = 15000;
  const PREVIEW_LIMIT = 40;
  const get = id => document.getElementById(id);
  const colors = {'黑':'#273331','深蓝':'#344958','蓝':'#426784','灰':'#999f9c','白':'#f1eee1','米':'#d4c7a9','粉':'#c5988d','红':'#a85b4c','绿':'#6e9379','黄':'#c3a260','紫':'#928198','棕':'#a18d73','深色':'#343d39'};
  const kinds = {
    袜子:['sock','socks'], 内衣:['underwear','underwear'], 内裤:['underwear','underwear'],
    毛巾:['towel','towel'], 床单:['sheet','sheet'], 被套:['sheet','duvet'],
    长裤:['pants','pants'], 牛仔裤:['pants','jeans'], 短裤:['shorts','shorts'],
    连衣裙:['dress','skirt'], 裙子:['skirt','skirt'], T恤:['shirt','cotton_tshirt'],
    衬衫:['long_top','shirt'], 外套:['long_top','light_jacket'],
    长袖上衣:['long_top','long_top'], 卫衣:['long_top','hoodie'],
  };
  let token = '', photoHash = null, photoUrl, appliedKey = null, items = [];
  let revision = 0, controller = null, timer;
  if (!window.BalconyScene) get('viewport').append('三维组件未加载，请查看下方衣物清单。');

  class GitHubError extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }

  async function readRaw(filename, maxBytes, accessToken, signal) {
    const response = await fetch(API_ROOT + filename, {
      method:'GET', headers:{Authorization:'Bearer ' + accessToken, Accept:'application/vnd.github.raw+json'},
      mode:'cors', credentials:'omit', referrerPolicy:'no-referrer', redirect:'error', cache:'no-store', signal,
    });
    if (response.status === 401) throw new GitHubError(401, '查看令牌无效或已过期，请重新填写。');
    if (response.status === 403 || response.status === 429) {
      throw new GitHubError(response.status, response.headers.get('x-ratelimit-remaining') === '0' || response.status === 429
        ? 'GitHub 请求次数已达上限，请稍后重试。' : '请确认令牌有照片仓库的 Contents 读取权限。');
    }
    if (response.status === 404) throw new GitHubError(404, '尚未找到 ' + filename + '。');
    if (!response.ok || !response.body) throw new Error('GitHub 暂时无法读取文件，请稍后重试。');
    if (Number(response.headers.get('content-length')) > maxBytes) {
      await response.body.cancel();
      throw new Error(filename + ' 超出文件大小限制。');
    }
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          await reader.cancel();
          throw new Error(filename + ' 超出文件大小限制。');
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return bytes;
  }

  function kindFor(category, description) {
    if (category === '裤子') return description.includes('短裤') ? kinds.短裤 : description.includes('牛仔') ? kinds.牛仔裤 : kinds.长裤;
    if (category === '上衣') return description.includes('短袖') ? kinds.T恤 : description.includes('卫衣') ? kinds.卫衣 : kinds.长袖上衣;
    return kinds[category] || ['unknown','unknown'];
  }

  function colorFor(text, index) {
    const words = text.split(/[、，,和]/).map(word => word.trim()).filter(Boolean);
    const chosen = words[index % Math.max(1, words.length)] || text;
    const key = Object.keys(colors).filter(word => chosen.includes(word))
      .sort((a, b) => chosen.indexOf(a) - chosen.indexOf(b) || b.length - a.length)[0];
    return colors[key] || '#8caa95';
  }

  function parseRecord(bytes) {
    const record = JSON.parse(new TextDecoder().decode(bytes));
    if (!record || record.schema_version !== 1 || !/^[0-9a-f]{64}$/.test(record.photo_sha256)
        || !['ready','error'].includes(record.status) || !Array.isArray(record.items) || record.items.length > 50) {
      throw new Error('识别结果格式不完整，请重新生成识别记录。');
    }
    const result = [];
    for (const row of record.items) {
      if (!row || typeof row.category !== 'string' || !row.category.trim() || row.category.length > 30) {
        throw new Error('衣物类别无法读取，请重新生成识别记录。');
      }
      const count = row.count ?? 1;
      if (!Number.isInteger(count) || count < 1 || count > 30) {
        throw new Error('衣物数量超出当前模型范围。');
      }
      const description = typeof row.description === 'string' ? row.description.slice(0, 300) : '';
      const color = typeof row.color === 'string' ? row.color.slice(0, 80) : '';
      const [kind, preset] = kindFor(row.category, description);
      const category = row.category === '裤子' ? ({shorts:'短裤', jeans:'牛仔裤', pants:'长裤'}[preset] || row.category) : row.category;
      const unit = row.unit === '双' ? '双' : kind === 'sock' ? '只' : '件';
      for (let index = 0; index < count; index++) {
        result.push({id:result.length + 1, category, description, unit, color, hex:colorFor(color, index),
          kind, preset, size:'M', uncertain:row.uncertain === true || category === '无法判断'});
      }
    }
    return {record, garments:result};
  }

  window.selectGarment = id => {
    window.BalconyScene?.select(id !== null && id > PREVIEW_LIMIT ? null : id);
    if (id !== null && id > PREVIEW_LIMIT) get('scene-status').textContent = '这件衣物位于完整清单中，三维画面展示前 ' + PREVIEW_LIMIT + ' 个对象。';
    for (const button of get('inventory').querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.id) === id));
    }
  };

  function clearRecognition(message) {
    if (appliedKey !== null) window.BalconyScene?.update([]);
    appliedKey = null;
    items = [];
    get('inventory').replaceChildren();
    get('count').textContent = '等待识别';
    get('inventory-note').textContent = message;
    get('scene-status').textContent = message;
    get('recognition-time').textContent = '';
  }

  function applyRecord(record, garments) {
    const key = photoHash + ':' + JSON.stringify(garments);
    if (key !== appliedKey) {
      items = garments;
      window.BalconyScene?.update(items.slice(0, PREVIEW_LIMIT));
      window.BalconyScene?.estimates(items.map(item => ({id:item.id, display_minutes:null})));
      const rows = items.map(item => {
        const row = document.createElement('li');
        const button = document.createElement('button');
        button.className = 'inventory-item'; button.type = 'button'; button.dataset.id = item.id;
        button.setAttribute('aria-pressed', 'false');
        const title = document.createElement('strong');
        title.textContent = String(item.id).padStart(2, '0') + ' · ' + item.category;
        const note = document.createElement('span');
        note.textContent = [item.color, item.kind === 'sock' ? '按' + item.unit + '计' : '', item.uncertain ? '待核对' : ''].filter(Boolean).join(' · ') || '颜色待核对';
        button.title = item.description;
        button.append(title, note); button.onclick = () => window.selectGarment(item.id);
        row.append(button); return row;
      });
      get('inventory').replaceChildren(...rows);
      appliedKey = key;
      window.selectGarment(items[0]?.id ?? null);
    }
    get('count').textContent = items.length + ' 个晾晒对象';
    get('scene-status').textContent = items.length > PREVIEW_LIMIT ? '单层晾衣杆 · 三维预览前 ' + PREVIEW_LIMIT + ' 个，共 ' + items.length + ' 个对象'
      : items.length ? '单层晾衣杆 · ' + items.length + ' 个晾晒对象' : '这张照片的识别结果为空衣架。';
    get('inventory-note').textContent = '模型按照片中从左到右的识别顺序排列。'
      + (items.length > PREVIEW_LIMIT ? '三维画面显示前 ' + PREVIEW_LIMIT + ' 个对象，下方清单保留完整结果。' : '')
      + (items.some(item => item.uncertain) ? '标注「待核对」的衣物需要人工确认。' : '可点选编号查看对应衣物。');
    const date = typeof record.recognized_at === 'string' ? new Date(record.recognized_at) : null;
    const recognizedTime = date && Number.isFinite(date.getTime()) ? '识别时间 ' + date.toLocaleString('zh-CN') : '';
    const model = typeof record.model === 'string' ? record.model.slice(0, 80) : '';
    get('recognition-time').textContent = [model, recognizedTime].filter(Boolean).join(' · ');
  }

  async function applyPhoto(bytes, requestRevision) {
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) {
      throw new Error('latest.jpg 的 JPEG 数据不完整，请重新上传照片。');
    }
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const hash = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
    if (requestRevision !== revision) return;
    if (hash !== photoHash) {
      let nextUrl = URL.createObjectURL(new Blob([bytes], {type:'image/jpeg'}));
      try {
        const probe = new Image(); probe.src = nextUrl;
        await probe.decode();
        if (!probe.naturalWidth || !probe.naturalHeight || probe.naturalWidth > 4096 || probe.naturalHeight > 4096) {
          throw new Error('照片尺寸过大，请使用 4096 像素以内的 JPEG。');
        }
        if (requestRevision !== revision) return;
        clearRecognition('新照片已收到，等待这张照片的识别结果。');
        get('photo').src = nextUrl;
        if (photoUrl) URL.revokeObjectURL(photoUrl);
        photoUrl = nextUrl; nextUrl = undefined;
        photoHash = hash;
      } finally {
        if (nextUrl) URL.revokeObjectURL(nextUrl);
      }
    }
    get('preview').hidden = false;
    get('photo-note').hidden = true;
    get('time').textContent = 'latest.jpg · 本次读取 ' + new Date().toLocaleString('zh-CN');
  }

  function setBusy(busy) { get('refresh').disabled = busy; get('token').disabled = busy; }

  function stopPolling() {
    clearTimeout(timer); timer = undefined;
    revision++;
    controller?.abort(); controller = null;
    setBusy(false);
  }

  function clearPhoto() {
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photoUrl = undefined; photoHash = null;
    get('photo').removeAttribute('src'); get('preview').hidden = true;
    get('photo-note').hidden = false; get('time').textContent = '';
  }

  async function poll() {
    if (!token || document.hidden || controller) return;
    clearTimeout(timer);
    const requestRevision = ++revision;
    const currentController = new AbortController();
    controller = currentController;
    const timeout = setTimeout(() => currentController.abort(), 20000);
    setBusy(true);
    get('status').textContent = '正在读取照片与识别结果…';
    try {
      const results = await Promise.allSettled([
        readRaw('latest.jpg', 3 * 1024 * 1024, token, currentController.signal),
        readRaw('latest-recognition.json', 256 * 1024, token, currentController.signal),
      ]);
      if (requestRevision !== revision) return;
      if (results[0].status === 'rejected') throw results[0].reason;
      await applyPhoto(results[0].value, requestRevision);
      if (requestRevision !== revision) return;
      if (results[1].status === 'rejected') {
        const error = results[1].reason;
        clearRecognition(error.status === 404 ? '等待这张照片的识别结果。' : error.message);
        get('status').textContent = '照片已读取，识别结果尚未就绪。';
        return;
      }
      const {record, garments} = parseRecord(results[1].value);
      if (record.photo_sha256 !== photoHash) {
        clearRecognition('识别记录对应较早的照片，正在等待当前照片的识别结果。');
        get('status').textContent = '新照片已收到，等待对应识别结果。';
        return;
      }
      if (record.status === 'error') {
        clearRecognition('本次识别未完成。' + (typeof record.error === 'string' ? record.error.slice(0, 180) : '请重新识别。'));
        get('status').textContent = '照片已读取，本次识别失败。';
        return;
      }
      applyRecord(record, garments);
      get('status').textContent = '照片与识别结果已匹配，数字孪生已更新。';
    } catch (error) {
      if (requestRevision !== revision) return;
      const message = error instanceof TypeError || error.name === 'AbortError'
        ? '无法连接 GitHub，请检查网络后重试。' : error.message;
      clearRecognition(message);
      get('status').textContent = message;
      if (error.status === 401 || error.status === 403 || error.status === 429) token = '';
    } finally {
      clearTimeout(timeout);
      if (requestRevision === revision) {
        controller = null; setBusy(false);
        if (token && !document.hidden) timer = setTimeout(poll, POLL_MS);
      }
    }
  }

  get('viewer').addEventListener('submit', event => {
    event.preventDefault();
    const nextToken = get('token').value.trim();
    if (!/^github_pat_[A-Za-z0-9_]{10,240}$/.test(nextToken)) {
      get('status').textContent = '请输入 github_pat_ 开头的 GitHub 精细化访问令牌。';
      return;
    }
    stopPolling();
    if (token !== nextToken) { clearPhoto(); clearRecognition('等待照片与识别结果。'); }
    token = nextToken; poll();
  });

  get('clear').addEventListener('click', () => {
    stopPolling(); token = ''; get('token').value = '';
    clearPhoto(); clearRecognition('等待照片与识别结果。');
    get('status').textContent = '查看令牌已清除，自动检查已停止。';
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopPolling();
    else poll();
  });
})();
