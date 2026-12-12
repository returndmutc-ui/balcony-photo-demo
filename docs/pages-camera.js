'use strict';

window.BalconyGithubCamera = (() => {
  const production = location.hostname === 'returndmutc-ui.github.io';
  const localPreview = ['localhost', '127.0.0.1'].includes(location.hostname)
    && /\/balcony-twin(?:\/(?:index\.html)?)?$/.test(location.pathname);
  const enabled = production || localPreview;
  const repo = 'https://api.github.com/repos/returndmutc-ui/balcony-photo-inbox/contents/';
  const dispatchUrl = 'https://api.github.com/repos/returndmutc-ui/balcony-photo-inbox/actions/workflows/request-capture.yml/dispatches';
  const interval = 15_000;
  const viewerStorageKey = 'balcony-photo-inbox.viewer-token.v1';
  const fineGrainedToken = /^github_pat_[A-Za-z0-9_]{10,240}$/;
  const photoPath = 'latest.jpg';
  const resultPath = 'latest-recognition.json';
  const requestPath = 'capture-request.json';
  const statusPath = 'capture-status.json';
  const remoteDisconnected = '连接下方的 GitHub 查看令牌后可查看拍照进度。';
  const timestamp = new Intl.DateTimeFormat('zh-CN', {timeZone: 'Asia/Shanghai', month: 'numeric',
    day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false});

  class RequestError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  }

  async function readRaw(path, maxBytes, token, signal) {
    const response = await fetch(path ? repo + path : repo.slice(0, -1), {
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
      if (!path) throw new RequestError(403, '查看令牌无法读取照片仓库，请检查 Contents 读取权限。');
      throw new RequestError(404, path === photoPath
        ? '没有读取到最新照片，请检查摄像头上传或令牌权限。'
        : '正在等待云端识别结果。');
    }
    if (!response.ok || !response.body) {
      throw new RequestError(response.status, 'GitHub 暂时无法读取该文件。');
    }
    if (!path) {
      await response.body.cancel();
      return;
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

  async function readCaptureMarker(path, token, signal) {
    let bytes;
    try {
      bytes = await readRaw(path, 1024, token, signal);
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }

    const result = JSON.parse(new TextDecoder().decode(bytes));
    const validTimestamp = value => Number.isSafeInteger(value) && value > 0 && value <= 253402300799;
    const validPayload = path === requestPath
      ? validTimestamp(result?.issued_at) && validTimestamp(result.expires_at)
        && result.expires_at > result.issued_at && result.expires_at - result.issued_at <= 300
      : result?.status === 'uploaded' && typeof result.photo_sha256 === 'string' && /^[0-9a-f]{64}$/.test(result.photo_sha256);
    if (result?.schema_version !== 1 || typeof result.request_id !== 'string'
        || !/^[0-9]{1,20}$/.test(result.request_id) || !validPayload) {
      throw new Error('远程拍照记录格式错误。');
    }
    return result;
  }

  async function dispatchCapture(operatorToken, signal) {
    const response = await fetch(dispatchUrl, {
      method: 'POST',
      headers: {Accept: 'application/vnd.github+json', 'Content-Type': 'application/json',
        Authorization: 'Bearer ' + operatorToken, 'X-GitHub-Api-Version': '2026-03-10'},
      body: JSON.stringify({ref: 'main'}),
      mode: 'cors',
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal,
    });
    if (response.status === 204) return null;
    if (response.status === 200) {
      const payload = await response.json().catch(() => null);
      const id = payload?.workflow_run_id;
      const runId = typeof id === 'string' || Number.isSafeInteger(id) ? String(id) : '';
      return /^[0-9]{1,20}$/.test(runId) ? runId : null;
    }
    if (response.status === 429 || (response.status === 403
        && (response.headers.get('X-RateLimit-Remaining') === '0' || response.headers.has('Retry-After')))) {
      throw new RequestError(429, 'GitHub 暂时限制拍照请求，请稍后重试。');
    }
    if (response.status === 401) {
      throw new RequestError(401, '拍照令牌无效或已过期，请重新填写。');
    }
    if (response.status === 403 || response.status === 404) {
      throw new RequestError(response.status, '拍照令牌无法启动工作流，请检查是否授权该仓库的 Actions 读写权限。');
    }
    if (response.status === 422) {
      throw new RequestError(422, 'GitHub 未接受拍照请求，请检查拍照工作流是否启用。');
    }
    throw new RequestError(response.status, 'GitHub 未返回拍照请求确认，请稍后查看进度。');
  }

  function start({setPhoto, setStatus, clearRecognition, applyRecognition}) {
    const form = document.getElementById('github-camera-form');
    const input = document.getElementById('github-camera-token');
    const refresh = document.getElementById('github-camera-refresh');
    const clear = document.getElementById('github-camera-clear');
    const remember = document.getElementById('github-camera-remember');
    const rememberStatus = document.getElementById('github-camera-remember-status');
    const remote = document.getElementById('github-remote-status');
    const capture = document.getElementById('github-remote-capture');
    const operatorSettings = document.getElementById('github-operator-settings');
    const operatorForm = document.getElementById('github-operator-form');
    const operatorInput = document.getElementById('github-operator-token');
    const operatorStatus = document.getElementById('github-operator-status');
    const operatorClear = document.getElementById('github-operator-clear');
    let operatorToken = '';
    let dispatchRequest, submission, latestRequestId, latestPending;
    let token = '', verifiedViewer = false;
    let timer, controller, photoUrl, photoHash, appliedKey, appliedStatus;
    let revision = 0;

    function removeSavedViewer(matchingToken) {
      try {
        if (!matchingToken || localStorage.getItem(viewerStorageKey) === matchingToken) {
          localStorage.removeItem(viewerStorageKey);
        }
        return true;
      } catch {
        return false;
      }
    }

    function forgetViewer(message, matchingToken) {
      remember.checked = false;
      rememberStatus.textContent = removeSavedViewer(matchingToken)
        ? message : '浏览器无法移除已保存的令牌，请清除此网站的站点数据。';
    }

    function saveViewer() {
      if (!remember.checked || !verifiedViewer || !token || token === operatorToken) return;
      try {
        if (localStorage.getItem(viewerStorageKey) !== token) localStorage.setItem(viewerStorageKey, token);
        rememberStatus.textContent = '此设备已记住查看令牌。';
      } catch {
        remember.checked = false;
        rememberStatus.textContent = '当前浏览器无法记住令牌，本次仍可正常查看。';
      }
    }

    function restoreViewer() {
      try {
        const saved = localStorage.getItem(viewerStorageKey);
        if (!saved) return false;
        if (!fineGrainedToken.test(saved)) {
          removeSavedViewer(saved);
          return false;
        }
        token = saved;
        remember.checked = true;
        rememberStatus.textContent = '正在恢复已记住的查看连接…';
        setStatus('正在同步最新照片与识别结果…');
        poll();
        return true;
      } catch {
        return false;
      }
    }

    async function downloadPhoto(viewerToken, signal) {
      try {
        return await readRaw(photoPath, 3 * 1024 * 1024, viewerToken, signal);
      } catch (error) {
        if (error.status !== 404 || !remember.checked) throw error;
        // A private-repo 404 can hide a rejected token. Verify Contents access at the root.
        await readRaw('', 0, viewerToken, signal);
        return null;
      }
    }

    function setRemote(message) {
      if (remote.textContent !== message) remote.textContent = message;
    }

    function showSubmission() {
      if (!token) {
        setRemote('已提交，等待摄像头。连接下方的查看令牌可跟踪进度。');
      } else if (Date.now() - submission.startedAt > 90_000) {
        setRemote('拍照请求已提交，暂未收到摄像头请求记录。');
      } else {
        setRemote('已提交，等待摄像头。');
      }
    }

    function showCapture({markers, error}, recognitionFailed) {
      if (dispatchRequest) return;
      if (error) {
        if (submission) {
          setRemote('拍照请求已提交，暂时无法读取进度。');
          return;
        }
        if (error.status === 401 || error.status === 403) setRemote('查看令牌无法读取拍照进度，请检查私有仓库的 Contents 读取权限。');
        else setRemote('暂时无法读取拍照进度，会自动重试。');
        return;
      }
      const [latest, uploaded] = markers;
      latestRequestId = latest?.request_id;
      const hasReceipt = !!latest && uploaded?.request_id === latest.request_id;
      const expired = !!latest && Date.now() >= latest.expires_at * 1000;
      latestPending = latest && !hasReceipt && !expired ? latest : undefined;
      let existing = false;
      if (submission) {
        const startedAt = Math.floor(submission.startedAt / 1000);
        const matches = latest && (submission.runId ? latest.request_id === submission.runId
          : latest.request_id !== submission.previousId && latest.issued_at >= startedAt);
        if (matches) {
          submission = undefined;
        } else {
          const activeBeforeDispatch = latestPending && latest.issued_at < startedAt;
          existing = !!latest && (latest.request_id === submission.existingId || activeBeforeDispatch);
          if (!existing) {
            showSubmission();
            return;
          }
          submission.existingId = latest.request_id;
          if (hasReceipt || expired) submission = undefined;
        }
      }
      if (!latest) {
        setRemote(photoHash ? '尚未收到远程拍照请求。' : '暂未查到远程拍照请求。若已运行，请检查查看令牌权限。');
        return;
      }
      const label = (existing ? '已有请求（' : '最近请求（') + timestamp.format(latest.issued_at * 1000) + '）';
      if (hasReceipt) {
        if (uploaded.photo_sha256 !== photoHash) {
          setRemote(label + (photoHash
            ? '已拍照并上传。当前显示另一张照片。'
            : '已拍照并上传，正在读取照片。'));
        } else if (appliedKey) {
          setRemote(label + '已拍照并上传，三维衣架已同步。');
        } else {
          setRemote(label + (recognitionFailed
            ? '已拍照并同步，云端识别暂未完成。'
            : '已拍照并同步，正在等待云端识别。'));
        }
      } else if (expired) {
        setRemote(label + '已过期，未收到本次照片。可以重新发起远程拍照。');
      } else {
        setRemote(label + '已发出，正在等待摄像头上传照片。');
      }
    }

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
      let recognitionFailed = false;
      const pendingCapture = Promise.all([requestPath, statusPath]
        .map(path => readCaptureMarker(path, token, request.signal)))
        .then(markers => ({markers}), error => ({error}));
      try {
        const pending = readRaw(resultPath, 256 * 1024, token, request.signal)
          .then(bytes => ({bytes}), error => ({error}));
        const bytes = await downloadPhoto(token, request.signal);
        if (requestRevision !== revision) return;
        if (!verifiedViewer) {
          verifiedViewer = true;
          saveViewer();
        }
        if (bytes === null) throw new RequestError(404, '仓库暂时没有最新照片，正在等待摄像头上传。');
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
          recognitionFailed = true;
          if (appliedKey) {
            appliedKey = undefined;
            clearRecognition('当前照片尚未识别');
          }
          const message = typeof result.error === 'string' ? result.error.slice(0, 180) : '云端识别暂未完成。';
          setStatus(message);
          return;
        }

        if (result.rotation_degrees !== 180) {
          const message = '正在等待旋转后的照片识别结果';
          if (appliedKey) {
            appliedKey = undefined;
            clearRecognition(message);
          }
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
          request.abort();
          if (remember.checked) forgetViewer('已移除失效的查看令牌。', token);
          token = '';
          verifiedViewer = false;
          input.value = '';
          resetPhoto();
          if (submission) showSubmission();
          else if (!dispatchRequest) setRemote('请重新连接有效的查看令牌，以查看拍照进度。');
        }
        if (error.status === 429) nextInterval = 60_000;
      } finally {
        if (requestRevision === revision && token) {
          const capture = await pendingCapture;
          if (requestRevision === revision && token) {
            showCapture(capture, recognitionFailed);
            if (capture.error?.status === 429) nextInterval = 60_000;
          }
        }
        clearTimeout(timeout);
        if (requestRevision === revision) {
          controller = undefined;
          refresh.disabled = false;
          if (token && !document.hidden) timer = setTimeout(poll, nextInterval);
        }
      }
    }

    operatorForm.addEventListener('submit', event => {
      event.preventDefault();
      requestCapture();
    });

    operatorClear.addEventListener('click', () => {
      operatorToken = '';
      operatorInput.value = '';
      operatorStatus.textContent = '已清除拍照令牌。';
      dispatchRequest?.abort();
    });

    async function requestCapture() {
      if (capture.disabled || dispatchRequest) return;
      const entered = operatorInput.value.trim();
      if (entered || !operatorToken) {
        if (!fineGrainedToken.test(entered) || entered === token) {
          operatorSettings.open = true;
          operatorStatus.textContent = entered === token && entered
            ? '请填写单独的 Actions 读写令牌。'
            : '请填写 github_pat_ 开头的 GitHub 拍照令牌，再点击「远程拍照」。';
          operatorInput.focus();
          return;
        }
        operatorToken = entered;
        operatorInput.value = '';
      }

      const request = new AbortController();
      dispatchRequest = request;
      const startedAt = Date.now();
      const previousId = latestRequestId;
      const existingId = latestPending && latestPending.expires_at * 1000 > startedAt
        ? latestPending.request_id : undefined;
      capture.disabled = true;
      capture.textContent = '提交中…';
      operatorStatus.textContent = '正在向 GitHub 提交拍照请求。';
      const timeout = setTimeout(() => request.abort(), 15_000);
      let cooldown = 0;
      let cooldownLabel = '稍后重试';
      setRemote('正在提交远程拍照请求…');
      try {
        const runId = await dispatchCapture(operatorToken, request.signal);
        submission = {startedAt, previousId, runId, existingId};
        cooldown = interval;
        cooldownLabel = '已提交';
        showSubmission();
        operatorSettings.open = false;
        operatorStatus.textContent = operatorToken ? '拍照令牌已启用，本次页面有效。' : '已清除拍照令牌。';
      } catch (error) {
        if (error.status === 401 || error.status === 403 || error.status === 404) {
          operatorToken = '';
          operatorInput.value = '';
          operatorSettings.open = true;
          operatorInput.focus();
        }
        if (error.status === 429) cooldown = 60_000;
        if (error instanceof RequestError) {
          operatorStatus.textContent = error.message;
        } else {
          cooldown = interval;
          operatorStatus.textContent = '未收到 GitHub 确认，请先查看拍照进度再重试。';
        }
        setRemote('');
      } finally {
        clearTimeout(timeout);
        dispatchRequest = undefined;
        const releaseCapture = () => {
          capture.disabled = false;
          capture.textContent = '远程拍照';
        };
        if (cooldown) {
          capture.textContent = cooldownLabel;
          setTimeout(releaseCapture, cooldown);
        } else releaseCapture();
        if (submission) poll();
      }
    }

    capture.addEventListener('click', requestCapture);

    form.addEventListener('submit', event => {
      event.preventDefault();
      const next = input.value.trim() || token;
      if (!fineGrainedToken.test(next)) {
        setStatus('请输入 github_pat_ 开头的照片查看令牌。');
        return;
      }
      if (next === operatorToken) {
        setStatus('请使用单独的 Contents 只读令牌查看照片。');
        return;
      }
      cancel();
      if (token !== next) {
        if (token && remember.checked) removeSavedViewer(token);
        verifiedViewer = false;
        resetPhoto();
      }
      token = next;
      input.value = '';
      if (!dispatchRequest) setRemote('正在读取远程拍照进度…');
      setStatus('正在读取摄像头照片与识别结果…');
      poll();
    });

    remember.addEventListener('change', () => {
      if (!remember.checked) forgetViewer('');
      else if (verifiedViewer) saveViewer();
      else rememberStatus.textContent = '连接成功后会在此设备记住查看令牌。';
    });

    window.addEventListener('storage', event => {
      if (event.key !== viewerStorageKey && event.key !== null) return;
      if (remember.checked && event.newValue !== token) {
        remember.checked = false;
        rememberStatus.textContent = '';
      }
    });

    clear.addEventListener('click', () => {
      cancel();
      token = '';
      verifiedViewer = false;
      input.value = '';
      forgetViewer('');
      resetPhoto();
      if (submission) showSubmission();
      else if (!dispatchRequest) setRemote(remoteDisconnected);
      setStatus('已清除查看令牌，自动同步已暂停。');
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) cancel();
      else poll();
    });
    if (!restoreViewer()) setStatus('填写查看令牌后连接，识别完成会自动更新三维衣架。');
  }

  return {enabled, start};
})();
