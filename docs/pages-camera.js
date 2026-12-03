'use strict';

window.BalconyGithubCamera = (() => {
  const production = location.hostname === 'returndmutc-ui.github.io';
  const localPreview = ['localhost', '127.0.0.1'].includes(location.hostname)
    && /\/balcony-twin(?:\/(?:index\.html)?)?$/.test(location.pathname);
  const enabled = production || localPreview;
  const repo = 'https://api.github.com/repos/returndmutc-ui/balcony-photo-inbox/contents/';
  const interval = 15_000;
  const photoPath = 'latest.jpg';
  const resultPath = 'latest-recognition.json';

  class RequestError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  }

  async function readRaw(path, maxBytes, token, signal) {
    const response = await fetch(repo + path, {
      headers: {Accept: 'application/vnd.github.raw+json', Authorization: 'Bearer ' + token},
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal,
    });
    if (response.status === 429 || (response.status === 403 && response.headers.get('X-RateLimit-Remaining') === '0')) {
      throw new RequestError(429, 'GitHub 请求次数已达上限，稍后会重试。');
    }
    if (response.status === 401 || response.status === 403) {
      throw new RequestError(response.status, '查看令牌无效或缺少照片仓库的 Contents 读取权限。');
    }
    if (response.status === 404) {
      throw new RequestError(404, path === photoPath
        ? '没有读取到最新照片，请检查摄像头上传或令牌权限。'
        : '正在等待云端识别结果。');
    }
    if (!response.ok || !response.body) {
      throw new RequestError(response.status, 'GitHub 暂时无法读取该文件。');
    }
    if (Number(response.headers.get('Content-Length')) > maxBytes) {
      await response.body.cancel();
      throw new Error('仓库文件超出大小限制。');
    }

    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        size += value.length;
        if (size > maxBytes) {
          await reader.cancel();
          throw new Error('仓库文件超出大小限制。');
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    return bytes;
  }

  async function jpegHash(bytes) {
    if (bytes.length < 4 || bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) {
      throw new Error('摄像头上传的 JPEG 不完整。');
    }
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return Array.from(digest, value => value.toString(16).padStart(2, '0')).join('');
  }

  function parseRecognition(bytes) {
    try {
      const result = JSON.parse(new TextDecoder().decode(bytes));
      if (result?.schema_version !== 1 || !/^[0-9a-f]{64}$/.test(result.photo_sha256)
          || !['ready', 'error'].includes(result.status) || !Array.isArray(result.items) || result.items.length > 50) {
        throw new Error();
      }
      for (const item of result.items) {
        if (typeof item?.category !== 'string' || !item.category.trim() || item.category.length > 30
            || !Number.isInteger(item.count) || item.count < 1 || item.count > 30
            || typeof item.color !== 'string' || item.color.length > 80
            || typeof item.description !== 'string' || item.description.length > 300) {
          throw new Error();
        }
      }
      return result;
    } catch {
      throw new Error('识别结果暂时无法读取。');
    }
  }

  function start({setPhoto, setStatus, clearRecognition, applyRecognition}) {
    const form = document.getElementById('github-camera-form');
    const input = document.getElementById('github-camera-token');
    const refresh = document.getElementById('github-camera-refresh');
    const clear = document.getElementById('github-camera-clear');
    let token = '';
    let timer, controller, photoUrl, photoHash, appliedKey, appliedStatus;
    let revision = 0;

    function cancel() {
      revision++;
      clearTimeout(timer);
      controller?.abort();
      controller = undefined;
      refresh.disabled = false;
    }

    function resetPhoto() {
      setPhoto(null);
      if (photoUrl) URL.revokeObjectURL(photoUrl);
      photoUrl = undefined;
      photoHash = undefined;
      appliedKey = undefined;
      clearRecognition('等待摄像头照片');
    }

    async function showPhoto(bytes, hash, requestRevision) {
      const url = URL.createObjectURL(new Blob([bytes], {type: 'image/jpeg'}));
      let used = false;
      try {
        const probe = new Image();
        probe.src = url;
        await probe.decode();
        if (requestRevision !== revision) return;
        if (probe.naturalWidth > 4096 || probe.naturalHeight > 4096) {
          throw new Error('摄像头照片尺寸超出 4096 像素限制。');
        }

        clearRecognition('正在等待这张照片的识别结果');
        appliedKey = undefined;
        setPhoto(url);
        if (photoUrl) URL.revokeObjectURL(photoUrl);
        photoUrl = url;
        photoHash = hash;
        used = true;
        setStatus('新照片已显示，正在同步识别结果。');
      } finally {
        if (!used) URL.revokeObjectURL(url);
      }
    }

    async function poll() {
      if (!token || document.hidden || controller) return;
      clearTimeout(timer);
      const requestRevision = ++revision;
      const request = new AbortController();
      controller = request;
      refresh.disabled = true;
      const timeout = setTimeout(() => request.abort(), 20_000);
      let nextInterval = interval;
      try {
        const pending = readRaw(resultPath, 256 * 1024, token, request.signal)
          .then(bytes => ({bytes}), error => ({error}));
        const bytes = await readRaw(photoPath, 3 * 1024 * 1024, token, request.signal);
        const hash = await jpegHash(bytes);
        if (requestRevision !== revision) return;
        if (hash !== photoHash) await showPhoto(bytes, hash, requestRevision);
        const {bytes: recordBytes, error} = await pending;
        if (requestRevision !== revision) return;
        if (error) throw error;

        const result = parseRecognition(recordBytes);
        if (result.photo_sha256 !== photoHash) {
          if (appliedKey) {
            appliedKey = undefined;
            clearRecognition('正在等待这张照片的识别结果');
          }
          setStatus('新照片已显示，正在等待对应的识别结果。');
          return;
        }
        if (result.status === 'error') {
          if (appliedKey) {
            appliedKey = undefined;
            clearRecognition('当前照片尚未识别');
          }
          const message = typeof result.error === 'string' ? result.error.slice(0, 180) : '云端识别暂未完成。';
          setStatus(message);
          return;
        }

        const key = photoHash + ':' + JSON.stringify(result.items);
        if (appliedKey === key) {
          setStatus(appliedStatus);
          return;
        }
        const count = result.items.reduce((sum, item) => sum + item.count, 0);
        appliedStatus = applyRecognition({
          items: result.items,
          model: typeof result.model === 'string' ? result.model.slice(0, 80) : '',
          uncertain: result.items.some(item => item.uncertain === true),
          batch_id: 'github:' + photoHash,
          note: count > 40 ? '当前三维衣架与清单显示前 40 个晾晒对象，共识别 ' + count + ' 个。' : '',
        });
        appliedKey = key;
      } catch (error) {
        if (requestRevision !== revision) return;
        setStatus(error.name === 'AbortError' || error instanceof TypeError
          ? '无法连接 GitHub，请检查网络。' : error.message);
        if (error.status === 401 || error.status === 403) {
          token = '';
          input.value = '';
          resetPhoto();
        }
        if (error.status === 429) nextInterval = 60_000;
      } finally {
        clearTimeout(timeout);
        if (requestRevision === revision) {
          controller = undefined;
          refresh.disabled = false;
          if (token && !document.hidden) timer = setTimeout(poll, nextInterval);
        }
      }
    }

    form.addEventListener('submit', event => {
      event.preventDefault();
      const next = input.value.trim();
      if (!/^github_pat_[A-Za-z0-9_]{10,240}$/.test(next)) {
        setStatus('请输入 github_pat_ 开头的照片查看令牌。');
        return;
      }
      cancel();
      if (token !== next) resetPhoto();
      token = next;
      setStatus('正在读取摄像头照片与识别结果…');
      poll();
    });

    clear.addEventListener('click', () => {
      cancel();
      token = '';
      input.value = '';
      resetPhoto();
      setStatus('已清除查看令牌，自动同步已暂停。');
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) cancel();
      else poll();
    });
    setStatus('填写查看令牌后连接，识别完成会自动更新三维衣架。');
  }

  return {enabled, start};
})();
