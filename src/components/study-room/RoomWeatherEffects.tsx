import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { RoomWeather } from '../../features/study-room/customization-types.ts';

interface RoomWeatherEffectsProps {
  weather: RoomWeather;
  ambientEffects: boolean;
}

export default function RoomWeatherEffects({
  weather,
  ambientEffects,
}: RoomWeatherEffectsProps) {
  const weatherRef = useRef<THREE.Points>(null);
  const dustRef = useRef<THREE.Points>(null);

  const isMobile = typeof window !== 'undefined' && window.innerWidth < 640;
  const particleCount = weather === 'clear' ? 0 : isMobile ? 80 : 160;
  const dustCount = ambientEffects ? (isMobile ? 25 : 45) : 0;

  // Weather particles (outside back window for rain/snow/sakura, ambient room-wide for fireflies)
  const weatherGeo = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    if (particleCount === 0) return geo;
    const positions = new Float32Array(particleCount * 3);
    const isFireflies = weather === 'fireflies';
    for (let i = 0; i < particleCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * (isFireflies ? 8.5 : 4.4);
      positions[i * 3 + 1] = 0.6 + Math.random() * (isFireflies ? 2.8 : 3.8);
      positions[i * 3 + 2] = isFireflies ? (Math.random() - 0.5) * 6.5 : -4.55 - Math.random() * 1.4;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geo;
  }, [particleCount, weather]);

  // Subtle indoor floating sunlight dust motes
  const dustGeo = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    if (dustCount === 0) return geo;
    const positions = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 9.5;
      positions[i * 3 + 1] = 0.5 + Math.random() * 3.0;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 6.5;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geo;
  }, [dustCount]);

  useEffect(() => {
    return () => {
      weatherGeo.dispose();
    };
  }, [weatherGeo]);

  useEffect(() => {
    return () => {
      dustGeo.dispose();
    };
  }, [dustGeo]);

  useFrame(({ clock }, delta) => {
    const t = clock.getElapsedTime();
    if (weatherRef.current && particleCount > 0) {
      const posAttr = weatherRef.current.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      if (weather === 'fireflies') {
        for (let i = 0; i < particleCount; i++) {
          arr[i * 3] += Math.sin(t * 0.7 + i * 1.3) * 0.14 * delta;
          arr[i * 3 + 1] += Math.cos(t * 0.9 + i * 0.8) * 0.12 * delta;
          arr[i * 3 + 2] += Math.sin(t * 0.5 + i * 0.6) * 0.14 * delta;
        }
      } else {
        const speedY = weather === 'rain' ? 6.5 : weather === 'sakura' ? 0.75 : 1.15;
        const driftX =
          weather === 'rain'
            ? -0.35
            : weather === 'sakura'
            ? 0.42 + Math.sin(t * 1.4) * 0.35
            : Math.sin(t * 0.9) * 0.3;

        for (let i = 0; i < particleCount; i++) {
          arr[i * 3 + 1] -= speedY * delta;
          arr[i * 3] += driftX * delta;
          if (arr[i * 3 + 1] < 0.4) {
            arr[i * 3 + 1] = 4.3;
            arr[i * 3] = (Math.random() - 0.5) * 4.4;
          }
        }
      }
      posAttr.needsUpdate = true;
    }

    if (dustRef.current && dustCount > 0) {
      const posAttr = dustRef.current.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < dustCount; i++) {
        arr[i * 3 + 1] += Math.sin(t + i) * 0.0012;
      }
      posAttr.needsUpdate = true;
    }
  });

  const weatherColor =
    weather === 'rain'
      ? '#93c5fd'
      : weather === 'sakura'
      ? '#f9a8d4'
      : weather === 'fireflies'
      ? '#fde047'
      : '#f8fafc';
  const weatherSize =
    weather === 'rain' ? 0.055 : weather === 'sakura' ? 0.11 : weather === 'fireflies' ? 0.095 : 0.085;

  return (
    <group>
      {particleCount > 0 && (
        <points ref={weatherRef} geometry={weatherGeo}>
          <pointsMaterial
            color={weatherColor}
            size={weatherSize}
            transparent
            opacity={weather === 'rain' ? 0.65 : weather === 'fireflies' ? 0.9 : 0.85}
            sizeAttenuation
            depthWrite={false}
          />
        </points>
      )}

      {dustCount > 0 && (
        <points ref={dustRef} geometry={dustGeo}>
          <pointsMaterial
            color="#fde68a"
            size={0.04}
            transparent
            opacity={0.35}
            sizeAttenuation
            depthWrite={false}
          />
        </points>
      )}
    </group>
  );
}

