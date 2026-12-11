import { useEffect, useRef, useState } from 'react';

const volumes = [
  { title: ['FINANCIAL', 'ACCOUNTING'], ink: '#dfcc91', cover: '#285949', position: [-1.57, -0.06, -0.25], rotation: [0.12, 0.38, -0.22] },
  { title: ['BUSINESS', 'ECONOMICS'], ink: '#f6db9e', cover: '#aa563a', position: [0.08, 0.09, 0.28], rotation: [0.08, -0.24, 0.05] },
  { title: ['BUSINESS', 'LAW'], ink: '#efdfa8', cover: '#283d52', position: [1.58, -0.13, -0.19], rotation: [0.07, -0.42, 0.25] },
];

function coverCanvas(volume) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 704;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 512, 700);
  gradient.addColorStop(0, volume.cover);
  gradient.addColorStop(1, '#152825');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 512, 704);

  for (let y = 0; y < 704; y += 4) {
    ctx.fillStyle = y % 8 ? '#d7ceac0c' : '#00000016';
    ctx.fillRect(0, y, 512, 1);
  }

  ctx.strokeStyle = volume.ink;
  ctx.lineWidth = 2;
  ctx.strokeRect(34, 25, 452, 655);
  ctx.globalAlpha = 0.45;
  ctx.strokeRect(46, 37, 428, 631);
  ctx.globalAlpha = 1;
  ctx.fillStyle = volume.ink;
  ctx.textAlign = 'center';
  ctx.font = '20px Georgia';
  ctx.fillText('THE COMMERCE COLLECTION', 262, 112);
  ctx.font = '52px Georgia';
  volume.title.forEach((line, index) => ctx.fillText(line, 260, 215 + index * 63, 405));

  ctx.save();
  ctx.translate(260, 449);
  for (let index = 0; index < 12; index += 1) {
    ctx.rotate(Math.PI / 6);
    ctx.beginPath();
    ctx.ellipse(0, 28, 20, 53, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, 0, 99, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  ctx.font = '23px Georgia';
  ctx.fillText('C  U    L  I  B  R  A  R  Y', 260, 618);
  return canvas;
}

export default function ShelfScene({ onVolume }) {
  const frame = useRef(null);
  const selectVolume = useRef(null);
  useEffect(() => { selectVolume.current = onVolume; }, [onVolume]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let disposed = false;
    let disposeScene;

    import('three').then(THREE => {
      const element = frame.current;
      if (disposed || !element) return;
      let renderer;
      try {
        renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
      } catch {
        return;
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
      renderer.setClearColor(0, 0);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.3;
      element.append(renderer.domElement);
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 35);
      const world = new THREE.Group();
      scene.add(world);
      scene.add(new THREE.HemisphereLight('#fff7d7', '#294942', 2.5));
      const key = new THREE.DirectionalLight('#fcdf9e', 3);
      key.position.set(-2, 4, 5);
      scene.add(key);
      const rim = new THREE.DirectionalLight('#88c9af', 2.8);
      rim.position.set(3, 2, -4);
      scene.add(rim);

      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.6, 0.2, 96), new THREE.MeshStandardMaterial({
        color: '#3b5141', roughness: 0.7, metalness: 0.16,
      }));
      plinth.position.set(0, -1.34, -0.2);
      world.add(plinth);
      const trim = new THREE.Mesh(new THREE.CylinderGeometry(2.58, 2.6, 0.035, 96), new THREE.MeshStandardMaterial({
        color: '#b8a36c', roughness: 0.4, metalness: 0.5,
      }));
      trim.position.copy(plinth.position);
      trim.position.y -= 0.08;
      world.add(trim);

      const books = volumes.map(volume => {
        const coverTexture = new THREE.CanvasTexture(coverCanvas(volume));
        coverTexture.colorSpace = THREE.SRGBColorSpace;
        coverTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
        const cover = new THREE.MeshStandardMaterial({ map: coverTexture, roughness: 0.82 });
        const spine = new THREE.MeshStandardMaterial({ color: volume.cover, roughness: 0.88 });
        const paper = new THREE.MeshStandardMaterial({ color: '#d8c69f', roughness: 0.93 });
        const book = new THREE.Group();
        book.add(new THREE.Mesh(new THREE.BoxGeometry(1.32, 1.98, 0.23), [paper, spine, paper, paper, cover, spine]));
        for (const z of [-0.13, 0.13]) {
          const board = new THREE.Mesh(new THREE.BoxGeometry(1.38, 2.04, 0.038), z > 0 ? cover : spine);
          board.position.z = z;
          book.add(board);
        }
        book.position.set(...volume.position);
        book.rotation.set(...volume.rotation);
        world.add(book);
        return book;
      });

      const motes = new THREE.BufferGeometry();
      const positions = Float32Array.from({ length: 78 }, (_, index) => {
        const value = Math.sin((index + 1) * 159.7) * 10487.2;
        return (value - Math.floor(value) - 0.5) * (index % 3 === 0 ? 7 : 4.7);
      });
      motes.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const dust = new THREE.Points(motes, new THREE.PointsMaterial({ color: '#e1c893', size: 0.032, transparent: true, opacity: 0.7 }));
      scene.add(dust);

      const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
      const ray = new THREE.Raycaster();
      const cursor = new THREE.Vector2();
      let hovered = -1;
      let pointerX = 0;
      let pointerY = 0;
      let animation;
      let visible = true;

      function render(time = 0) {
        const t = motion.matches ? 0 : time / 1000;
        books.forEach((book, index) => {
          const volume = volumes[index];
          const raised = !motion.matches && hovered === index;
          book.position.y = volume.position[1] + Math.sin(t * 1.55 + index) * 0.10;
          book.position.z += (volume.position[2] + (raised ? 0.48 : 0) - book.position.z) * 0.12;
          book.rotation.y += ((raised ? 0 : volume.rotation[1]) - book.rotation.y) * 0.12;
          book.rotation.z = volume.rotation[2] + Math.sin(t * 1.2 + index) * 0.035;
        });
        world.rotation.y += ((motion.matches ? 0 : pointerX * 0.23) - world.rotation.y) * 0.07;
        world.rotation.x += ((motion.matches ? 0 : pointerY * 0.15) - world.rotation.x) * 0.07;
        dust.rotation.y = t * 0.09;
        renderer.render(scene, camera);
        if (!motion.matches && visible) animation = requestAnimationFrame(render);
      }

      function update() {
        cancelAnimationFrame(animation);
        if (visible) render();
      }

      function layout() {
        const { clientWidth: width, clientHeight: height } = element;
        if (!width || !height) return;
        camera.aspect = width / height;
        camera.position.set(0, 0.9, Math.max(6.6, 8.7 / camera.aspect));
        camera.lookAt(0, -0.25, 0);
        camera.updateProjectionMatrix();
        renderer.setSize(width, height);
        update();
      }

      function pick(event) {
        const bounds = element.getBoundingClientRect();
        cursor.set(2 * (event.clientX - bounds.left) / bounds.width - 1, 1 - 2 * (event.clientY - bounds.top) / bounds.height);
        ray.setFromCamera(cursor, camera);
        const hit = ray.intersectObjects(books, true)[0];
        return hit ? books.indexOf(hit.object.parent) : -1;
      }

      function choose(event) {
        if (!selectVolume.current) return;
        const index = pick(event);
        if (index !== -1) selectVolume.current(`guide-${index + 1}`);
      }

      function steer(event) {
        const bounds = element.getBoundingClientRect();
        pointerX = (event.clientX - bounds.left) / bounds.width - 0.5;
        pointerY = (event.clientY - bounds.top) / bounds.height - 0.5;
        hovered = selectVolume.current ? pick(event) : -1;
        renderer.domElement.style.cursor = hovered !== -1 ? 'pointer' : '';
      }

      function reset() {
        pointerX = 0;
        pointerY = 0;
        hovered = -1;
        renderer.domElement.style.cursor = '';
      }

      const resize = new ResizeObserver(layout);
      const intersection = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        update();
      });
      resize.observe(element);
      intersection.observe(element);
      element.addEventListener('pointermove', steer);
      element.addEventListener('click', choose);
      element.addEventListener('pointerleave', reset);
      motion.addEventListener('change', update);
      layout();
      setReady(true);

      disposeScene = () => {
        cancelAnimationFrame(animation);
        resize.disconnect();
        intersection.disconnect();
        element.removeEventListener('pointermove', steer);
        element.removeEventListener('click', choose);
        element.removeEventListener('pointerleave', reset);
        motion.removeEventListener('change', update);
        const materials = new Set();
        scene.traverse(item => {
          item.geometry?.dispose();
          for (const material of [item.material].flat()) if (material) materials.add(material);
        });
        for (const material of materials) {
          material.map?.dispose();
          material.dispose();
        }
        renderer.dispose();
        renderer.domElement.remove();
      };
    }).catch(() => {});

    return () => {
      disposed = true;
      disposeScene?.();
    };
  }, []);

  return <div ref={frame} className={`scene ${ready ? 'scene-ready' : ''}`} aria-hidden="true">
    {!ready && <div className="scene-fallback">
      {volumes.map((volume) => <span key={volume.cover} style={{ '--volume': volume.cover, color: volume.ink }}>{volume.title.join(' ')}</span>)}
    </div>}
  </div>;
}
