// Dotted 3D globe with the shipping lane HCMC -> Singapore -> Colombo -> Nhava Sheva.
// One container travels the lane; its position = order progress. Dispute turns the lane red.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const PORTS = [
  { name: 'Ho Chi Minh', lat: 10.77, lon: 106.7 },
  { name: 'Singapore', lat: 1.29, lon: 103.85 },
  { name: 'Colombo', lat: 6.93, lon: 79.85 },
  { name: 'Nhava Sheva', lat: 18.95, lon: 72.95 },
];
const R = 1;

function ll(lat, lon, r = R) {
  const phi = (90 - lat) * Math.PI / 180, th = (lon + 180) * Math.PI / 180;
  return new THREE.Vector3(-r * Math.sin(phi) * Math.cos(th), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(th));
}

function loadMask(src) {
  return new Promise(res => {
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const x = c.getContext('2d'); x.drawImage(img, 0, 0);
      res({ w: img.width, h: img.height, data: x.getImageData(0, 0, img.width, img.height).data });
    };
    img.onerror = () => res(null);
    img.src = src;
  });
}

export async function createGlobe(canvas, { light = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  camera.position.set(0, 0, 4.2);

  const world = new THREE.Group();
  scene.add(world);

  // ocean sphere + atmosphere rim
  world.add(new THREE.Mesh(new THREE.SphereGeometry(R * 0.995, 64, 64),
    new THREE.MeshBasicMaterial({ color: 0x0f2b42, transparent: true, opacity: 0.95 })));
  const rim = new THREE.Mesh(new THREE.SphereGeometry(R * 1.12, 64, 64), new THREE.ShaderMaterial({
    transparent: true, side: THREE.BackSide, depthWrite: false,
    uniforms: { c: { value: new THREE.Color(0x14b8a6) } },
    vertexShader: 'varying vec3 vN; void main(){ vN = normalize(normalMatrix*normal); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: 'uniform vec3 c; varying vec3 vN; void main(){ float i = pow(max(0.0, 0.62 - dot(vN, vec3(0,0,1.0))), 3.0); gl_FragColor = vec4(c, i*0.75);}',
  }));
  scene.add(rim);

  // land dots from mask
  const mask = await loadMask('assets/img/earth-mask.png');
  const pts = [];
  const N = light ? 9000 : 22000;
  for (let i = 0; i < N; i++) {
    const y = 1 - (i / (N - 1)) * 2, rr = Math.sqrt(1 - y * y), th = Math.PI * (3 - Math.sqrt(5)) * i;
    const v = new THREE.Vector3(Math.cos(th) * rr, y, Math.sin(th) * rr);
    const lat = Math.asin(v.y) * 180 / Math.PI;
    let lon = Math.atan2(v.z, -v.x) * 180 / Math.PI - 180; if (lon < -180) lon += 360;
    if (mask) {
      const px = Math.floor(((lon + 180) / 360) * mask.w) % mask.w, py = Math.floor(((90 - lat) / 180) * mask.h);
      if (mask.data[(py * mask.w + px) * 4] > 90) continue; // water
    }
    pts.push(v.multiplyScalar(R * 1.002));
  }
  const dotGeo = new THREE.BufferGeometry().setFromPoints(pts);
  world.add(new THREE.Points(dotGeo, new THREE.PointsMaterial({ color: 0x8fb3cf, size: light ? 0.017 : 0.014, sizeAttenuation: true })));

  // shipping lane: great-circle legs lifted into arcs
  const lane = [];
  for (let k = 0; k < PORTS.length - 1; k++) {
    const a = ll(PORTS[k].lat, PORTS[k].lon), b = ll(PORTS[k + 1].lat, PORTS[k + 1].lon);
    const steps = 60;
    for (let s = 0; s <= steps; s++) {
      if (k > 0 && s === 0) continue;
      const t = s / steps;
      const v = a.clone().lerp(b, t).normalize();
      lane.push(v.multiplyScalar(R * (1.006 + Math.sin(Math.PI * t) * 0.06)));
    }
  }
  const curve = new THREE.CatmullRomCurve3(lane);
  const laneGeo = new THREE.TubeGeometry(curve, 400, 0.0045, 8, false);
  const laneBase = new THREE.Mesh(laneGeo, new THREE.MeshBasicMaterial({ color: 0x2b4a63, transparent: true, opacity: 0.9 }));
  world.add(laneBase);
  const laneLit = new THREE.Mesh(laneGeo, new THREE.MeshBasicMaterial({ color: 0x14b8a6 }));
  laneLit.geometry = laneGeo.clone();
  world.add(laneLit);

  // ports: rings + pulses
  const portMeshes = PORTS.map(p => {
    const pos = ll(p.lat, p.lon, R * 1.008);
    const g = new THREE.Group(); g.position.copy(pos); g.lookAt(pos.clone().multiplyScalar(2));
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.014, 24), new THREE.MeshBasicMaterial({ color: 0xe8eef4 }));
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.02, 0.026, 32), new THREE.MeshBasicMaterial({ color: 0x14b8a6, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    g.add(dot, ring); world.add(g);
    return { g, ring, dot };
  });

  // the container
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.026, 0.026), new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
  const boxEdge = new THREE.LineSegments(new THREE.EdgesGeometry(box.geometry), new THREE.LineBasicMaterial({ color: 0xffe3a3 }));
  box.add(boxEdge);
  world.add(box);
  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 16), new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.18 }));
  box.add(glow);

  // face the Indian Ocean
  world.rotation.y = -3.05; world.rotation.x = 0.3;
  const baseRotY = world.rotation.y;

  let target = 0, progress = 0, disputed = false, spin = 0, drag = null, dragRot = 0, idle = true;
  const laneIdx = laneGeo.index ? laneGeo.index.count : 0;

  function setLit(p) {
    // TubeGeometry index: draw only the first p fraction of the tube
    const total = laneIdx;
    laneLit.geometry.setDrawRange(0, Math.max(0, Math.floor(total * p / 6) * 6));
  }

  function resize() {
    const r = canvas.getBoundingClientRect();
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / Math.max(r.height, 1); camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas); resize();

  canvas.addEventListener('pointerdown', e => { drag = e.clientX; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => { if (drag !== null) { dragRot += (e.clientX - drag) * 0.005; drag = e.clientX; } });
  canvas.addEventListener('pointerup', () => { drag = null; });

  let visible = true;
  new IntersectionObserver(([en]) => { visible = en.isIntersecting; }).observe(canvas);

  const clock = new THREE.Clock();
  (function loop() {
    requestAnimationFrame(loop);
    if (!visible) return;
    const dt = clock.getDelta(), t = clock.elapsedTime;
    // idle = teaser voyage on loop; otherwise the container follows the real order state
    if (idle) progress = (t * 0.055) % 1;
    else progress += (target - progress) * Math.min(1, dt * 2.2); // calm, ship-like easing
    if (drag === null) dragRot *= 0.985;
    spin = Math.sin(t * 0.12) * 0.12;
    world.rotation.y = baseRotY + spin + dragRot;
    const p = Math.min(0.9999, Math.max(0.0001, progress));
    const pos = curve.getPointAt(p), ahead = curve.getPointAt(Math.min(1, p + 0.002));
    box.position.copy(pos); box.lookAt(ahead); box.rotateY(Math.PI / 2);
    setLit(progress);
    const col = disputed ? 0xef4444 : 0x14b8a6;
    laneLit.material.color.setHex(col);
    box.material.color.setHex(disputed ? 0xef4444 : 0xf59e0b);
    glow.material.color.setHex(disputed ? 0xef4444 : 0xf59e0b);
    glow.scale.setScalar(1 + Math.sin(t * 3) * 0.25);
    portMeshes.forEach((pm, i) => {
      const reached = progress >= i / (PORTS.length - 1) - 0.01;
      pm.ring.material.color.setHex(reached ? col : 0x5f7d96);
      const s = 1 + ((t * 0.8 + i * 0.3) % 1) * (reached ? 1.6 : 0.4);
      pm.ring.scale.setScalar(s); pm.ring.material.opacity = 0.9 - ((t * 0.8 + i * 0.3) % 1) * 0.8;
    });
    renderer.render(scene, camera);
  })();

  return {
    setProgress(p) { target = Math.max(0, Math.min(1, p)); },
    setDisputed(d) { disputed = d; },
    setIdle(v) { if (idle && !v) progress = 0; idle = v; },
    ports: PORTS,
  };
}
