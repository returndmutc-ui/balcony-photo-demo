'use strict';

window.BalconyDrying = (() => {
  const get = id => document.getElementById(id);
  const photoVerification = window.BalconyGithubCamera?.enabled !== true;
  const storageKey = 'balcony-drying-v1';
  const weatherWindow = 15 * 60_000;
  let batchId, garments = [], tracking, photo, checking = false, message = '', revision = 0;

  function readSaved() {
    try { return JSON.parse(localStorage.getItem(storageKey)); }
    catch { return null; }
  }

  function save() {
    try {
      if (tracking) localStorage.setItem(storageKey, JSON.stringify(tracking));
      else localStorage.removeItem(storageKey);
    } catch { /* Tracking remains available in the current page. */ }
  }

  function identity(item) {
    return JSON.stringify([item.category, item.preset, item.size, item.color, item.unit]);
  }

  function advance(now = Date.now()) {
    if (!tracking) return;
    for (const entry of Object.values(tracking.entries)) {
      const duration = Math.max(0, Math.min(now, entry.until) - entry.updated);
      entry.progress = Math.min(1, entry.progress + entry.rate * duration / 3_600_000);
      entry.updated = Math.max(entry.updated, now);
    }
  }

  function levels() {
    advance();
    return Object.fromEntries(garments.map(item => [
      item.id, tracking?.entries[item.id]?.progress ?? 0,
    ]));
  }

  function canCheck() {
    const now = Date.now();
    return !!tracking && garments.length > 0 &&
      garments.every(item => {
        const entry = tracking.entries[item.id];
        return entry?.progress >= 1 && entry.until > now && entry.usable;
      });
  }

  function invalidateCheck() {
    revision += 1;
    if (tracking) tracking.verifiedAt = null;
    photo = null;
    message = '';
    get('dry-photo-preview').hidden = true;
    get('dry-findings').replaceChildren();
  }

  function render() {
    const progress = levels();
    BalconyScene.progress(progress, !!tracking);
    const eligible = canCheck();
    const fullCount = Object.values(progress).filter(value => value >= 1).length;
    const ready = photoVerification && eligible && tracking.verifiedAt && Date.now() - tracking.verifiedAt < weatherWindow;
    const status = get('dry-status');
    status.classList.toggle('ready', !!ready);
    if (ready) status.textContent = '可以收衣了 · 全部达到预计进度，照片逐件复核通过';
    else if (!tracking) status.textContent = '衣物挂好后，点击「开始记录」';
    else if (eligible) status.textContent = photoVerification
      ? '全架达到 100%，请拍摄整根衣杆复核'
      : '全架预计进度已满，请手动确认衣物是否干透。照片复核可在本机版使用。';
    else if (tracking.rainedOn) status.textContent = '有淋雨风险，预计进度已重新累计';
    else if (tracking.entries && !Object.values(tracking.entries).some(entry => entry.until > Date.now() && entry.usable)) {
      status.textContent = '等待有效环境数据 · 进度暂缓累计';
    } else status.textContent = `正在记录 · ${fullCount}/${garments.length} 个晾晒对象达到 100%`;

    get('dry-start').disabled = !garments.length || !!tracking;
    get('dry-stop').hidden = !tracking;
    get('dry-capture').disabled = !photoVerification || checking || !eligible;
    get('dry-upload').disabled = !photoVerification || checking || !eligible;
    get('dry-verify').disabled = !photoVerification || checking || !eligible || !photo;
    get('dry-message').textContent = message;
  }

  function syncItems(next) {
    advance();
    garments = next;
    if (tracking) {
      const old = tracking.entries;
      const now = Date.now();
      tracking.entries = Object.fromEntries(next.map(item => {
        const key = identity(item);
        const previous = old[item.id];
        return [item.id, previous?.key === key ? previous :
          {key, progress:0, rate:0, updated:now, until:0, usable:false}];
      }));
      if (JSON.stringify(old) !== JSON.stringify(tracking.entries)) invalidateCheck();
      save();
    }
    render();
  }

  function updateRates(predictions) {
    if (!tracking) return;
    const now = Date.now();
    advance(now);
    let rain = false;
    for (const item of garments) {
      const entry = tracking.entries[item.id];
      const result = predictions.find(value => value.id === item.id);
      const rate = result?.progress_per_hour;
      entry.usable = Number.isFinite(rate) && rate >= 0;
      entry.rate = entry.usable ? rate : 0;
      entry.until = entry.usable ? now + weatherWindow : now;
      if (result?.tracking_status === 'rain_exposure') {
        entry.progress = 0;
        rain = true;
      }
    }
    tracking.rainedOn = rain;
    if (rain) invalidateCheck();
    save();
    render();
  }

  function pause() {
    if (!tracking) return;
    advance();
    for (const entry of Object.values(tracking.entries)) {
      entry.until = 0;
      entry.usable = false;
    }
    invalidateCheck();
    save();
    render();
  }

  if (!photoVerification) {
    for (const id of ['dry-capture', 'dry-upload', 'dry-verify']) get(id).hidden = true;
  }

  get('dry-start').onclick = () => {
    if (!batchId || !garments.length || tracking) return;
    tracking = {batchId, entries:{}, verifiedAt:null};
    invalidateCheck();
    syncItems(garments);
    calculate();
  };

  get('dry-stop').onclick = () => {
    tracking = null;
    invalidateCheck();
    save();
    render();
    calculate();
  };

  async function preparePhoto(getImage) {
    if (!photoVerification || !canCheck() || checking) return;
    const batch = tracking;
    checking = true;
    invalidateCheck();
    const photoRevision = revision;
    message = '正在读取核验照片…';
    render();
    try {
      const image = await getImage();
      if (tracking !== batch || revision !== photoRevision || !canCheck()) return;
      photo = {base64:image.split(',')[1], batch, capturedAt:Date.now()};
      const preview = get('dry-photo-preview');
      preview.src = image;
      preview.hidden = false;
      message = '照片已就绪。请确认画面覆盖整根衣杆，然后点击「核验照片」。';
    } catch (error) {
      message = error.message;
    } finally {
      checking = false;
      render();
    }
  }

  get('dry-capture').onclick = () => preparePhoto(async () => {
    const response = await fetch('/api/camera.jpg');
    if (!response.ok) throw new Error((await response.json()).error || '摄像头拍照失败');
    return blobToData(await response.blob());
  });
  get('dry-upload').onclick = () => get('dry-file').click();
  get('dry-file').onchange = event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (file) preparePhoto(() => jpegFromFile(file));
  };

  get('dry-verify').onclick = async () => {
    if (!photoVerification || !canCheck() || !photo || checking) return;
    if (Date.now() - photo.capturedAt >= weatherWindow) {
      invalidateCheck();
      message = '请重新拍摄当前衣物。';
      render();
      return;
    }
    const submitted = photo;
    checking = true;
    message = '正在逐件核对衣物和可见湿迹…';
    render();
    try {
      const result = await api('/api/verify-dry', {
        source:'upload', image_base64:submitted.base64,
        garments:garments.map(({id,category,color,unit}) => ({id,category,color,unit})),
      });
      if (tracking !== submitted.batch || submitted !== photo || !canCheck()) return;
      const checkedIds = new Set(result.checks.filter(row => row.state === 'dry_appearance').map(row => row.id));
      const passed = result.all_visually_dry === true && garments.every(item => checkedIds.has(item.id));
      tracking.verifiedAt = passed ? Date.now() : null;
      message = passed ? '照片复核通过。收衣时请摸一下腰头、口袋和厚接缝。'
        : '还有衣物有湿迹、被遮挡或未匹配，请调整拍摄角度后再核验。';
      const findings = result.checks.filter(row => row.state !== 'dry_appearance').map(row => {
        const element = document.createElement('li');
        const item = garments.find(garment => garment.id === row.id);
        element.textContent = `#${row.id} ${item?.category || '衣物'} · ${row.evidence}`;
        return element;
      });
      get('dry-findings').replaceChildren(...findings);
      save();
    } catch (error) {
      message = error.message;
    } finally {
      checking = false;
      render();
    }
  };

  setInterval(() => {
    if (tracking) { render(); save(); }
  }, 10_000);
  setInterval(() => { if (tracking && !document.hidden) calculate(); }, 60_000);
  return {
    load(id, next) {
      batchId = id;
      const saved = readSaved();
      tracking = saved?.batchId === id && saved.entries ? saved : null;
      invalidateCheck();
      syncItems(next);
    },
    syncItems, levels, updateRates, pause,
  };
})();
