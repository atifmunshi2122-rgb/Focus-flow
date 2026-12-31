import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

interface NeuralOrbCanvasProps {
  reducedMotion: boolean;
  isMobile: boolean;
  size?: number;
}

/**
 * Interactive Three.js Neural Orb with layered geometric rings and particle field.
 * Automatically pauses when tab is hidden, scales down on mobile, respects
 * prefers-reduced-motion, and falls back to a CSS holographic orb if WebGL is unavailable.
 */
export const NeuralOrbCanvas: React.FC<NeuralOrbCanvasProps> = ({
  reducedMotion,
  isMobile,
  size = 320,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isMobile,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(size, size);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    camera.position.set(0, 0, 5.2);

    // Ambient & colored rim lights
    const ambientLight = new THREE.AmbientLight(0xc4b5fd, 0.8);
    scene.add(ambientLight);

    const violetLight = new THREE.PointLight(0x8b5cf6, 2.8, 18);
    violetLight.position.set(3, 2.5, 3);
    scene.add(violetLight);

    const cyanLight = new THREE.PointLight(0x22d3ee, 2.4, 18);
    cyanLight.position.set(-3, -2, 2.5);
    scene.add(cyanLight);

    const blueLight = new THREE.PointLight(0x3b82f6, 2.0, 18);
    blueLight.position.set(0, 3, -2);
    scene.add(blueLight);

    const orbGroup = new THREE.Group();
    scene.add(orbGroup);

    // Translucent inner core
    const coreGeo = new THREE.IcosahedronGeometry(0.95, 2);
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: 0x3b82f6,
      emissive: 0x4c1d95,
      emissiveIntensity: 0.65,
      roughness: 0.18,
      metalness: 0.25,
      transparent: true,
      opacity: 0.78,
      clearcoat: 1,
      clearcoatRoughness: 0.12,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    orbGroup.add(coreMesh);

    // Wireframe geodesic shell
    const wireGeo = new THREE.IcosahedronGeometry(1.16, 1);
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0xc4b5fd,
      wireframe: true,
      transparent: true,
      opacity: 0.24,
    });
    const wireMesh = new THREE.Mesh(wireGeo, wireMat);
    orbGroup.add(wireMesh);

    // Layered orbital geometric rings
    const ringConfigs = [
      { radius: 1.48, tube: 0.016, color: 0x8b5cf6, rx: 1.15, ry: 0.4, opacity: 0.7 },
      { radius: 1.72, tube: 0.012, color: 0x22d3ee, rx: -0.9, ry: 0.85, opacity: 0.52 },
      { radius: 1.94, tube: 0.01, color: 0x3b82f6, rx: 0.45, ry: -1.1, opacity: 0.36 },
    ];
    const rings: THREE.Mesh[] = [];
    const ringGeometries: THREE.BufferGeometry[] = [];
    const ringMaterials: THREE.Material[] = [];

    for (const cfg of ringConfigs) {
      const rGeo = new THREE.TorusGeometry(cfg.radius, cfg.tube, 12, isMobile ? 64 : 96);
      const rMat = new THREE.MeshBasicMaterial({
        color: cfg.color,
        transparent: true,
        opacity: cfg.opacity,
      });
      const ring = new THREE.Mesh(rGeo, rMat);
      ring.rotation.set(cfg.rx, cfg.ry, 0);
      orbGroup.add(ring);
      rings.push(ring);
      ringGeometries.push(rGeo);
      ringMaterials.push(rMat);
    }

    // Ambient orbital particles
    const particleCount = isMobile ? 42 : 95;
    const positions = new Float32Array(particleCount * 3);
    const colors = new Float32Array(particleCount * 3);
    const palette = [
      new THREE.Color(0x8b5cf6),
      new THREE.Color(0x3b82f6),
      new THREE.Color(0x22d3ee),
      new THREE.Color(0xc4b5fd),
    ];

    for (let i = 0; i < particleCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const r = 1.55 + Math.random() * 1.15;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = r * Math.cos(phi);

      const c = palette[i % palette.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    particleGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const particleMat = new THREE.PointsMaterial({
      size: isMobile ? 0.045 : 0.04,
      vertexColors: true,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const particles = new THREE.Points(particleGeo, particleMat);
    orbGroup.add(particles);

    // Mouse parallax target
    let targetX = 0;
    let targetY = 0;
    const handlePointerMove = (e: PointerEvent) => {
      if (reducedMotion || e.pointerType === 'touch') return;
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = (e.clientY / window.innerHeight) * 2 - 1;
      targetX = nx * 0.28;
      targetY = ny * 0.22;
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    let frameId = 0;
    let isVisible = document.visibilityState !== 'hidden';
    const clock = new THREE.Clock();

    const renderFrame = () => {
      if (!renderer) return;
      const elapsed = clock.getElapsedTime();

      if (!reducedMotion) {
        coreMesh.rotation.y = elapsed * 0.24;
        coreMesh.rotation.x = Math.sin(elapsed * 0.35) * 0.14;
        wireMesh.rotation.y = -elapsed * 0.16;
        wireMesh.rotation.z = elapsed * 0.1;

        rings[0].rotation.z = elapsed * 0.28;
        rings[1].rotation.z = -elapsed * 0.22;
        rings[2].rotation.x = 0.45 + Math.sin(elapsed * 0.3) * 0.15;
        particles.rotation.y = elapsed * 0.08;

        orbGroup.rotation.y += (targetX - orbGroup.rotation.y) * 0.04;
        orbGroup.rotation.x += (targetY - orbGroup.rotation.x) * 0.04;
        orbGroup.position.y = Math.sin(elapsed * 0.9) * 0.06;
      }

      renderer.render(scene, camera);
    };

    const tick = () => {
      if (!isVisible || reducedMotion) return;
      renderFrame();
      frameId = window.requestAnimationFrame(tick);
    };

    const handleVisibilityChange = () => {
      isVisible = document.visibilityState !== 'hidden';
      if (isVisible && !reducedMotion) {
        clock.getDelta();
        frameId = window.requestAnimationFrame(tick);
      } else if (frameId) {
        window.cancelAnimationFrame(frameId);
        frameId = 0;
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Always render initial frame (and only loop if motion is allowed)
    renderFrame();
    if (!reducedMotion && isVisible) {
      frameId = window.requestAnimationFrame(tick);
    }

    return () => {
      if (frameId) window.cancelAnimationFrame(frameId);
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('visibilitychange', handleVisibilityChange);

      coreGeo.dispose();
      coreMat.dispose();
      wireGeo.dispose();
      wireMat.dispose();
      particleGeo.dispose();
      particleMat.dispose();
      for (const g of ringGeometries) g.dispose();
      for (const m of ringMaterials) m.dispose();

      if (renderer) {
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      }
    };
  }, [isMobile, reducedMotion, size]);

  if (webglUnavailable) {
    return (
      <div
        aria-hidden="true"
        style={{ width: size, height: size }}
        className="relative flex items-center justify-center"
      >
        <div className="h-44 w-44 rounded-full bg-gradient-to-br from-[#8B5CF6]/45 via-[#3B82F6]/35 to-[#22D3EE]/40 blur-md ring-1 ring-white/20 shadow-[0_0_80px_rgba(139,92,246,0.45)]" />
        <div className="absolute h-60 w-60 rounded-full border border-[#8B5CF6]/35 rotate-12" />
        <div className="absolute h-72 w-72 rounded-full border border-[#22D3EE]/25 -rotate-12" />
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      style={{ width: size, height: size }}
      className="pointer-events-none select-none flex items-center justify-center"
    />
  );
};

export default NeuralOrbCanvas;
