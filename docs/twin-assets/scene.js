/* Draw the clothes inventory as a rack of fabric models with numbered pins. */
window.BalconyScene = (() => {
  const host = document.getElementById('viewport');
  const labels = document.getElementById('labels');
  const focus = document.getElementById('garment-focus');
  const rackNavigation = document.getElementById('rack-navigation');
  const rackPosition = document.getElementById('rack-position');
  const rackOverview = document.getElementById('rack-overview');
  const fallback = {update() {}, select() {}, estimates() {}, progress() {}};
  if (!window.THREE) {
    host.append('三维组件未加载，请使用下方衣物清单。');
    return fallback;
  }

  const T = THREE;
  let renderer;
  try {
    renderer = new T.WebGLRenderer({antialias: true});
  } catch {
    host.append('当前浏览器未启用 WebGL，请使用下方衣物清单。');
    return fallback;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputEncoding = T.sRGBEncoding;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = .91;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  host.prepend(renderer.domElement);
  renderer.domElement.setAttribute('aria-label', '可旋转缩放的阳台衣架');

  const scene = new T.Scene();
  scene.background = new T.Color('#e8ede5');
  scene.add(new T.HemisphereLight('#fcf8ef', '#8f9688', .83));
  const light = new T.DirectionalLight('#fff0d8', 1.22);
  light.position.set(-5, 12, 8);
  light.castShadow = true;
  light.shadow.mapSize.set(2048, 2048);
  Object.assign(light.shadow.camera, {left: -12, right: 12, top: 12, bottom: -12, far: 45});
  light.shadow.bias = -.0003;
  scene.add(light);
  const fill = new T.DirectionalLight('#dcecff', .55);
  fill.position.set(7, 4, -2);
  scene.add(fill);

  const camera = new T.OrthographicCamera(-8, 8, 5, -5, .1, 100);
  camera.position.set(3, 5, 17);
  const controls = new T.OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.minZoom = .75;
  controls.maxZoom = 4;
  controls.maxPolarAngle = Math.PI / 2 - .03;
  controls.minAzimuthAngle = -.9;
  controls.maxAzimuthAngle = .9;
  const room = new T.Group();
  const garments = new T.Group();
  scene.add(room, garments);

  const material = (color, extra = {}) => new T.MeshStandardMaterial({color, roughness: .82, ...extra});
  const shared = {
    frame: material('#516965', {metalness: .5, roughness: .32}),
    hook: material('#b3c5be', {metalness: .6, roughness: .28}),
    wood: material('#b78554', {roughness: .52}),
    rubber: material('#334644'),
    floor: material('#d4c7af'),
    floorJoint: material('#baa88b'),
    wall: material('#eee9da'),
    glass: material('#98b7bc', {roughness: .45}),
    sill: material('#e0d3ba'),
  };
  const sharedMaterials = new Set(Object.values(shared));
  const fabricCanvas = document.createElement('canvas');
  fabricCanvas.width = fabricCanvas.height = 64;
  const fabricContext = fabricCanvas.getContext('2d');
  fabricContext.fillStyle = '#808080';
  fabricContext.fillRect(0, 0, 64, 64);
  for (let index = 0; index < 64; index += 4) {
    fabricContext.fillStyle = '#959595';
    fabricContext.fillRect(index, 0, 1, 64);
    fabricContext.fillStyle = '#6d6d6d';
    fabricContext.fillRect(0, index, 64, 1);
  }
  const weave = new T.CanvasTexture(fabricCanvas);
  weave.wrapS = weave.wrapT = T.RepeatWrapping;
  weave.repeat.set(5, 5);
  weave.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  function mesh(geometry, surface, parent) {
    const object = new T.Mesh(geometry, surface);
    object.castShadow = object.receiveShadow = true;
    parent.add(object);
    return object;
  }

  function box(parent, surface, width, height, depth, x, y, z) {
    const object = mesh(new T.BoxGeometry(width, height, depth), surface, parent);
    object.position.set(x, y, z);
    return object;
  }

  function rod(parent, surface, start, end, radius) {
    const a = new T.Vector3(...start);
    const b = new T.Vector3(...end);
    const object = mesh(new T.CylinderGeometry(radius, radius, a.distanceTo(b), 14), surface, parent);
    object.position.copy(a).lerp(b, .5);
    object.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), b.sub(a).normalize());
    return object;
  }

  function tubing(parent, surface, points, radius) {
    const curve = new T.CatmullRomCurve3(points.map(point => new T.Vector3(...point)));
    return mesh(new T.TubeGeometry(curve, Math.max(12, points.length * 4), radius, 6, false), surface, parent);
  }

  const patterns = {
    shirt: [[-.15,0],[-.35,-.06],[-.59,-.23],[-.48,-.48],[-.31,-.37],[-.34,-1.07],[.34,-1.07],[.31,-.37],[.48,-.48],[.59,-.23],[.35,-.06],[.15,0],[.1,-.12],[0,-.16],[-.1,-.12]],
    long_top: [[-.16,0],[-.36,-.07],[-.59,-.78],[-.48,-.93],[-.34,-.91],[-.27,-.47],[-.31,-1.13],[.31,-1.13],[.27,-.47],[.34,-.91],[.48,-.93],[.59,-.78],[.36,-.07],[.16,0],[.1,-.13],[0,-.17],[-.1,-.13]],
    pants: [[-.34,0],[.34,0],[.37,-.31],[.31,-1.63],[.095,-1.66],[0,-.57],[-.095,-1.66],[-.31,-1.63],[-.37,-.31]],
    shorts: [[-.34,0],[.34,0],[.39,-.63],[.09,-.67],[0,-.3],[-.09,-.67],[-.39,-.63]],
    underwear: [[-.34,0],[.34,0],[.29,-.23],[.13,-.44],[-.13,-.44],[-.29,-.23]],
    skirt: [[-.24,0],[.24,0],[.54,-1.13],[.35,-1.18],[0,-1.22],[-.35,-1.18],[-.54,-1.13]],
    dress: [[-.13,0],[-.32,-.06],[-.49,-.26],[-.34,-.42],[-.24,-.32],[-.21,-.55],[-.55,-1.5],[0,-1.57],[.55,-1.5],[.21,-.55],[.24,-.32],[.34,-.42],[.49,-.26],[.32,-.06],[.13,0],[.08,-.12],[-.08,-.12]],
    towel: [[-.38,0],[.38,0],[.39,-1.14],[-.39,-1.14]],
    sheet: [[-.58,0],[.58,0],[.59,-1.67],[-.59,-1.67]],
    sock: [[-.10,0],[.10,0],[.10,-.31],[.24,-.39],[.26,-.52],[.17,-.58],[-.04,-.56],[-.13,-.44]],
    unknown: [[-.30,0],[.30,0],[.33,-1.0],[-.33,-1.0]],
  };

  function contour(points) {
    const shape = new T.Shape();
    for (let i = 0; i < points.length; i++) {
      const [x, y] = points[i];
      const prev = points[(i + points.length - 1) % points.length];
      const next = points[(i + 1) % points.length];
      const cornerStart = [x + (prev[0] - x) * .16, y + (prev[1] - y) * .16];
      if (i === 0) shape.moveTo(...cornerStart);
      else shape.lineTo(...cornerStart);
      shape.quadraticCurveTo(x, y, x + (next[0] - x) * .16, y + (next[1] - y) * .16);
    }
    return shape;
  }

  function fold(x, y, id) {
    const drape = Math.min(1, -y / 1.2);
    return .07 + Math.sin(x * 17 + id * .8 + y * 1.7) * (.016 + .036 * drape)
      + Math.sin(x * 7 - y * 2.3) * .025;
  }

  function fabricGeometry(kind, id) {
    const geometry = new T.ShapeGeometry(contour(patterns[kind] || patterns.unknown), 6);
    const planar = geometry.attributes.position;
    const index = geometry.index;
    const positions = [], normals = [], uv = [];
    const steps = 4;
    // Subdivide the outlined surface so folds follow a continuous silhouette.
    function vertex(a, b, c, u, v) {
      const x = a.x + (b.x - a.x) * u + (c.x - a.x) * v;
      const y = a.y + (b.y - a.y) * u + (c.y - a.y) * v;
      const dx = (fold(x + .001, y, id) - fold(x - .001, y, id)) / .002;
      const dy = (fold(x, y + .001, id) - fold(x, y - .001, id)) / .002;
      const normal = Math.hypot(dx, dy, 1);
      positions.push(x, y, fold(x, y, id));
      normals.push(-dx / normal, -dy / normal, 1 / normal);
      uv.push(x + .6, y + 1.7);
    }
    for (let i = 0; i < index.count; i += 3) {
      const a = new T.Vector2().fromBufferAttribute(planar, index.getX(i));
      const b = new T.Vector2().fromBufferAttribute(planar, index.getX(i + 1));
      const c = new T.Vector2().fromBufferAttribute(planar, index.getX(i + 2));
      for (let row = 0; row < steps; row++) {
        for (let column = 0; column < steps - row; column++) {
          const u = column / steps, v = row / steps, d = 1 / steps;
          vertex(a, b, c, u, v);
          vertex(a, b, c, u + d, v);
          vertex(a, b, c, u, v + d);
          if (column + row < steps - 1) {
            vertex(a, b, c, u + d, v);
            vertex(a, b, c, u + d, v + d);
            vertex(a, b, c, u, v + d);
          }
        }
      }
    }
    geometry.dispose();
    const fabric = new T.BufferGeometry();
    fabric.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    fabric.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
    fabric.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    return fabric;
  }

  function cloth(kind, item, parent, offset = 0) {
    const panel = new T.Group();
    panel.position.x = offset;
    parent.add(panel);
    const textile = material(item.hex, {side: T.DoubleSide, bumpMap: weave, bumpScale: .012});
    const seam = material(new T.Color(item.hex).multiplyScalar(.73), {roughness: .95});
    const trim = material(new T.Color(item.hex).lerp(new T.Color('#eee5d4'), .18));
    const geometry = fabricGeometry(kind, item.id);
    const front = mesh(geometry, textile, panel);
    front.userData.id = item.id;
    const back = mesh(geometry, textile, panel);
    back.position.z = -.055;
    back.userData.id = item.id;

    function stitch(points, radius = .008, surface = seam) {
      tubing(panel, surface, points.map(([x, y]) => [x, y, fold(x, y, item.id) + .016]), radius);
    }

    if (['shirt', 'long_top', 'dress'].includes(kind)) {
      stitch([[-.14,-.015],[-.11,-.11],[0,-.158],[.11,-.11],[.14,-.015]], .018, trim);
      const hem = kind === 'dress' ? -1.49 : -1.04;
      stitch([[-.28,hem],[0,hem-.035],[.28,hem]]);
      if (kind === 'long_top') {
        stitch([[-.52,-.82],[-.45,-.86],[-.36,-.86]], .013, trim);
        stitch([[.36,-.86],[.45,-.86],[.52,-.82]], .013, trim);
      } else if (kind === 'shirt') {
        stitch([[-.54,-.26],[-.49,-.37],[-.46,-.43]], .008);
        stitch([[.46,-.43],[.49,-.37],[.54,-.26]], .008);
      }
    }

    if (['pants', 'shorts', 'underwear'].includes(kind)) {
      stitch([[-.32,-.05],[0,-.073],[.32,-.05]], .024);
      if (kind !== 'underwear') {
        stitch([[-.27,-.13],[-.24,-.24],[-.13,-.31]]);
        stitch([[.27,-.13],[.24,-.24],[.13,-.31]]);
        stitch([[.045,-.10],[.052,-.19],[.005,-.30]]);
        const cuff = kind === 'pants' ? -1.55 : -.59;
        stitch([[-.28,cuff],[-.21,cuff-.02],[-.12,cuff]]);
        stitch([[.12,cuff],[.21,cuff-.02],[.28,cuff]]);
      }
    }
    if (['towel', 'sheet', 'sock', 'skirt'].includes(kind)) {
      const bounds = {towel: [.33, -1.04], sheet: [.53, -1.56], sock: [.08, -.075], skirt: [.42, -1.09]};
      const [width, y] = bounds[kind];
      stitch([[-width,y],[0,y-.017],[width,y]], .012, trim);
      stitch([[-width,y-.03],[0,y-.047],[width,y-.03]], .006);
    }
    return front;
  }

  function hanger(parent, kind) {
    tubing(parent, shared.hook, [[0,-.12,0],[0,.035,0],[.045,.09,0],[.095,.052,0],[.09,-.007,0]], .014);
    if (['pants','shorts','underwear','sock','towel','sheet','skirt'].includes(kind)) {
      rod(parent, shared.wood, [-.34,-.16,0], [.34,-.16,0], .024);
      rod(parent, shared.hook, [0,-.08,0], [0,-.16,0], .014);
      for (const x of [-.21,.21]) box(parent, shared.hook, .07,.085,.075,x,-.215,0);
    } else {
      tubing(parent, shared.wood, [[-.41,-.26,0],[-.24,-.21,0],[0,-.115,0],[.24,-.21,0],[.41,-.26,0]], .024);
      rod(parent, shared.wood, [-.39,-.26,0], [.39,-.26,0], .014);
    }
  }

  function dispose(group) {
    const geometries = new Set(), materials = new Set();
    group.traverse(object => {
      if (!object.isMesh) return;
      geometries.add(object.geometry);
      if (!sharedMaterials.has(object.material)) materials.add(object.material);
    });
    geometries.forEach(geometry => geometry.dispose());
    materials.forEach(surface => surface.dispose());
    group.clear();
  }

  let models = [], selected = null, roomWidth = 12, overview = true;
  const progressLayer = document.getElementById('dry-bars');
  const railHeight = 2.55;
  const roomHeight = 3.2;
  const spacing = 1.32;
  function buildRoom() {
    dispose(room);
    const half = roomWidth / 2;
    box(room, shared.floor, roomWidth + 1.6, .14, 4, 0, -.08, .3);
    for (let x = -half; x <= half; x += .68) {
      box(room, shared.floorJoint, .009, .005, 3.9, x, -.006, .3);
    }
    // Keep cast silhouettes off the window so they cannot look like extra garments.
    const wall = box(room, shared.wall, roomWidth + 1.2, roomHeight + .1, .16, 0, roomHeight / 2, -1.45);
    const glass = box(room, shared.glass, roomWidth - .75, roomHeight - .55, .09, 0, roomHeight / 2, -1.34);
    wall.receiveShadow = glass.receiveShadow = false;
    wall.castShadow = glass.castShadow = false;
    for (let x = -half + .38; x < half; x += 2.25) {
      box(room, shared.frame, .045, roomHeight - .55, .07, x, roomHeight / 2, -1.26);
    }
    box(room, shared.sill, roomWidth - .6, .13, .23, 0, .23, -1.27);
    rod(room, shared.frame, [-half + .38,railHeight,0], [half - .38,railHeight,0], .044);
    for (const x of [-half + .38, half - .38]) {
      rod(room, shared.frame, [x,.08,0], [x,railHeight+.11,0], .055);
      box(room, shared.rubber, .23,.09,.8,x,.045,0);
      box(room, shared.hook, .15,.13,.12,x,railHeight,0);
    }
  }

  function resize() {
    host.classList.toggle('is-overview', overview);
    const width = host.clientWidth, height = host.clientHeight;
    if (!width || !height) return;
    const aspect = width / height;
    const fittedWidth = (roomWidth + 1.9) / (2 * aspect);
    const halfHeight = Math.max((roomHeight + 1.05) / 2, overview ? fittedWidth : Math.min(fittedWidth, 2.8));
    Object.assign(camera, {left:-halfHeight*aspect, right:halfHeight*aspect, top:halfHeight, bottom:-halfHeight});
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
    const travel = Math.max(0, (roomWidth + 1.9) / 2 - halfHeight * aspect);
    rackNavigation.hidden = overview ? fittedWidth <= 2.8 : travel < .15;
    rackPosition.disabled = overview;
    rackPosition.min = -travel;
    rackPosition.max = travel;
    rackPosition.value = Math.max(-travel, Math.min(travel, controls.target.x));
    rackOverview.textContent = overview ? '查看局部' : '看全架';
  }

  function moveAlongRack(x) {
    camera.position.x += x - controls.target.x;
    controls.target.x = x;
    rackPosition.value = x;
    controls.update();
  }

  rackPosition.oninput = () => moveAlongRack(Number(rackPosition.value));
  rackOverview.onclick = () => {
    overview = !overview;
    resetView();
  };

  function resetView() {
    const centerY = (roomHeight - .2) / 2;
    controls.target.set(0, centerY, -.18);
    camera.position.set(1.7, centerY + 3.5, 19);
    camera.zoom = 1;
    resize();
    controls.update();
  }

  function update(items) {
    dispose(garments);
    labels.replaceChildren();
    progressLayer.replaceChildren();
    models = [];
    roomWidth = Math.max(6.5, items.length * spacing + .85);
    buildRoom();
    items.forEach((item, index) => {
      const position = (index - (items.length - 1) / 2) * spacing;
      const mount = new T.Group();
      mount.position.set(position, railHeight, 0);
      garments.add(mount);
      hanger(mount, item.kind);
      const fabric = new T.Group();
      fabric.position.set(0, -.27, .065);
      mount.add(fabric);
      const pieces = item.kind === 'sock' && item.unit === '双'
        ? [cloth('sock', item, fabric, -.19), cloth('sock', item, fabric, .14)]
        : [cloth(item.kind, item, fabric)];

      const pin = document.createElement('button');
      pin.className = 'garment-label';
      pin.textContent = String(item.id).padStart(2, '0');
      pin.setAttribute('aria-label', '衣物 ' + item.id + ' ' + item.category);
      pin.title = item.category;
      pin.onclick = () => window.selectGarment?.(item.id);
      labels.append(pin);
      const meter = document.createElement('div');
      meter.className = 'garment-meter';
      const bar = document.createElement('progress');
      bar.max = 100;
      bar.value = 0;
      bar.setAttribute('aria-label', '衣物 ' + item.id + ' 预计晾干进度');
      const percent = document.createElement('span');
      percent.textContent = '—';
      meter.append(bar, percent);
      progressLayer.append(meter);
      const hem = Math.min(...(patterns[item.kind] || patterns.unknown).map(([, y]) => y));
      models.push({item, mount, pieces, pin, meter, bar, percent, hem, prediction: null});
    });
    resetView();
    renderer.shadowMap.needsUpdate = true;
    select(selected);
    document.getElementById('scene-status').textContent = items.length
      ? '单层晾衣杆 · ' + items.length + ' 个晾晒对象'
      : '等待识别或补录衣物';
  }

  function showFocus() {
    const model = models.find(entry => entry.item.id === selected);
    focus.hidden = !model;
    if (!model) return;
    const {item, prediction} = model;
    focus.querySelector('strong').textContent = String(item.id).padStart(2, '0') + ' · ' + item.category;
    focus.querySelector('span').textContent = [
      item.color, item.uncertain ? '待核对' : '',
      prediction?.status === 'predicted_complete' ? '预计进度已满'
        : prediction?.display_minutes != null ? '预计 ' + window.formatMinutes(prediction.display_minutes)
        : prediction ? '暂无法估时' : '等待晾干预测',
    ].filter(Boolean).join(' · ');
  }

  function select(id) {
    selected = id;
    const selectedModel = models.find(model => model.item.id === id);
    if (selectedModel && !overview) {
      const x = selectedModel.mount.position.x;
      if (Math.abs(x - controls.target.x) > camera.right / camera.zoom * .9) {
        moveAlongRack(Math.max(Number(rackPosition.min), Math.min(Number(rackPosition.max), x)));
      }
    }
    for (const model of models) {
      const active = model.item.id === id;
      model.pin.classList.toggle('active', active);
      model.pin.setAttribute('aria-pressed', String(active));
      for (const piece of model.pieces) {
        piece.material.emissive.set(active ? '#8e9d57' : '#000000');
        piece.material.emissiveIntensity = .15;
      }
    }
    showFocus();
  }

  function estimates(predictions) {
    for (const model of models) model.prediction = predictions.find(p => p.id === model.item.id);
    showFocus();
  }

  function progress(levels, active) {
    for (const model of models) {
      const value = levels[model.item.id] || 0;
      const percent = value >= 1 ? 100 : Math.floor(value * 100);
      model.bar.value = percent;
      model.percent.textContent = active ? percent + '%' : '—';
      model.meter.classList.toggle('complete', active && percent === 100);
    }
  }

  const ray = new T.Raycaster();
  const point = new T.Vector3();
  let pointerDown;
  renderer.domElement.addEventListener('pointerdown', event => {
    pointerDown = [event.clientX, event.clientY];
  });
  renderer.domElement.addEventListener('pointerup', event => {
    if (!pointerDown || Math.hypot(event.clientX - pointerDown[0], event.clientY - pointerDown[1]) > 5) return;
    const rect = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new T.Vector2(
      (event.clientX - rect.left) / rect.width * 2 - 1,
      1 - (event.clientY - rect.top) / rect.height * 2,
    ), camera);
    const hit = ray.intersectObjects(garments.children, true).find(result => result.object.userData.id);
    if (hit) window.selectGarment?.(hit.object.userData.id);
  });

  document.getElementById('reset-view').onclick = resetView;
  const sceneCard = host.closest('.scene-card');
  const expandButton = document.getElementById('expand-view');
  if (document.fullscreenEnabled && sceneCard.requestFullscreen) {
    expandButton.hidden = false;
    expandButton.onclick = async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await sceneCard.requestFullscreen();
      } catch {
        document.getElementById('scene-status').textContent = '当前窗口无法进入全屏';
      }
    };
    document.addEventListener('fullscreenchange', () => {
      expandButton.textContent = document.fullscreenElement ? '退出全屏' : '全屏';
    });
  }
  new ResizeObserver(resize).observe(host);
  function animate() {
    requestAnimationFrame(animate);
    if (document.hidden) return;
    controls.update();
    renderer.render(scene, camera);
    const meterWidth = Math.min(62, Math.max(12, host.clientWidth * spacing * camera.zoom / (2 * camera.right) * .75));
    for (const {mount, pin, meter, hem} of models) {
      point.copy(mount.position);
      point.y += .22;
      point.project(camera);
      pin.hidden = Math.abs(point.x) > .96 || Math.abs(point.y) > .93 || Math.abs(point.z) > 1;
      if (!pin.hidden) {
        pin.style.left = ((point.x + 1) * 50) + '%';
        pin.style.top = ((1 - point.y) * 50) + '%';
      }
      point.copy(mount.position);
      point.y += hem - .42;
      point.z += .13;
      point.project(camera);
      meter.hidden = Math.abs(point.x) > .96 || Math.abs(point.y) > .93 || Math.abs(point.z) > 1;
      if (!meter.hidden) {
        meter.style.left = ((point.x + 1) * 50) + '%';
        meter.style.top = ((1 - point.y) * 50) + '%';
        meter.style.width = meterWidth + 'px';
      }
    }
  }

  update([]);
  requestAnimationFrame(animate);
  return {update, select, estimates, progress};
})();
