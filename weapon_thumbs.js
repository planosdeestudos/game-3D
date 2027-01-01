/**
 * weapon_thumbs.js — Pré-visualização 3D exata de cada arma (menu da loja).
 *
 * Usa o mesmo construtor do jogo (createWeaponMesh em armas.js), então a imagem
 * é o próprio modelo renderizado num canvas fora da tela. Cada arma é renderizada
 * uma vez e guardada como PNG (data URL) em cache.
 *
 * Depende de: THREE, createWeaponMesh (armas.js).
 */
(function (global) {
    'use strict';

    const SIZE = 256;
    const cache = new Map();
    let renderer = null, scene = null, camera = null;

    function ensureRenderer() {
        if (renderer) return true;
        if (typeof THREE === 'undefined') return false;
        try {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = SIZE;
            renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
            renderer.setPixelRatio(1);
            renderer.setSize(SIZE, SIZE, false);
            renderer.setClearColor(0x000000, 0);
            scene = new THREE.Scene();
            camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
            scene.add(new THREE.AmbientLight(0xffffff, 0.75));
            const key = new THREE.DirectionalLight(0xffffff, 1.15);
            key.position.set(3, 5, 4);
            scene.add(key);
            const rim = new THREE.DirectionalLight(0xffb070, 0.6);
            rim.position.set(-4, 2, -3);
            scene.add(rim);
            return true;
        } catch (e) {
            renderer = null;
            return false;
        }
    }

    function disposeTree(obj) {
        obj.traverse(o => {
            if (o.geometry) o.geometry.dispose();
            if (o.material) {
                const mats = Array.isArray(o.material) ? o.material : [o.material];
                mats.forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
            }
        });
    }

    /** Retorna a data URL do PNG da arma (ou null se não der para renderizar). */
    function render(weaponId) {
        if (!weaponId) return null;
        if (cache.has(weaponId)) return cache.get(weaponId);
        if (!ensureRenderer() || typeof createWeaponMesh !== 'function') return null;

        let url = null;
        try {
            const model = createWeaponMesh(weaponId);
            model.traverse(o => { o.visible = true; o.castShadow = false; o.receiveShadow = false; });

            // Centraliza o modelo e enquadra pelo tamanho real
            const holder = new THREE.Group();
            holder.add(model);
            holder.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(holder);
            const center = box.getCenter(new THREE.Vector3());
            const size = box.getSize(new THREE.Vector3());
            model.position.sub(center);
            holder.rotation.y = 0.55;      // leve giro para mostrar a profundidade
            holder.rotation.z = -0.18;     // inclinação suave

            const maxDim = Math.max(size.x, size.y, size.z, 0.2);
            const fovRad = camera.fov * Math.PI / 180;
            const dist = (maxDim * 0.5) / Math.tan(fovRad / 2);
            camera.position.set(0, 0, dist);
            camera.lookAt(0, 0, 0);
            camera.updateMatrixWorld(true);

            scene.add(holder);
            renderer.render(scene, camera);
            url = renderer.domElement.toDataURL('image/png');
            scene.remove(holder);
            disposeTree(holder);
        } catch (e) {
            url = null;
        }
        if (url) cache.set(weaponId, url);
        return url;
    }

    global.WeaponThumbs = { render };
})(typeof window !== 'undefined' ? window : globalThis);
