/**
 * ThreeGlobe - rotating 3D Earth for the Home page.
 * - transparent background (no black box), Earth picture is bundled in the app (works offline)
 * - glowing atmosphere, stars, a pulsing pin on Gonikoppal, drag / touch to turn, wheel to zoom
 */
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import earthDay from '../assets/earth/earth-blue-marble.jpg';
import earthBump from '../assets/earth/earth-topology.png';
import earthWater from '../assets/earth/earth-water.png';

const PIN = { lat: 12.1833, lon: 75.9276 };   // Gonikoppal

function latLonToVec3(lat: number, lon: number, r: number) {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((lon + 180) * Math.PI) / 180;
  return new THREE.Vector3(-r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta));
}

export function ThreeGlobe() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let disposed = false;
    let raf = 0;

    try {
      const w0 = Math.max(container.clientWidth, 10), h0 = Math.max(container.clientHeight, 10);
      const scene = new THREE.Scene();                       // no scene.background -> transparent
      const camera = new THREE.PerspectiveCamera(42, w0 / h0, 0.1, 100);
      camera.position.set(0, 0, w0 / h0 < 1 ? Math.min(5.6, 3.1 / (w0 / h0) * 0.92) : 3.1);

      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setClearColor(0x000000, 0);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w0, h0);
      renderer.domElement.style.touchAction = 'none';
      container.appendChild(renderer.domElement);

      // Everything that turns together
      const globe = new THREE.Group();
      scene.add(globe);

      // Earth
      const loader = new THREE.TextureLoader();
      const dayTex = loader.load(earthDay);
      dayTex.colorSpace = THREE.SRGBColorSpace;
      dayTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      const earthMat = new THREE.MeshPhongMaterial({
        map: dayTex,
        bumpMap: loader.load(earthBump),
        bumpScale: 0.025,
        specularMap: loader.load(earthWater),
        specular: new THREE.Color(0x335577),
        shininess: 14,
      });
      const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 96), earthMat);
      globe.add(earth);

      // Soft cloud-like shimmer layer (procedural, light)
      const cc = document.createElement('canvas'); cc.width = 1024; cc.height = 512;
      const cx = cc.getContext('2d')!;
      for (let i = 0; i < 160; i++) {
        const x = Math.random() * cc.width, y = Math.random() * cc.height, r = 12 + Math.random() * 46;
        const g = cx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, 'rgba(255,255,255,0.20)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        cx.fillStyle = g; cx.fillRect(x - r, y - r, r * 2, r * 2);
      }
      const clouds = new THREE.Mesh(
        new THREE.SphereGeometry(1.012, 64, 64),
        new THREE.MeshPhongMaterial({ map: new THREE.CanvasTexture(cc), transparent: true, depthWrite: false })
      );
      globe.add(clouds);

      // Atmosphere glow (fresnel rim, drawn behind the planet)
      const atmosphere = new THREE.Mesh(
        new THREE.SphereGeometry(1.22, 64, 64),
        new THREE.ShaderMaterial({
          transparent: true, side: THREE.BackSide, blending: THREE.AdditiveBlending, depthWrite: false,
          vertexShader: 'varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
          fragmentShader: 'varying vec3 vN; void main(){ float i = pow(0.70 - dot(vN, vec3(0.0,0.0,1.0)), 4.0); gl_FragColor = vec4(0.30,0.85,0.65,1.0) * i * 0.85; }',
        })
      );
      scene.add(atmosphere);

      // Stars
      const starPos: number[] = [];
      for (let i = 0; i < 700; i++) {
        const v = new THREE.Vector3().randomDirection().multiplyScalar(12 + Math.random() * 8);
        starPos.push(v.x, v.y, v.z);
      }
      const starGeo = new THREE.BufferGeometry();
      starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
      const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.045, transparent: true, opacity: 0.8, depthWrite: false }));
      scene.add(stars);

      // Pulsing pin on Gonikoppal
      const pinPos = latLonToVec3(PIN.lat, PIN.lon, 1.012);
      const pin = new THREE.Mesh(new THREE.SphereGeometry(0.018, 16, 16), new THREE.MeshBasicMaterial({ color: 0x22ff88 }));
      pin.position.copy(pinPos);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.02, 0.028, 32), new THREE.MeshBasicMaterial({ color: 0x22ff88, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
      ring.position.copy(pinPos);
      ring.lookAt(pinPos.clone().multiplyScalar(2));
      globe.add(pin); globe.add(ring);

      // Lights: warm sun from the front-right, soft fill so the night side is not pure black
      scene.add(new THREE.AmbientLight(0x6b7f99, 0.9));
      const sun = new THREE.DirectionalLight(0xfff3dd, 2.1);
      sun.position.set(4, 2, 5);
      scene.add(sun);
      const rim = new THREE.DirectionalLight(0x3fe0a0, 0.6);
      rim.position.set(-5, -1, -3);
      scene.add(rim);

      // Start with India facing the camera
      globe.rotation.y = -((PIN.lon + 90) * Math.PI) / 180;   // bring this longitude to the front
      globe.rotation.x = 0.28;

      // Interaction (mouse + touch through pointer events)
      let dragging = false, last = { x: 0, y: 0 }, resumeTimer: any = null, auto = true;
      const onDown = (e: PointerEvent) => {
        dragging = true; auto = false; last = { x: e.clientX, y: e.clientY };
        renderer.domElement.setPointerCapture(e.pointerId);
        renderer.domElement.style.cursor = 'grabbing';
        if (resumeTimer) clearTimeout(resumeTimer);
      };
      const onMove = (e: PointerEvent) => {
        if (!dragging) return;
        globe.rotation.y += (e.clientX - last.x) * 0.006;
        globe.rotation.x = Math.max(-1.2, Math.min(1.2, globe.rotation.x + (e.clientY - last.y) * 0.006));
        last = { x: e.clientX, y: e.clientY };
      };
      const onUp = () => {
        dragging = false; renderer.domElement.style.cursor = 'grab';
        resumeTimer = setTimeout(() => { auto = true; }, 2000);
      };
      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        camera.position.z = Math.max(1.9, Math.min(6, camera.position.z + e.deltaY * 0.0015));
      };
      const el = renderer.domElement;
      el.style.cursor = 'grab';
      el.addEventListener('pointerdown', onDown);
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', onUp);
      el.addEventListener('pointercancel', onUp);
      el.addEventListener('wheel', onWheel, { passive: false });

      // Resize with the container
      const ro = new ResizeObserver(() => {
        const w = Math.max(container.clientWidth, 10), h = Math.max(container.clientHeight, 10);
        camera.aspect = w / h; if (w / h < 1) camera.position.z = Math.min(5.6, 3.1 / (w / h) * 0.92); camera.updateProjectionMatrix(); renderer.setSize(w, h);
      });
      ro.observe(container);

      // Animation (pauses while the tab is hidden)
      const clock = new THREE.Clock();
      const animate = () => {
        if (disposed) return;
        raf = requestAnimationFrame(animate);
        if (document.hidden) return;
        const t = clock.getElapsedTime();
        if (auto) globe.rotation.y += 0.0016;
        clouds.rotation.y = t * 0.004;
        stars.rotation.y = t * 0.002;
        const k = (t % 2) / 2;                       // pin ripple
        ring.scale.setScalar(1 + k * 2.6);
        (ring.material as THREE.MeshBasicMaterial).opacity = 1 - k;
        renderer.render(scene, camera);
      };
      animate();

      return () => {
        disposed = true;
        cancelAnimationFrame(raf);
        if (resumeTimer) clearTimeout(resumeTimer);
        ro.disconnect();
        el.removeEventListener('pointerdown', onDown);
        el.removeEventListener('pointermove', onMove);
        el.removeEventListener('pointerup', onUp);
        el.removeEventListener('pointercancel', onUp);
        el.removeEventListener('wheel', onWheel);
        scene.traverse((o: any) => {
          o.geometry?.dispose?.();
          const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach((x: any) => { x.map?.dispose?.(); x.dispose?.(); });
        });
        renderer.dispose();
        if (el.parentNode === container) container.removeChild(el);
      };
    } catch (err: any) {
      console.error('[ThreeGlobe] Initialization failed:', err);
      setError(err.message || 'WebGL is not available');
    }
  }, []);

  if (error) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center p-6">
          <div className="text-red-400 text-sm mb-2">The 3D globe could not start</div>
          <div className="text-gray-400 text-xs">{error}</div>
        </div>
      </div>
    );
  }
  return <div ref={containerRef} className="w-full h-full" />;
}

export default ThreeGlobe;
